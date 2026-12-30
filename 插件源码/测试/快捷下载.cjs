'use strict';
// Offline only. Verify the mode matrix, two isolated connection stages and no replay of a failed write.
const assert=require('node:assert/strict'),quick=require('../quick'),swd=require('../swd');
const flash=require('../flash'),chips=require('../chips.json'),{createTask}=require('../task');
const target='STC32F12K54',dir='lab',devices={ports:[{port:'COM12',name:'Board'}],hid:[]};
let count=0;
for(const [t,chip] of Object.entries(chips)){
  for(const method of flash.methods(t)){
    const c={...flash.defaults(t),method,port:'COM12'},q=quick.form(dir,c,devices);
    const edit=(field,value)=>quick.changed(dir,c,{token:q.token,field,value},devices);
    assert.throws(()=>edit('target','STC8A8K64D4'));
    assert.throws(()=>quick.changed('other',c,{token:q.token,field:'method',value:'uart'},devices));
    for(const [hz,label,off] of q.hz){
      const ok=method==='uart'||method==='usb'&&t!=='STC32G144K246'&&hz!==32000000&&hz<=45158400;
      assert.equal(off,!ok);
      if(ok)flash.validate(edit('ircHz',hz).next,t);
      else assert.throws(()=>flash.validate(edit('ircHz',hz).next,t));
      count++;
    }
    if(t.startsWith('STC8'))for(const m of ['usb','swd'])assert.throws(()=>edit('method',m));
    if(t==='STC32G12K128'){
      assert.deepEqual(q.methods,['uart']);
      for(const old of ['usb','swd']){
        const saved={...c,method:old},locked=quick.form(dir,saved,devices);
        assert.equal(locked.accessBlock,flash.accessBlock(t,old));
        assert.equal(locked.writeBlock,locked.accessBlock);
        assert.throws(()=>edit('method',old),/暂停/);
        for(const [field,value] of [['method','uart'],['ircHz',24000000],[locked.link,locked.value]]){
          assert.throws(()=>quick.changed(dir,saved,{token:locked.token,field,value},devices),/暂停/);
          assert.equal(saved.method,old);
        }
      }
    }
    if(t==='STC32G144K246'){
      assert.deepEqual(q.methods,['uart','swd']);assert.match(q.usbBlock,/擦除前/);
      assert.throws(()=>edit('method','usb'),/擦除前/);
      if(method==='usb'){
        assert.equal(q.writeBlock,q.usbBlock);
        for(const [k,x] of [['resetPin','io'],['eepromKiB',2],['ircHz',24000000]])assert.throws(()=>edit(k,x),/擦除前/);
        assert.equal(edit('method','uart').next.method,'uart');
      }
    }
    if(method==='swd')for(const [k,x] of [['resetPin','io'],['eepromKiB',2],['ircHz',0]])assert.throws(()=>edit(k,x));
    if(method==='uart')assert.throws(()=>edit('port','COM77'));
    assert.equal(q.step,chip.step/1024);
  }
}
const c={...flash.defaults(target),method:'swd',swdMode:'first',swdKHz:600};
const hex=':03000000020003F8\n:00000001FF\n',blank=Buffer.alloc(512,255);
function error(reason){return Object.assign(Error(reason),{reason});}
(async()=>{
  let seen=[],writes=0,flashData=blank;
  // Replacing open before any test ensures this file cannot reach the USB device.
  const id={id:'F874',uid:'f8740102030405',khz:600,partition:216,edata:4096,limit:55296,begin:0xff0000,end:0xffd800,timing:24};
  swd.open=async (cfg,write)=>{
    seen.push([write,cfg.swdKHz]);
    if(seen.length===1||seen.length===3)throw error('handshake');
    return {requestedKHz:cfg.swdKHz,info:{...id,khz:cfg.swdKHz},read:async()=>flashData,put:async(k,b,d)=>{writes++;flashData=d;},
      ask:async()=>({running:true}),end:async()=>{}};
  };
  const result=await swd.program(c,hex,createTask(()=>{}));
  assert.equal(result.verified,512);assert.equal(writes,1);assert.equal(c.swdKHz,600);
  assert.deepEqual(seen,[[true,600],[true,300],[false,300],[false,100]]);
  for(const reason of ['wrong-model','bad-limit','reset-pc','link-busy','handshake','timeout']){
    let n=0;swd.open=async()=>{n++;throw error(reason);};
    await assert.rejects(swd.program(c,hex),e=>e.reason===reason&&e.message.includes('未擦写'));
    assert.equal(n,['handshake','timeout'].includes(reason)?2:1);
  }
  let opened=0;writes=0;
  swd.open=async()=>{
    opened++;
    return {info:id,read:async()=>blank,put:async()=>{writes++;throw error('timeout');},end:async()=>{}};
  };
  await assert.rejects(swd.program(c,hex),/已开始写入/);
  assert.equal(opened,1);assert.equal(writes,1);
  const stop=createTask(()=>{});let attempts=0;
  swd.open=async()=>{attempts++;throw error('handshake');};
  await assert.rejects(swd.program(c,hex,stop,()=>stop.stop()),e=>e.code==='MCU_STOP');
  assert.equal(attempts,1);
  console.log('PASS',count,'frequency choices, transport guards, bounded retries, cancelled retry, exactly one write and no repeat on write timeout');
})().catch(e=>{console.error(e);process.exitCode=1;});
