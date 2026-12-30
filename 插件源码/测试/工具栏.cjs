'use strict';
// Simulated UI, NO command execution or device access. Requires Node 24.
const path=require('node:path'),assert=require('node:assert/strict'),moduleAPI=require('node:module');
const root=path.join(__dirname,'..','..'),f=path.join(root,'Link1D调试','STC32F12K54'),a=path.join(root,'示例工程','STC8A8K64D4');
const calls=[],settings=new Map(),disposable={dispose(){}};
let provider,state,dispatch,toggle;
const host={
 window:{registerWebviewViewProvider(id,web){provider=web;return disposable;},showQuickPick:async items=>items[1]},
 workspace:{isTrusted:true},Uri:{file:fsPath=>({fsPath})},debug:{onDidChangeActiveDebugSession:()=>disposable},
 commands:{registerCommand(id,fn){toggle=fn;return disposable;},executeCommand:async(...args)=>{calls.push(args);}}
};
const load=moduleAPI._load;
moduleAPI._load=function(n,...args){return n==='vscode'?host:load.call(this,n,...args);};
const stc=require('../stc-toolbar'),{attach}=require('../toolbar'),{actions}=require('../toolbar-panel');
moduleAPI._load=load;
const context={subscriptions:[],globalState:{get:(k,def)=>settings.get(k)??def,update:(k,value)=>settings.set(k,value)}};
let dirs=[],busy=false,op;
const update=async test=>{
 for(let i=0;i<500;i++){if(test())return;await new Promise(r=>setTimeout(r,6));}
 throw Error('Timeout '+JSON.stringify(state));
};
const task=async key=>{const n=state.revision;dispatch({action:key,revision:n});await update(()=>state.revision>n&&state.enabled.includes("project"));};
(async()=>{
 const resources={state:{needed:true},suggest:async()=>{}};
 const tools={status:{label:'已就绪',current:{version:'0.93'}}};
 const fs=require('node:fs/promises'),flash=require('../flash');
 const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'mcu-toolbar-'));
 for(const target of ['STC32G144K246','STC32G12K128','STC32F12K54']){
   await fs.writeFile(path.join(dir,'stc.json'),JSON.stringify({target}));
   await fs.writeFile(path.join(dir,flash.file),JSON.stringify({...flash.defaults(target),method:'usb'}));
   const info=await stc.describe(dir),port=await stc.port(dir),buttons=stc.state(tools,resources,info,dir);
   assert.equal(buttons.actions.includes('flash'),target==='STC32F12K54');
   assert.equal(buttons.actions.includes('debug'),target!=='STC32G12K128');
   assert(buttons.actions.includes('build')&&buttons.actions.includes('downloadMode'));
   if(target==='STC32G144K246'){
     assert.match(info.port,/只读/);assert.equal(port.label,info.port);
     assert.equal(buttons.tips.flash,flash.writeBlock(target,'usb'));
   }
   if(target==='STC32G12K128'){
     assert.match(info.port,/暂停/);assert.equal(port.label,info.port);
     assert.equal(buttons.tips.flash,flash.accessBlock(target,'usb'));
     assert.equal(buttons.tips.debug,flash.accessBlock(target,'swd'));
     for(const method of ['uart','swd']){
       const saved=JSON.stringify({...flash.defaults(target),method,port:'COM12'});
       await fs.writeFile(path.join(dir,flash.file),saved);
       const state=stc.state(tools,resources,await stc.describe(dir),dir);
       assert.equal(state.actions.includes('flash'),method==='uart');
       assert(!state.actions.includes('debug'));assert(state.actions.includes('check'));
       assert.equal(await fs.readFile(path.join(dir,flash.file),'utf8'),saved);
     }
   }
 }
 const platform={commands:{generateCode:'stcAssistant.generateCode',newModule:'stcAssistant.newModule'},describe:stc.describe,toolbar:(info,dir)=>stc.state(tools,resources,info,dir),suggest:resources.suggest,resources:()=>host.commands.executeCommand('stcAssistant.resources')};
 const bar=attach(context,{forDir:()=>platform},()=>dirs,{appendLine:console.error},{busy:()=>busy,state:()=>op});
 assert.equal(actions.length,11);
 assert(actions.includes('generateCode')&&actions.includes('downloadMode')&&actions.includes('serialMonitor'));
 provider.resolveWebviewView({visible:true,onDidChangeVisibility:()=>disposable,onDidDispose:()=>disposable,
  webview:{postMessage:async s=>{state=s;},onDidReceiveMessage(fn){dispatch=fn;return disposable;}}});
 await update(()=>state);
 assert(!state.enabled.includes('build'));assert(state.enabled.includes('newProject')&&state.enabled.includes('import'));
 assert(state.enabled.includes('resources'));assert.equal(state.status,'部署官方资源');
 dispatch({action:'resources',revision:state.revision});
 await update(()=>calls.length&&state.enabled.includes('resources'));
 assert.deepEqual(calls.at(-1),['mcuAssistant.components']);
 resources.state={needed:false};
 dirs=[f,a];bar.select(f);await update(()=>state.target==='STC32F12K54');
 const last=state.revision;
 for(const key of actions){
   await task(key);
   assert.equal(calls.at(-1)[0],platform.commands[key]||'mcuAssistant.'+key);
   if(!['import','newProject','serialMonitor','generateCode'].includes(key))assert.equal(calls.at(-1)[1].fsPath,f);
 }
 await task('project');assert.equal(bar.current(),a);assert.equal(state.target,'STC8A8K64D4');
 assert(!state.enabled.includes('debug'));
 const len=calls.length;
 dispatch({action:'flash',revision:last});
 dispatch({action:'unregisteredCommand',revision:state.revision});
 dispatch({action:'debug',revision:state.revision});
 await new Promise(r=>setTimeout(r,80));assert.equal(calls.length,len);
 await task('build');assert.equal(calls.at(-1)[1].fsPath,a);
 const orig=state.compact;await toggle();await update(()=>state.compact!==orig);
 busy=true;bar.update();await update(()=>state.enabled.length===1);assert.deepEqual(state.enabled,['log']);
 op={id:15,title:'编译',stopping:false};bar.update();await update(()=>state.op?.id===15);
 assert.deepEqual([...state.enabled].sort(),['log','stop']);const was=calls.length;
 dispatch({action:'stop',id:12,revision:state.revision});assert.equal(calls.length,was);
 dispatch({action:'stop',id:15,revision:state.revision});assert.deepEqual(calls.at(-1),['mcuAssistant.stop',15]);
 op={...op,stopping:true};bar.update();await update(()=>state.op?.stopping);assert.deepEqual(state.enabled,['log']);
 console.log('PASS stop target, stale stop and double stop guards');
 console.log('PASS 11 buttons, no project, multiple projects, STC8 guard, stale clicks, labels and busy state');
})().catch(e=>{console.error(e);process.exitCode=1});
