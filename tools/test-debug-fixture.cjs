'use strict';
// Executed only in Node tests and isolated extension-development windows. No transport drivers.
const fs=require('node:fs'),path=require('node:path');
const src=fs.existsSync(path.join(__dirname,'stc','extension','debug-runtime.js'))?'./stc/extension/':'../插件源码/';
const runtime=require(src+'debug-runtime'),backend=require(src+'embedded-control');
runtime.run({
  onMessage:fn=>process.on('message',fn),
  onDisconnect:fn=>process.once('disconnect',fn),
  send:msg=>{if(process.connected)process.send(msg,()=>{});}
},{
  controller:()=>backend.controller,
  async open({dir,ask=false},io){
    const record=m=>fs.appendFileSync(path.join(dir,'events.txt'),m+'\n');
    record('open '+process.pid);
    io.step('mock',1);
    if(ask){
      await io.check();
      if(!await io.approve('mock'))throw Error('rejected');
      io.step.protect();
      await new Promise(ok=>setTimeout(ok,150));
      record('write-complete');io.step.written();
    }
    let pc=1;
    const fresh=async()=>{};
    const device={
      state:async()=>({pc,running:false}),frame:line=>({file:'src/main.c',line}),
      read:async()=>({value:String(pc)}),clear:async()=>{},step:async()=>({pc:++pc,running:false}),
      fresh,resolve:()=>5,returnPc:()=>undefined,registerNames:['pc'],registers:async()=>({pc}),
      stop:async()=>record('close '+process.pid)
    };
    return {device,image:Buffer.from('mock'),fresh};
  }
});
