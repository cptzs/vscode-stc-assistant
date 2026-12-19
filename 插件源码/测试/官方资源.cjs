'use strict';
// No external network, STC resources, development board or user profile required.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const r=require('../resources'),src=require('../stc-source'),offline=require('../offline'),pkg=require('../package.json');
const load=Module._load;
Module._load=function(n,...a){return n==='vscode'?{}:load.call(this,n,...a);};
const {html}=require('../resource-panel');Module._load=load;
async function main(){
  assert.equal(pkg.displayName,'STC Assistant for VS Code');
  assert.equal(pkg.publisher+'.'+pkg.name,'lidranger.stc-assistant');
  assert.ok(pkg.contributes.commands.some(x=>x.command==='stcAssistant.resources'));
  const page=html('testnonce');
  assert.match(page,/<input id="consent" type="checkbox">/);
  assert.match(page,/个人学习或兴趣开发，不用于商用发布/);
  assert.match(page,/id="go" disabled/);
  assert.ok(!page.includes('<script src='));
  // Exercise the view's state transitions with local objects only. This test does not run a browser.
  const script=new (require('node:vm').Script)(page.match(/<script nonce="testnonce">([^]*?)<\/script>/)[1]);
  const elements=new Map(),events={},messages=[];
  const element=()=>({hidden:false,disabled:false,checked:false,append(){},replaceChildren(){}});
  const node=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  script.runInNewContext({
    document:{getElementById:node,createElement:element},
    window:{addEventListener:(name,handler)=>{events[name]=handler;}},
    acquireVsCodeApi:()=>({postMessage:m=>messages.push({...m})})
  },{timeout:1000});
  assert.deepEqual(messages,[{action:'check'}]);
  const reply=(state,error)=>events.message({data:{rows:[{name:'STC芯片头文件库',state}],error}});
  reply('missing');
  assert.equal(node('go').disabled,true);
  node('go').onclick();assert.equal(messages.length,1);
  node('consent').checked=true;node('consent').onchange();
  assert.equal(node('go').disabled,false);
  node('go').onclick();node('go').onclick();
  assert.deepEqual(messages.slice(1),[{action:'deploy',consent:true}]);
  reply('missing','test error');
  assert.equal(node('consent').checked,false);
  assert.equal(node('go').disabled,true);
  node('go').onclick();assert.equal(messages.length,2);
  node('consent').checked=true;node('consent').onchange();node('check').onclick();
  assert.equal(node('consent').checked,false);
  assert.equal(node('go').disabled,true);
  reply('ready');
  assert.equal(node('go').hidden,true);assert.equal(node('terms').hidden,true);
  assert.equal(node('create').hidden,false);node('create').onclick();assert.equal(messages.at(-1).action,'create');
  assert.throws(()=>src.attachment('<a href="https://invalid.example/forum.php?mod=attachment&amp;aid=x">STC251-CLI-0.93.zip</a>'));
  const entry='<a href="forum.php?mod=attachment&amp;aid=123"><img src="a"> 附件：STC251-CLI-0.93.zip (4.07 MB)</a>';
  assert.equal(src.attachment(entry),'https://www.stcaimcu.com/forum.php?mod=attachment&aid=123');
  await assert.rejects(src.compiler(undefined,async url=>Buffer.from(url.includes('thread-')?entry:'bad archive')),/SHA-256/);
  await assert.rejects(src.headers(['../other'],{}),/不支持/);
  const traps=[];
  const step=Object.assign(()=>{},{check(){}});
  const home=path.join(require('node:os').tmpdir(),'stc-missing-'+require('node:crypto').randomUUID());
  const tools={running:async()=>null,setup:async()=>traps.push('setup')};
  const provider={compiler:async()=>{traps.push('cli');return Buffer.from('bad');},headers:async()=>{traps.push('headers');return new Map();}};
  for(const consent of [undefined,false,1,'true',{}])await assert.rejects(r.deploy(home,tools,consent,step,provider),/勾选/);
  assert.deepEqual(traps,[]);
  assert.ok((await offline.manifest()).files['STC32G.H']);
  const state=await r.check(home,tools);
  assert.deepEqual(state.rows.map(x=>x.name),['STC251-CLI 0.93','STC芯片头文件库']);
  assert.deepEqual(state.headers.items.map(x=>x.name).sort(),[...src.names].sort());
  assert.ok(!src.names.some(n=>JSON.stringify(state.rows).includes(n)));
  // One missing file makes the entire library pending. Keep the compiler independent.
  const original=offline.inspect;
  const cached={data:Buffer.from('cached'),cached:true};
  const local={data:Buffer.from('bundled'),cached:false};
  const missing={data:undefined,cached:false};
  try{
    for(const [items,expected] of [
      [[cached,cached,cached],'ready'],[[local,cached,cached],'local'],
      [[cached,missing,cached],'missing'],[[local,cached,missing],'missing']
    ]){
      offline.inspect=async()=>({items});
      const result=await r.check(home,{running:async()=>({version:'0.93'})});
      assert.deepEqual(result.rows.map(x=>x.state),['ready',expected]);
    }
    for(const gaps of [src.names,[src.names[1]]]){
      const calls=[];
      offline.inspect=async()=>({
        files:{},items:src.names.map(name=>({name,...(gaps.includes(name)?missing:cached)}))
      });
      const providerStub={headers:async names=>{calls.push(names);return new Map();}};
      // Reject synthetic bytes and confirm a single batch for the entire library or a partial repair.
      await assert.rejects(r.deploy(home,{running:async()=>({version:'0.93'})},true,step,providerStub),/校验/);
      assert.deepEqual(calls,[gaps]);
    }
  }finally{offline.inspect=original;}
  assert.deepEqual(traps,[]);
  if(!state.local){
    await assert.rejects(r.deploy(home,tools,true,step,provider),/校验/);
    assert.deepEqual(traps,['cli']);traps.length=0;
    assert.equal(fs.existsSync(home),false);
    tools.running=async()=>({version:'0.93'});
    if(state.rows[1].state==='missing'){
      await assert.rejects(r.deploy(home,tools,true,step,provider),/校验/);
      assert.deepEqual(traps,['headers']);assert.equal(fs.existsSync(home),false);
    }
  }
  console.log('PASS offline status, explicit consent, source restrictions, rejected corrupt downloads, extension identity');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
