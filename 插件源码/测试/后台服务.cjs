'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises');
const {join}=path;
const service=require('../stc-project-service'),cli=require('../stc-cli');
const diagnostics=require('../stc-diagnostics'),{diagnostic}=require('../build-diagnostics');
const debug=require('../stc-debug-service'),swd=require('../swd');
async function project(){
  const root=await fs.realpath(await fs.mkdtemp(join(require('node:os').tmpdir(),'MCU 服务 ')));
  if(process.platform==='win32'){
    const {stage}=require('../project');
    const snap={dir:root,files:[{path:'src/main.c',alias:'main.c',staged:'void main(void) {}'}],libs:[]};
    const base=n=>join(root,'a'.repeat(n-root.length-1));
    for(const oldLength of [258,259,260,280]){
      const cache=base(oldLength-65);
      const cwd=await stage(cache,snap,'build');
      assert.equal(path.dirname(cwd),cache);
      assert.equal(cwd.length,oldLength===258?oldLength:oldLength-32);
      assert.notEqual(await stage(cache,snap,'check'),cwd);
      assert.notEqual(await stage(cache,{...snap,dir:join(root,'other')},'build'),cwd);
      assert.equal(await stage(cache,snap,'build'),cwd);
      const text=require('node:child_process').execFileSync(process.execPath,
        ['-p','require("fs").readFileSync("main.c","utf8")'],{cwd,encoding:'utf8',windowsHide:true});
      assert.equal(text.trim(),snap.files[0].staged);
    }
    await assert.rejects(stage(base(226),snap,'build'),/编译缓存目录过长/);
    await assert.rejects(fs.stat(base(226)),{code:'ENOENT'});
    console.log('PASS Windows STC compiler cwd 258/259/260/280, isolation and long-root rejection');
  }
  const raw={target:'STC32F12K54',sources:['src/*.c'],includePaths:['inc']};
  const files={'stc.json':JSON.stringify(raw),'src/main.c':'#include "pins.h"\nvoid main(void) {}\n','inc/pins.h':'#define PIN 1\n'};
  for(const sub of ['src','inc'])await fs.mkdir(join(root,sub));
  for(const [file,text] of Object.entries(files))await fs.writeFile(join(root,file),text);
  const state=await service.inspect(root),{stamp}=state;
  const info=await cli.describe(root,await cli.info(root));
  assert.equal(info.stamp,stamp);assert.deepEqual(info.includes,state.includes);
  const request={action:'renameFile',file:'inc/pins.h',name:'io.h',stamp};
  const rename=await service.plan(root,request);
  assert.equal(rename.rename.to,'inc/io.h');assert.equal(rename.edits.length,1);
  assert.deepEqual(rename.edits[0].changes,[{at:10,end:16,name:'io.h'}]);
  assert.equal(rename.edits[0].saveAs,'src/main.c');
  assert.doesNotThrow(()=>structuredClone(rename));
  const pair=await service.plan(root,{action:'module',folder:'src',name:'timer',stamp});
  assert.deepEqual(pair.created.map(f=>f.path),['src/timer.h','src/timer.c']);
  const grouped=await service.plan(root,{action:'newGroup',name:'驱动',files:['src/main.c'],stamp});
  assert.deepEqual(grouped.manifest.groups,[{name:'驱动',files:['src/main.c']}]);
  const removed=await service.plan(root,{action:'remove',files:['src/main.c'],stamp});
  assert.deepEqual(removed.files,['src/main.c']);
  await assert.rejects(service.plan(root,request,{dirty:()=>true}),/保存/);
  await assert.rejects(service.plan(root,{...request,name:'../bad.h'}));
  await assert.rejects(service.plan(root,{action:'newC',folder:'src',name:'main.c',stamp}),/已存在/);
  await assert.rejects(service.plan(root,{...request,stamp:'stale'}));
  await assert.rejects(service.plan(root,{action:'deleteFolder',folder:'src',confirmed:true,stamp}),/不为空/);
  // Only the editor integration under test receives a mock. The service above has no editor dependency.
  const entries=[],docs=Object.entries(files).map(([file,text])=>({
    uri:{scheme:'file',fsPath:join(root,file)},getText:()=>text,version:1,isDirty:false,positionAt:i=>i
  }));
  const host={Uri:{file:fsPath=>({scheme:'file',fsPath})},Range:class{constructor(a,b){this.start=a;this.end=b;}},
    WorkspaceEdit:class{
      replace(u,r,value){entries.push([u.fsPath,r.start,r.end,value]);}
      renameFile(a,b){entries.push([a.fsPath,b.fsPath]);}
    },workspace:{textDocuments:docs,openTextDocument:async u=>docs.find(d=>d.uri.fsPath===u.fsPath),applyEdit:async()=>true}};
  const Module=require('node:module'),load=Module._load;
  let gui;
  try{Module._load=function(id,...args){return id==='vscode'?host:load.call(this,id,...args);};gui=require('../management');}
  finally{Module._load=load;}
  await gui.apply(root,request,()=>true);
  assert.deepEqual(entries,[[join(root,'src/main.c'),10,16,'io.h'],[join(root,'inc/pins.h'),join(root,'inc/io.h')]]);
  docs[1].isDirty=true;
  await assert.rejects(gui.apply(root,request,()=>true),/保存/);
  assert.equal(entries.length,2);
  for(const [file,text] of Object.entries(files))assert.equal(await fs.readFile(join(root,file),'utf8'),text);
  assert.deepEqual(await fs.readdir(join(root,'src')),['main.c']);
}
async function probe(){
  const saved={connect:swd.connect,compare:swd.compare,program:swd.program};
  let writes=0,closed=0;
  try{
    swd.connect=async()=>({info:{uid:'test',limit:128},end:async()=>{closed++;},ask:async()=>({pc:swd.base,running:false})});
    swd.compare=async()=>{if(!writes)throw Object.assign(Error('different'),{code:'STC_FIRMWARE_MISMATCH'});};
    swd.program=async(c,fw,step,log,r,expected)=>{assert.deepEqual(expected,{uid:'test',limit:128});writes++;};
    await assert.rejects(debug.connect({expected:{uid:'other',limit:128}}),e=>e.code==='TARGET');
    await assert.rejects(debug.connect({}),e=>e.code==='STC_FIRMWARE_MISMATCH');
    assert.equal(await debug.connect({requestWrite:async()=>undefined}),undefined);
    assert.equal(writes,0);assert.equal(closed,3);
    const link=await debug.connect({requestWrite:async()=>{assert.equal(closed,4);return {firmware:'test',reserve:0};}});
    await link.end();assert.equal(writes,1);assert.equal(closed,5);
  }finally{Object.assign(swd,saved);}
}
(async()=>{
  const snap={files:[{path:'src/main.c',content:'void main(void){\n  bad = 2;\n}\n'}],config:{sources:['src/main.c']}};
  const rows=diagnostics.collect(snap,'src/main.c 第 2 行: 未声明的标识符: bad',Error('fail'));
  assert.deepEqual([rows[0].line,rows[0].column,rows[0].endColumn],[2,3,6]);
  const notes=[];
  assert.deepEqual(diagnostics.collect(snap,'告警 1 条：\n⚠ 运行期除法/取模（2 处）的除数可能为 0',null,{warnings:[]},notes),[]);
  assert.equal(notes.length,1);
  assert.equal(diagnostic('src/main.c:4: syntax error: token, column 13',__dirname).column,13);
  await project();await probe();
  console.log('PASS headless plan, editor parity, diagnostics, stale/dirty input and SWD write boundaries');
})().catch(e=>{console.error(e);process.exitCode=1;});
