'use strict';
// Windows Node 24. Uses the real offline compiler and disposable child processes.
// The ISP transport is replaced before import. No serial / HID device is opened.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const cp=require('node:child_process'),Module=require('node:module');
const {createTask}=require('../task');
const lab=fs.mkdtempSync(path.join(os.tmpdir(),'stc-stop-'));
const spawn=cp.spawn,load=Module._load;
let child,mode;
cp.spawn=(exe,argv,opts)=>{
  assert.equal(path.basename(exe),'newisp.exe');assert.equal(argv[0],'burn');
  assert.equal(opts.env.STC_ASSISTANT_ERASE_GATE,'1');
  const fake=[
    "const out=s=>process.stderr.write(s+'\\n');",
    "out('STC_PROGRESS 5');",
    "if(process.argv[1]==='wait')setTimeout(()=>process.exit(2),8000);",
    "else {",
    "  process.stderr.write('STC_CON');setTimeout(()=>out('FIRM_ERASE'),15);",
    "  let s='';process.stdin.on('data',b=>s+=b);",
    "  process.stdin.on('end',()=>{if(s!=='STC_ERASE_OK\\n')process.exit(4);",
    "    out('STC_PROGRESS 25');setTimeout(()=>{out('STC_PROGRESS 90');out('STC_PROGRESS 100');process.exit(process.argv[1]==='fault'?6:0);},90);",
    "  });",
    "}"].join('\n');
  child=spawn(process.execPath,['-e',fake,mode],opts);return child;
};
const flash=require('../flash');
cp.spawn=spawn;
const dist=require('../distribution'),p=require('../project'),compiler=require('../compiler');
const cmds={},dispose={dispose(){}},no=()=>{};
let target,adapter;
const otherSession={type:'other'};
const fakeHost={
 window:{createStatusBarItem:()=>({hide:no,show:no,...dispose})},commands:{
   registerCommand(id,fn){cmds[id]=fn;return dispose;},executeCommand:async()=>{}},
 StatusBarAlignment:{Right:1},ThemeColor:class{},CancellationTokenSource:class{cancel(){}dispose(){}},
 EventEmitter:class{fire(){}dispose(){}},debug:{activeDebugSession:otherSession,async stopDebugging(session){
   assert.notEqual(session,otherSession);assert(session);target=session;
   adapter.handleMessage({seq:9,type:'request',command:'terminate',arguments:{}});
   await adapter.chain;
 }}};
Module._load=function(n,...a){return n==='vscode'?fakeHost:load.call(this,n,...a);};
const {display}=require('../display'),{Adapter}=require('../debug');
Module._load=load;
async function main(){
 const root=path.resolve(__dirname,'..');
 const entry=process.argv[2]?{...dist.pinned,dir:path.resolve(process.argv[2])}:
   await dist.deploy(lab,dist.readArchive(fs.readFileSync(path.join(root,'offline',dist.nameFor('0.93'))),'0.93'));
 assert(await dist.verified(entry),'Expected verified local STC CLI');
 const dir=path.join(lab,'project');
 fs.cpSync(path.resolve(root,'..','Link1D调试','STC32F12K54'),dir,{recursive:true});
 const snap=await p.snapshot(dir),build=step=>compiler.build(snap,lab,entry,no,true,null,step);
 const old=await build(createTask(no)),data=[old.hex,old.debugFile].map(f=>fs.readFileSync(f));
 const task=createTask(no);
 // Trigger cancellation only after the compiler child has been created.
 const on=task.signal.addEventListener.bind(task.signal);let spawned=false;
 task.signal.addEventListener=(name,fn,opts)=>{on(name,fn,opts);spawned=true;setTimeout(task.stop,25);};
 await assert.rejects(build(task),e=>e.code==='MCU_STOP');assert(spawned);
 assert.deepEqual([old.hex,old.debugFile].map(f=>fs.readFileSync(f)),data);
 const again=await build(createTask(no));assert(again.debugFile);assert.equal(again.bytes,old.bytes);
 console.log('PASS cancel live CLI, preserve HEX + debug map, then rebuild');
 for(const transport of ['uart','usb']){
   const c={...flash.defaults('STC32F12K54'),method:transport,port:'COM255'};
   for(mode of ['wait','write','fault']){
     const events=[];
     const step=createTask((_,n,stopping)=>{
       if(!stopping){events.push(n);if(n===(mode==='wait'?5:25))step.stop();}
     });
     const t=flash.invoke(flash.args(c,'fixture.hex'),c.target,no,lab,step);
     if(mode==='wait'){await assert.rejects(t,e=>e.code==='MCU_STOP');assert(child.killed);assert(!step.didWrite());}
     else{
       if(mode==='fault')await assert.rejects(t,/下载器返回 6/);
       else{await t;assert(step.didWrite());assert.throws(step.check,e=>e.code==='MCU_STOP');}
       assert(!child.killed);assert(step.stopping());assert.equal(child.exitCode,mode==='write'?0:6);
     }
   }
   console.log('PASS '+transport+' mocked handshake abort, grant protection, report real failure after stop');
 }
 let id=0,done=[],releases=0;const ctx={subscriptions:[]};
 const out={start:()=>++id,appendLine:no,progress:no,finish:(...args)=>done.push(args)};
 const ui=display(ctx,out),stop=cmds['mcuAssistant.stop'];
 const session={type:'stc-link1d',id:'fixture'},steps=[];
 const link={ask:async cmd=>{steps.push(cmd);return {running:cmd==='go',pc:0xff0000};},end:async()=>steps.push('end')};
 adapter=new Adapter(link,{symbols:[]},out,()=>{releases++;});adapter.running=true;
 await ui.run('debug',dir,async step=>{step.bindDebug(session,adapter);return {bytes:3};});
 assert(ui.busy());assert.equal(await stop(id+2),false);assert.equal(target,undefined);
 assert.equal(await stop(id),true);assert.equal(target,session);assert.equal(await stop(id),false);
 assert.equal(releases,1);assert.deepEqual(steps,['halt','clear','go','end']);assert(!ui.busy());assert.equal(done[0][0],'success');
 await ui.run('build',dir,async step=>{assert.equal(await stop(id-1),false);await stop(id);step.check();});
 assert.equal(done.at(-1)[0],'stopped');assert(!ui.busy());
 await ui.run('flash',dir,async step=>{step.protect();await stop(id);step('芯片选项',100);step.written();});
 assert.match(done.at(-1)[1],/固件已写入/);assert(!ui.busy());
 for(const d of ctx.subscriptions)d.dispose();
 console.log('PASS stop exact Link1D session, cleanup, stale ID, duplicate stop, safe end label');
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
