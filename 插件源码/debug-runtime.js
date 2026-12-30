'use strict';
const {serve,hash}=require('./session-service'),{createTask}=require('./task');
// Control of a live target never depends on a parent process or an editor callback.
function run({send,onMessage,onDisconnect},{open,controller}){
  let launched=false,ready=false,committed=false,closed=false,stop,question,sequence=0;
  function notify(type,data={}){
    if(!closed&&!committed)send({type,...data});
  }
  const step=createTask((text,percent)=>notify('progress',{text,percent}));
  const {protect,written}=step;
  step.protect=()=>{protect();notify('protect');};
  step.written=()=>{written();notify('written');};
  function cancel(){
    step.stop();
    question?.reject(step.signal.reason);question=undefined;
    if(ready)void stop?.().finally(()=>notify('error',{error:{message:'用户已停止任务',code:'MCU_STOP'}}));
  }
  function ask(type,message){
    step.check();
    if(closed||question||committed)throw Error('无法向启动端核实调试操作。');
    return new Promise((resolve,reject)=>{
      question={id:++sequence,resolve,reject};
      notify(type,{id:question.id,message});
    });
  }
  onDisconnect(()=>{
    closed=true;
    if(!committed)cancel();
  });
  onMessage(m=>{
    if(closed||committed)return;
    if(m.type==='cancel'){cancel();return;}
    if(m.type==='answer'&&question?.id===m.id){
      question.resolve(m.ok===true);question=undefined;return;
    }
    if(m.type==='commit'&&ready&&!step.stopping()){
      committed=true;
      send({type:'committed'});
      return;
    }
    if(m.type==='start'&&!launched){
      launched=true;
      void start(m.config).catch(e=>{
        notify('error',{error:{message:e.message,code:e.code,exit:e.exit}});
      });
    }
  });
  async function start(options){
    const {dir,platform,part,operations}=options;
    const cfg={dir,part,info:{part,platform},operations};
    const io={step,log:text=>notify('log',{text}),check:()=>ask('check'),approve:message=>ask('approve',message)};
    let summary;
    await serve(cfg,async()=>{
      const r=await open(options,io);
      try{
        step.check();
        cfg.fresh=r.fresh;
        cfg.artifact='sha256:'+hash(Buffer.concat([Buffer.from(part),Buffer.from(r.image)]));
        cfg.live=!!r.live;cfg.gdb=r.gdb;cfg.elf=r.elf;
        summary=r.summary;
        return r.device;
      }catch(e){await r.device.stop();throw e;}
    },(c,id,device,shutdown)=>{
      step.check();
      return controller(platform)(c,id,device,shutdown);
    },false,{
      owner:'gui',starting:fn=>{stop=fn;},
      ready:r=>{
        step.check();ready=true;
        notify('ready',{value:{...r,part,summary}});
      }
    });

  }
}
module.exports={run};
