'use strict';
const part='STM32F103RCT6';
const assert=require('node:assert/strict'),s=require('../stm32-swd'),t=require('../stm32-trace');
const blob=Buffer.alloc(32);
[0x01010001,8,0x20000100,0x20000080,0x20000000,0].forEach((w,i)=>blob.writeUInt32LE(w,i*4));
const desc=t.descriptor(blob,0x08000000,part);
assert.throws(()=>t.descriptor(blob,NaN,part));
blob.writeUInt32LE(0x2000bff0,8);
assert.throws(()=>t.descriptor(blob,0x08000000,part));
assert.throws(()=>s.settings({events:'yes'}));assert.throws(()=>s.settings({traceMHz:73}));
const msg='MCU_ID 1BA01477 10036414 256 411FC231\nMCU_TRACE 40000001 00000CA1';
assert.equal(s.info(msg).swo,false);
assert.equal(s.info(msg+'\nCMSIS-DAP: SWO-UART supported').swo,true);
assert.equal(s.info(msg).comparators,4);
assert.match(t.swoLabel(true,true,0,4100),/未检测到 SWO 连接/);
assert.doesNotMatch(t.swoLabel(true,false,0,4100),/未检测到/);
assert.equal(t.swoLabel(false,true,0,4100),'');
let text='';
const feed=t.itm(b=>text+=b.toString());
feed([0x01,65,0x09,90,0x02,66]);feed([67,0x70,0x05,60,1,68]);
assert.equal(text,'ABCD');
const record=i=>[(i-1)>>>0&0x7fffffff,i,i+1,0x0b000101|(i===0?0x10000000:0)|((i>>3&15)<<20)];
const torn=record(1);torn[1]=0x80000000;
assert(!t.decode(torn,1,8));
assert(!t.decode(record(1),9,8));
let cursor=2;
async function read(...ranges){
 const status=[1,cursor,cursor,0,0,8000000,1,1,1];
 if(ranges[0][0]===desc.status)return [...status,0x40000001,999];
 const block=[];
 for(const [addr,n] of ranges.slice(0,-1)){
   for(let j=0;j<n/4;j++){
     const slot=(addr-desc.buffer)/16+j;
     block.push(...record(cursor-1-((cursor-1-slot)&7)));
   }
 }
 return [...block,...status];
}
(async()=>{
 const sample=t.reader(desc,read);
 let data=await sample();
 assert.equal(data.rows[0].ts,0xffffffff);assert.equal(data.rows[1].delta,1);
 assert.equal((await sample()).rows.length,0);
 cursor=10;data=await sample();assert.deepEqual(data.rows.map(r=>r.x),[2,3,4,5,6,7,8,9]);
 cursor=22;data=await sample();assert.equal(data.loss,4);assert.equal(data.rows[0].delta,null);
 cursor=1;data=await sample();assert(data.reset);assert.equal(data.loss,0);
 console.log('PASS EVR ring, wrap, loss, reset, bounds, SWO capability and ITM framing');
})().catch(e=>{console.error(e);process.exitCode=1;});
