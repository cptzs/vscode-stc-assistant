'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),os=require('node:os'),path=require('node:path');
const proj=require('../project'),cc=require('../compiler');
const forms=require('../formats'),templates=require('../templates');
const Module=require('node:module'),load=Module._load;
const host={Uri:{file:x=>x},window:{showTextDocument:async()=>{}},Range:class {},WorkspaceEdit:class {replace(uri,_,text){this.apply=()=>fs.writeFileSync(uri,text);}},
  workspace:{openTextDocument:async uri=>({uri,getText:()=>fs.readFileSync(uri,'utf8'),positionAt:n=>n,save:async()=>true}),applyEdit:async edit=>{edit.apply();return true;}}};
Module._load=function(n,...args){return n==='vscode'?host:load.call(this,n,...args);};
const manager=require('../management');Module._load=load;
const base=fs.mkdtempSync(path.join(os.tmpdir(),'stc-blank-'));
(async()=>{
const cli=await require('./生成测试工具.cjs').compiler(base);
let count=0;for(const [t,chip] of Object.entries(proj.devices))for(const kind of ['modular','ide','aicube']){
  const dir=path.join(base,t+' '+kind);fs.mkdirSync(dir);
  await forms.create(dir,t,kind);
  const snap=await proj.snapshot(dir);
  const actual=snap.files.filter(f=>!f.synthetic);
  assert.equal(actual.length,2);
  assert.deepEqual(snap.files.filter(f=>f.synthetic).map(f=>f.path),['stdint.h']);
  const main=actual.find(f=>path.basename(f.path)==='main.c'),compat=require('../stc-compat');
  assert.equal(actual.find(f=>f.path===compat.file).content,compat.header);
  assert.equal(main.dependencies.find(h=>h.name===compat.file)?.found,compat.file);
  assert.equal(main.dependencies.find(h=>h.name==='stdint.h')?.found,'stdint.h');
  assert.equal(main.content,'#include <'+chip.header+'>\n#include <stdint.h>\n#include "stc_compat.h"\n\nvoid main()\n{\n    while (1)\n    {\n    }\n}\n');
  assert.equal(path.basename(main.path),'main.c');
  if(kind==='ide'){
    const raw=JSON.parse(fs.readFileSync(path.join(dir,t+'_Lab.stcproj.json'),'utf8'));
    assert.deepEqual(raw.files,[{path:'main.c',content:main.content},{path:compat.file,content:compat.header}]);
    assert.equal(forms.fromWeb(raw)[compat.file],compat.header);
    assert.equal(forms.fromWeb(raw)['main.c'],main.content);
  }
  await assert.rejects(forms.create(dir,t,kind));
  const r=await cc.build(snap,base,cli,()=>{},true);
  assert(r.bytes>0);assert.equal(cc.checkHex(r.firmware),r.bytes);
  console.log(t,kind,r.bytes,'B',r.mapError||'');
  await manager.makeModule(dir,'lesson',{info(){}});
  const expanded=await proj.snapshot(dir);
  assert(expanded.config.sources.some(f=>f.endsWith('lesson.c')));
  assert(expanded.config.headers.some(f=>f.endsWith('lesson.h')));
  const added=await cc.build(expanded,base,cli,()=>{});assert(added.bytes>0);
  count++;
}
assert.equal(count,12);
console.log('PASS 12 blank projects, v3 snapshot, F7 HEX, new module and nonempty directory guard');
})().catch(e=>{console.error(e,e.transcript||'');process.exitCode=1;});
