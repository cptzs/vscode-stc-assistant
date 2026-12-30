'use strict';
const net=require('node:net'),{randomBytes}=require('node:crypto'),{StringDecoder}=require('node:string_decoder');
const trace=require('./stm32-trace'),swd=require('./stm32-swd'),{fail}=require('./debug-inspect');
const capacity=65536;
async function open(part,hardware,rpc,clock,reserve=swd.freePort){
  if(!hardware?.swo)fail('UNSUPPORTED',trace.swoLabel(true,false,0,0),3);
  const streamId=randomBytes(16).toString('hex'),port=await reserve();
  const info={streamId,part,source:'swo',port:0,traceMHz:clock.traceMHz,swoKHz:clock.swoKHz};
  const command=trace.swoCommand(clock,port);
  const buffer=Buffer.alloc(capacity),decoder=new StringDecoder('utf8');
  let socket,timer,finish,length=0,dropped=0,closed=false,fault,last=performance.now();
  const feed=trace.itm(bytes=>{
    last=performance.now();
    const n=bytes.copy(buffer,length);
    length+=n;dropped+=bytes.length-n;
  });
  function dispose(){
    closed=true;socket?.destroy();finish?.();
  }
  async function disable(){
    await rpc.ask('itm port 0 off; stm32f1x.tpiu disable; list ok');
  }
  try{
    await rpc.ask(command);
    socket=net.connect(port,'127.0.0.1');
    socket.on('data',feed);
    socket.on('error',e=>{fault=e.message;finish?.();});
    socket.on('close',()=>{if(!closed)fault??='SWO 接收已断开';finish?.();});
    await new Promise((ok,no)=>{
      socket.setTimeout(3000,()=>no(Error('SWO 连接超时。')));
      socket.once('error',no).once('connect',()=>{socket.setTimeout(0);ok();});
    });
  }catch(e){dispose();await disable().catch(()=>{});throw e;}
  async function collect(duration){
    const ms=Number(duration);
    if(!Number.isInteger(ms)||ms<0||ms>30000)fail('ARGUMENT','采集时长应为 0～30000 ms。');
    if(closed||finish)fail('STREAM','流已关闭或正在采样。',6);
    if(ms&&!fault)await new Promise(ok=>{
      finish=()=>{clearTimeout(timer);finish=undefined;ok();};
      timer=setTimeout(finish,ms);
    });
    const read=buffer.subarray(0,length);
    const result={...info,format:'mcu/itm-1',bytes:length,base64:read.toString('base64'),output:decoder.write(read),
      status:fault||trace.swoLabel(true,true,length,performance.now()-last),
      reason:fault?'disconnected':closed?'interrupted':dropped?'limit':'window',dropped};
    length=0;dropped=0;
    return result;
  }
  return {info,collect,dispose,async stop(){
    const reading=!!finish;dispose();
    await disable();
    return {streamId,stopped:true,reading};
  }};
}
module.exports={open};
