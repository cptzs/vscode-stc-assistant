'use strict';
const net=require('node:net');
const {freePort}=require('./stm32-swd');
const flash=0x08000000;
function descriptor(bin,address,part){
  const d=require('./stm32-devices').get(part);
  const off=address-flash;
  if(!Number.isSafeInteger(off)||off<0||off%4||off+24>bin.length||bin.readUInt32LE(off)!==0x01010001||bin.readUInt32LE(off+20)!==0)
    throw Error('需要协议 1.1、DWT 时间源的 EventRecorderInfo。');
  const count=bin.readUInt32LE(off+4),buffer=bin.readUInt32LE(off+8),status=bin.readUInt32LE(off+16);
  const ram=(p,n)=>p>=d.ramBase&&p%4===0&&p+n<=d.ramEnd;
  if(count<8||count>512||(count&(count-1))||!ram(buffer,16*count)||!ram(status,36)||!(status+36<=buffer||buffer+16*count<=status))
    throw Error('事件缓冲区大小或 SRAM 地址异常。');
  return {count,buffer,status};
}
// Arm CMSIS-View 1.1. Producer publishes a record by releasing bit 26 last.
function decode(words,index,count){
  const [a,b,c,h]=words;
  if(words.length!==4||(h&0x0c000000)!==0x08000000||(h>>>20&15)!==(Math.floor(index/count)&15)||
     words.some(w=>w>>>31!==h>>>31))return;
  const [ts,x,y]=[a,b,c].map((w,i)=>((w&0x7fffffff)|((h<<(3-i))&0x80000000))>>>0);
  return {index,ts,x,y,id:h&65535,irq:!!(h&0x80000),single:(h&0x03000000)===0x03000000};
}
// One outstanding fixed request. The webview never supplies Tcl text or addresses.
function channel(port,samples){
  const socket=net.connect(port,'127.0.0.1');
  let pending,buffer='',fault;
  function fail(err){fault=err;pending?.reject(err);pending=null;socket.destroy();}
  socket.on('error',fail).once('close',()=>fail(Error('跟踪连接已结束。')));
  socket.setEncoding('utf8');
  function complete(){
    if(!pending?.ack||pending.data===undefined)return;
    const req=pending;pending=null;req.resolve(req.data);
  }
  // Avoid OpenOCD echoing every Tcl result into GDB's console.
  samples.on('words',msg=>{if(pending){pending.data=msg;complete();}});
  socket.on('data',chunk=>{
    buffer+=chunk;
    if(buffer.length>65536)return fail(Error('跟踪应答过长。'));
    if(!pending||!buffer.includes('\x1a'))return;
    const msg=buffer.split('\x1a')[0].trim();
    buffer='';
    if(msg){const req=pending;pending=null;req.reject(Error(msg.slice(0,200)));return;}
    pending.ack=true;complete();
  });
  const ask=cmd=>new Promise((resolve,reject)=>{
    if(fault||pending)return reject(fault||Error('采样请求尚未完成。'));
    const t=setTimeout(()=>fail(Error('跟踪读取超时。')),3000);
    pending={resolve:r=>{clearTimeout(t);resolve(r);},reject:e=>{clearTimeout(t);reject(e);}};
    socket.write('puts stdout [concat EVR_DATA ['+cmd+']]; flush stdout\x1a');
  });
  async function read(...areas){
    const msg=await ask('concat '+areas.map(([a,n])=>'[read_memory 0x'+a.toString(16)+' 32 '+n+']').join(' '));
    const words=msg.split(/\s+/).map(Number);
    if(words.length!==areas.reduce((s,a)=>s+a[1],0)||words.some(w=>!Number.isInteger(w)||w<0||w>0xffffffff))throw Error('目标内存读取不完整。');
    return words;
  }
  return {read,ask,close:()=>socket.destroy()};
}
function reader(desc,read){
  const {count,buffer,status}=desc;
  let cursor=0,init,last,loss=0,serial=0;
  return async()=>{
    const a=await read([status,9],[0xe0001000,2]);
    if(!a[5]||!a[8]||!(a[9]&1))throw Error('等待 Event Recorder 与 DWT 初始化。');
    const reset=init!==a[7]||((a[1]-cursor)>>>0)>0x7fffffff;
    if(reset){cursor=0;init=a[7];last=undefined;loss=0;serial=0;}
    const distance=(a[1]-cursor)>>>0,n=Math.min(count,distance);
    let idx=(a[1]-n)>>>0;
    const first=Math.min(n,count-idx%count),rows=[];
    if(n){
      const ranges=[[buffer+idx%count*16,first*4]];
      if(first<n)ranges.push([buffer,(n-first)*4]);
      const block=await read(...ranges,[status,9]);
      const after=block.slice(n*4);
      if(after[7]!==init||((after[1]-a[1])>>>0)>0x7fffffff){init=undefined;throw Error('目标重启，重新同步。');}
      loss+=distance-n;
      if(distance>n)last=undefined;
      cursor=idx;
      for(let j=0;j<n;j++,idx=(idx+1)>>>0){
        const ev=decode(block.slice(4*j,4*j+4),idx,count);
        if(((after[1]-idx)>>>0)>count){loss++;last=undefined;cursor=(idx+1)>>>0;continue;}
        if(!ev)break;
        cursor=(idx+1)>>>0;
        ev.key=++serial;
        ev.hz=a[5];
        ev.delta=last&&last.hz===ev.hz&&ev.id!==0xff03?(ev.ts-last.ts)>>>0:null;
        last=ev;
        rows.push(ev);
      }
    }
    return {rows,reset,loss,written:a[2],dropped:a[3],hz:a[5],cycles:a[10],comparators:a[9]>>>28,enabled:!!(a[0]&1)};
  };
}
// Unformatted ITM. Only accept stimulus port 0, skip other source packets and timestamps.
function itm(emit){
  let skip=0,text=0,extension=false,zeros=0;
  return bytes=>{
    const chars=[];
    for(const b of bytes){
      if(skip){if(text)chars.push(b);skip--;continue;}
      if(extension){extension=!!(b&128);continue;}
      if(!b){zeros++;continue;}
      if(zeros>=5&&b===128){zeros=0;continue;}
      zeros=0;
      if(b&3){skip=1<<((b&3)-1);text=(b&0xfc)===0;}
      else if((b&128)||b===0x94||b===0xb4)extension=true;
    }
    if(chars.length)emit(Buffer.from(chars));
  };
}
function swoLabel(enabled,supported,bytes,elapsed){
  if(!enabled)return '';
  if(!supported)return '探针或目标未声明 SWO UART 支持';
  if(bytes)return 'SWO · '+bytes+' B';
  return elapsed>=4000?'未检测到 SWO 连接 · 请检查 PB3、时钟和 ITM 输出':'等待 SWO 数据…';
}
function swoCommand(c,port){
  const {traceMHz,swoKHz}=require('./stm32-swd').settings(c);
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('SWO 端口异常。');
  return 'stm32f1x.tpiu configure -protocol uart -formatter off -traceclk '+traceMHz*1000000+
    ' -pin-freq '+swoKHz*1000+' -output :'+port+'; stm32f1x.tpiu enable; itm port 0 on; list ok';
}
async function start(server,c,desc,notify){
  const rpc=channel(server.tracePort,server.samples);
  const sample=desc&&reader(desc,rpc.read);
  const decoder=new (require('node:string_decoder').StringDecoder)('utf8');
  let closed=false,timer,stream,swoError='',bytes=0,output='',since=Date.now();
  if(c.swo&&server.hardware.swo){
    try{
      const port=await freePort();
      await rpc.ask(swoCommand(c,port));
      stream=net.connect(port,'127.0.0.1');
      stream.on('error',e=>{swoError='SWO 接收失败 · '+e.message;});
      const feed=itm(b=>{bytes+=b.length;since=Date.now();output=(output+decoder.write(b)).slice(-4096);});
      stream.on('data',feed);
      stream.on('close',()=>{if(!closed&&!swoError)swoError='SWO 接收已断开';});
      since=Date.now();
    }catch(e){swoError='SWO 启动失败 · '+e.message;}
  }
  async function poll(){
    let state={rows:[]};
    try{if(sample)state=await sample();}catch(e){state.error=e.message;}
    if(closed)return;
    const idle=Date.now()-since;
    state.swo=swoError||swoLabel(c.swo,server.hardware.swo,idle>=4000?0:bytes,idle);
    state.output=output;
    notify(state);
    timer=setTimeout(poll,state.error?600:sample?40:250);
  }
  void poll();
  function stop(){closed=true;clearTimeout(timer);stream?.destroy();rpc.close();}
  server.closed.then(stop);
  return {dispose:stop,clear:()=>{output='';}};
}
module.exports={swoCommand,channel,descriptor,decode,reader,itm,swoLabel,start};
