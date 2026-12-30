'use strict';
const {detached}=require('./session-service');
// Only startup uses this channel. Once ready, the editor is an ordinary session client.
function launch(entry,config,{step,log=()=>{},check,approve}){
  step.check();
  return new Promise((resolve,reject)=>{
    const child=detached(entry);
    let done=false,initial,protectedWrite=false;
    const timer=setTimeout(()=>protectedWrite?cancel():finish(Error('调试宿主启动超时，请核对设备状态。')),240000);
    function finish(error){
      if(done)return;
      done=true;
      clearTimeout(timer);step.signal.removeEventListener('abort',cancel);
      if(child.connected)child.disconnect();
      child.unref();
      if(error)reject(error);else resolve(initial);
    }
    function send(message){
      if(!done&&child.connected)child.send(message,e=>{if(e)finish(e);});
    }
    function cancel(){send({type:'cancel'});}
    step.signal.addEventListener('abort',cancel,{once:true});
    child.on('error',finish);
    child.once('disconnect',()=>finish(Error('调试宿主启动连接断开。')));
    child.once('exit',()=>finish(Error('调试宿主提前退出。')));
    child.on('message',async m=>{
      if(done)return;
      try{
        switch(m.type){
          case 'log':log(m.text);break;
          case 'progress':if(!step.stopping())step(m.text,m.percent);break;
          case 'protect':
            protectedWrite=true;
            if(!step.stopping())step.protect();
            break;
          case 'written':protectedWrite=false;step.written();break;
          case 'check':case 'approve':{
            step.check();
            const ok=m.type==='approve'?await approve?.(Error(m.message)):await check?.();
            step.check();
            send({type:'answer',id:m.id,ok:m.type==='approve'?ok===true:true});
            break;
          }
          case 'error':finish(Object.assign(Error(m.error.message),m.error));break;
          case 'ready':
            step.check();
            if(initial||m.value.hostPid!==child.pid||m.value.part!==config.part||m.value.owner!=='gui'||
              m.value.targetState!=='halted'||!m.value.stopId||!m.value.session)throw Error('调试宿主未确认正确的暂停现场。');
            initial=m.value;send({type:'commit'});break;
          case 'committed':
            if(!initial)throw Error('未收到宿主启动结果。');
            finish();break;
          default:throw Error('调试宿主协议不匹配。');
        }
      }catch(e){
        if(!protectedWrite)finish(e);
        else cancel();
      }
    });
    try{send({type:'start',config});}catch(e){finish(e);}
  });
}
module.exports={launch};
