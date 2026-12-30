'use strict';
const service=require('./session-service');
function open(entry,config,serial=false){
  return new Promise((resolve,deny)=>{
    const child=service.detached(entry);
    const timer=setTimeout(()=>{
      if(child.connected)child.disconnect();
      deny(Error(serial?'串口启动超时。':'调试启动超时，请核对设备状态。'));
    },serial?16000:110000);
    const fail=e=>{clearTimeout(timer);deny(e);};
    child.once('error',fail);
    child.once('exit',()=>fail(Error(serial?'串口进程启动失败。':'调试进程启动失败。')));
    child.once('message',reply=>{
      clearTimeout(timer);
      if(reply.error)deny(Object.assign(Error(reply.error.message),reply.error));
      else resolve(reply);
      if(child.connected)child.disconnect();child.unref();
    });
    child.send(config);
  });
}
async function host(config,attach,controller,serial=false){
  let ready=false;
  try{
    await service.serve(config,attach,controller,serial,{
      starting:stop=>process.once('disconnect',()=>{if(!ready)void stop();}),
      ready:reply=>{process.send(reply);ready=true;}
    });
  }catch(e){
    if(process.connected)process.send({error:serial&&!e.exit?{message:e.message,code:'SERIAL',exit:8}:service.error(e)});
  }
}
module.exports={...service,open,host};
