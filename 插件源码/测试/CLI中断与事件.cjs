'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {list,get}=require('../stm32-devices'),irq=require('../stm32-irq'),trace=require('../stm32-event-stream');
const report=require('../trace-report'),{parse}=require('../mcu-cli');
const part='STM32F103RCT6',d=get(part);
async function interrupts(){
  for(const device of list){
    const h=irq.handlers(device),group=device.macro.slice(-1);
    assert.equal(h.filter(Boolean).length,({6:38,B:43,E:60,G:60})[group]);
    assert.equal(h[28],'TIM2_IRQHandler');
    assert.equal(h[24],group==='G'?'TIM1_BRK_TIM9_IRQHandler':'TIM1_BRK_IRQHandler');
    if(group==='6')assert.equal(h[30],null);
  }
  const table=Buffer.alloc(304),scb=Buffer.alloc(8);
  const read=async(a,n)=>a===0xe000ed04?scb:a===d.flashBase||a===0?table:Buffer.alloc(n);
  const send=async()=>({value:'0x08000101 <TIM2_IRQHandler>'});
  const resolve=()=>irq.resolve(d,read,send,'TIM2_IRQHandler');
  await assert.rejects(resolve(),{code:'VECTOR'});
  table.writeUInt32LE(0x08000101,44*4);
  assert.equal((await resolve()).irq,28);
  table.writeUInt32LE(0x08000101,43*4);
  await assert.rejects(resolve(),{code:'VECTOR'});
  table.writeUInt32LE(0,43*4);
  table.writeUInt32LE(0x08000103,44*4);
  await assert.rejects(resolve(),{code:'VECTOR'});
  await assert.rejects(irq.resolve(d,read,send,'TIM2_IRQHandler;continue'),{code:'ARGUMENT'});
  await assert.rejects(irq.snapshot(d,(a,n)=>a===0?Buffer.alloc(n):read(a,n)),{code:'VECTOR'});
  scb.writeUInt32LE(0x40000000,4);
  await assert.rejects(resolve(),{code:'VECTOR'});
}
async function events(){
  const img=Buffer.alloc(24);
  [0x01010001,8,0x20000100,0,0x20000000,0].forEach((v,i)=>img.writeUInt32LE(v,i*4));
  let cursor=10,valid=true;
  async function read(...ranges){
    const status=[1,cursor,10,3,0,8000000,0,1,1];
    if(ranges[0][0]===d.ramBase)return [...status,Number(valid),120];
    const rows=[];
    for(const [addr,n] of ranges.slice(0,-1)){
      for(let j=0;j<n/4;j++){
        const slot=(addr-0x20000100)/16+j,i=cursor-1-((cursor-1-slot)&7);
        rows.push(i,2,3,0x0b080101|((i>>3&15)<<20));
      }
    }
    return [...rows,...status];
  }
  const stream=trace.create(part,img,d.flashBase,read);
  const data=await stream.collect(0);
  assert.equal(data.rows.length,8);assert.equal(data.loss,2);assert.equal(data.dropped,3);
  assert.equal(report.summary(data).irqRecords,8);
  assert.equal((await stream.collect(0)).rows.length,0);
  cursor=1;
  assert.equal((await stream.collect(0)).rows.length,1);
  await assert.rejects(stream.collect(30001),{code:'ARGUMENT'});
  valid=false;
  await assert.rejects(stream.collect(0),{code:'TRACE_READ'});valid=true;
  const active=stream.collect(3000);
  await assert.rejects(stream.collect(0),{code:'STATE'});
  stream.stop();
  assert.equal((await active).reason,'stopped');
  await assert.rejects(stream.collect(0),{code:'STATE'});
  assert.throws(()=>trace.create(part,img,d.flashBase+12,read));
  assert.throws(()=>report.summary({...data,rows:[{id:-1}]}),{code:'TRACE_FILE'});
  const tmp=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'mcu-trace-'));
  const file=path.join(tmp,'events.json');
  await assert.rejects(report.capture(file,async()=>{throw Error('stale');}),/stale/);
  assert.equal((await report.capture(file,async()=>data)).records,8);
  assert.deepEqual((await report.report(file)).events,[{id:257,count:8,irq:8}]);
  await assert.rejects(report.capture(file,assert.fail),{code:'TRACE_FILE'});
  await assert.rejects(report.capture(file+'.txt',assert.fail),{code:'TRACE_FILE'});
}
async function swoTest(){
  const net=require('node:net'),swo=require('../stm32-swo'),clock={traceMHz:72,swoKHz:1000};
  await assert.rejects(swo.open(part,{swo:false}),{code:'UNSUPPORTED'});
  const server=net.createServer(s=>{s.on('error',()=>{});s.write(Buffer.from([1,65,9,66,1,67]));});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const cmds=[];
  let stream;
  try{
    stream=await swo.open(part,{swo:true},{ask:async s=>cmds.push(s)},clock,async()=>server.address().port);
    const data=await stream.collect('150');
    assert.equal(data.output,'AC');assert.equal(report.summary(data).bytes,2);
    await assert.rejects(stream.collect('40000'),{code:'ARGUMENT'});
    assert.equal((await stream.collect('0')).bytes,0);
  }finally{try{await stream?.stop();}finally{server.close();}}
  assert(cmds[1].includes('disable'));
}
async function run(){
  assert.equal(parse(['build','--events','on']).events,'on');
  assert.throws(()=>parse(['trace','start','--session','s','--stop','x','--source','swo']),{exit:2});
  await interrupts();await events();await swoTest();
  console.log('PASS IRQ vectors, shared handlers, VTOR, SWO port filter, events, overflow, cancellation, offline report and collision guards');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
