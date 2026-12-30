'use strict';
// Simulate the dialog responses only. Use the real project writers.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'stc-window-')),calls=[],actions={},messages=[];
let layout,target,dest,busy=false;
const fake={
  window:{showQuickPick:async items=>typeof items[0]==='string'?target:items.find(x=>x.id===layout),
    showOpenDialog:async()=>dest?[dest]:undefined},
  commands:{executeCommand:async(...args)=>calls.push(args),registerCommand:()=>({dispose(){}})},
  workspace:{},debug:{registerDebugAdapterDescriptorFactory:()=>({dispose(){}})}
};
const load=Module._load;
Module._load=function(n,...args){return n==='vscode'?fake:load.call(this,n,...args);};
const workflow=require('../workflow'),p=require('../project');
workflow.attach({globalStorageUri:{fsPath:temp},subscriptions:[]},{info:s=>messages.push(s)},
  (key,fn)=>{actions[key]=fn;},null,{busy:()=>busy});
Module._load=load;
function fresh(name){const fsPath=path.join(temp,name);fs.mkdirSync(fsPath);return {scheme:'file',fsPath};}
(async()=>{
  for(target of Object.keys(p.devices))for(layout of ['modular','ide','aicube']){
    dest=fresh(target+' 工程 '+layout);
    await actions.newProject();
    assert.deepEqual(calls.splice(0),[['vscode.openFolder',dest,{forceReuseWindow:true}]]);
    const snap=await p.snapshot(dest.fsPath);
    assert.equal(snap.config.target,target);assert.equal(snap.files.filter(f=>!f.synthetic).length,2);
    const main=snap.files.find(f=>path.basename(f.path)==='main.c');
    assert.match(main.content,/while \(1\)/);
    assert.match(main.content,/#include "stc_compat\.h"/);
    assert.equal(main.dependencies.find(h=>h.name==='stc_compat.h')?.found,'stc_compat.h');
    assert.equal(snap.files.find(f=>f.path==='stc_compat.h').content,require('../stc-compat').header);
  }
  await assert.rejects(actions.newProject());
  dest=undefined;await actions.newProject();
  dest=fresh('取消');layout=undefined;await actions.newProject();
  layout='modular';target=undefined;await actions.newProject();
  assert.deepEqual(fs.readdirSync(dest.fsPath),[]);
  busy=true;target='STC8A8K64D4';await actions.newProject();
  assert(messages.at(-1).includes(dest.fsPath));assert.equal(calls.length,0);
  console.log('PASS 12 current-window opens, no switch on cancel, occupied folder or active task');
})().catch(e=>{console.error(e);process.exitCode=1;});
