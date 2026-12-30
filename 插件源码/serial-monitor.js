'use strict';
const serial=require('./serial-session'),ports=require('./system-ports');
const {setTimeout:delay}=require('node:timers/promises');
const {capacity,packet,reader,output,frame}=require('./serial-codec');
const problem=(code,message,exit=8)=>Object.assign(Error(message),{code,exit});
const invalid=message=>{throw problem('ARGUMENT',message,2);};
const busy=()=>{throw problem('BUSY','已有串口收发任务，请等待结束或关闭会话。',6);};
function configuration(port,baud,framing='8N1'){
  const format=frame(framing);
  try{return serial.validate({port,baud,...format},true);}
  catch(e){invalid(e.message);}
}
async function connect(config,{list=ports.list,launch}={}){
  const options=serial.validate(config, true);
  const simulated=options.port==='LOOP';
  if(!simulated&&!(await list()).some(item=>item.port===options.port))
    throw problem('TARGET','串口未枚举到，请重新运行 serial list。');
  const buffer=Buffer.alloc(capacity);
  let rx=0,tx=0,unread=0,dropped=0,phase='opening',sending=false,reading,writing,ended,opened;
  const closed=new Promise(ok=>ended=ok),ready=new Promise((ok,no)=>opened={ok,no});
  const lifetime=new AbortController();
  const status=()=>({...options,simulated,phase,rx,tx,unread,dropped,sending,reading:!!reading,capacity});
  function event(m){
    if(m.type!=='state')return;
    phase=m.phase;
    if(phase==='open'){
      opened.ok();
      if(m.error)writing?.no(problem('ENCODING',m.note));
    }
    if(phase==='closed'){
      const err=problem('DISCONNECTED',m.note);
      opened.no(err);writing?.no(err);reading?.no(err);
      lifetime.abort();ended();
    }
  }
  function record(row){
    if(row.dir==='TX'){tx+=row.size;writing?.ok(row.size);return;}
    const b=Buffer.from(row.b64,'base64');
    rx+=b.length;
    const lost=Math.max(0,unread+b.length-capacity);
    if(lost){buffer.copyWithin(0,lost,unread);unread-=lost;dropped+=lost;}
    unread+=b.copy(buffer,unread);
    reading?.inspect();
  }
  const session=serial.create(event,launch,record);
  await session.connect(options,'cli');
  await ready;
  function ensure(){
    if(phase!=='open')throw problem('DISCONNECTED','串口已断开。');
  }
  function clear(){
    ensure();
    if(reading||sending)busy();
    const discarded=unread;
    unread=rx=tx=dropped=0;
    return {...status(),discarded};
  }
  function receive(plan,signal){
    ensure();
    if(reading)busy();
    const {encoding,until,duration,max,match}=plan;
    return new Promise((resolve,reject)=>{
      const cancel=()=>no(problem('CANCELLED','已取消读取。',6));
      const timer=setTimeout(()=>finish('timeout'),duration);
      function reset(){clearTimeout(timer);signal?.removeEventListener('abort',cancel);reading=null;}
      function no(e){reset();reject(e);}
      function finish(reason,length=Math.min(max,unread)){
        reset();
        const bytes=buffer.subarray(0,length);
        const data=output(encoding,bytes),base64=bytes.toString('base64');
        buffer.copyWithin(0,length,unread);unread-=length;
        resolve({...status(),encoding,bytes:length,data,base64,reason,matched:until===undefined?null:reason==='matched'});
      }
      function inspect(){
        const end=match(buffer.subarray(0,Math.min(max,unread)));
        if(end)finish('matched',end);
        else if(unread>=max)finish('limit');
        else if(!duration)finish('poll');
      }
      reading={inspect,no};
      signal?.addEventListener('abort',cancel,{once:true});
      if(signal?.aborted)cancel();else inspect();
    });
  }
  async function transmit(plan,signal){
    ensure();
    if(sending)busy();
    const {message,count,interval}=plan;
    sending=true;
    const start=Date.now();
    let bytes=0;
    const abort=signal?AbortSignal.any([lifetime.signal,signal]):lifetime.signal;
    try{
      for(let i=0;i<count;i++){
        // No retries and no catch-up bursts after a slow driver write.
        if(i)await delay(interval,undefined,{signal:abort});
        if(abort.aborted||Date.now()-start>60000)throw problem('CANCELLED','发送任务已取消或超时。',6);
        ensure();
        bytes+=await new Promise((ok,no)=>{writing={ok,no};session.write(message);});
        writing=null;
      }
    }finally{writing=null;sending=false;}
    return {...status(),bytes,count};
  }
  let exchanging=false;
  async function exchange(send,read,signal){
    ensure();
    if(sending||reading||exchanging)busy();
    if(unread)throw problem('UNREAD','存在未读数据，请先 serial read 或 serial clear，避免误认旧回复。',6);
    exchanging=true;
    try{
      const sent=await transmit(send,signal);
      return {...await receive(read,signal),sentBytes:sent.bytes};
    }finally{exchanging=false;}
  }
  function guard(fn){return (...args)=>{if(exchanging)busy();return fn(...args);};}
  return {status,closed,clear:guard(clear),read:guard(receive),send:guard(transmit),exchange,stop:()=>session.close()};
}
module.exports={configuration,packet,reader,connect,capacity};
