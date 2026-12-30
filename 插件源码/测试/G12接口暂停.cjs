'use strict';
// Exercise the transport boundary without running a helper or accessing a board.
const assert=require('node:assert/strict'),cp=require('node:child_process');
const fs=require('node:fs/promises'),path=require('node:path');
const g12='STC32G12K128',g144='STC32G144K246',f12='STC32F12K54',stc8='STC8A8K64D4';
const hex=':03000000020003F8\n:00000001FF\n',port='COM12';
const root=path.join(__dirname,'G12 virtual project'),blocked=[],undo=[];
function replace(obj,key,stub){
  const original=obj[key];undo.push(()=>{obj[key]=original;});obj[key]=stub;
}
function forbidden(name){
  return ()=>{blocked.push(name);throw Error('unexpected side effect: '+name);};
}
async function scans(flash){
  const ports=require('../ports'),calls=[];
  replace(require('../system-ports'),'list',forbidden('system port discovery'));
  replace(flash,'invoke',async(args,target)=>{
    assert.deepEqual(args,['list']);
    calls.push(target);
    // Even if an earlier helper returns a Writer, it must not leak into G12.
    return 'STC_PORT\tCOM12\tBoard\tUART\t0\t0\t0\n'+
      'STC_HID\t\\\\?\\hid#vid_34bf&pid_1001#fixture\tWriter\nSTC_END\n';
  });
  for(const parts of [[g12,f12,g12,f12],[f12,g12,f12,g12]]){
    calls.length=0;
    const results=await Promise.all(parts.map(part=>ports.scan(undefined,part)));
    assert.deepEqual(calls,parts.slice(0,2).map(part=>part===g12?g12:undefined));
    for(const [i,result] of results.entries()){
      assert.deepEqual(result.ports.map(p=>p.port),[port]);
      assert.deepEqual(result.hid.map(h=>h.name),parts[i]===g12?[]:['Writer']);
    }
  }
  calls.length=0;
  assert.deepEqual((await ports.forWrite({},g12)).hid,[]);
  assert.equal((await ports.scan(undefined,g144)).hid.length,1);
  assert.deepEqual(calls,[g12,undefined]);
}
async function test(){
  for(const key of ['spawn','spawnSync','fork','exec','execSync','execFile','execFileSync'])
    replace(cp,key,forbidden(key));
  const flash=require('../flash'),swd=require('../swd'),params=require('../stc-parameters');
  const config=(target,method='uart')=>({...flash.defaults(target),port,method});
  const current=config(g12),args=flash.args(current,'image.hex');
  assert.deepEqual(flash.methods(g12),['uart']);
  assert.deepEqual(flash.writableMethods(g12),['uart']);
  assert.equal(swd.supported(g12),false);
  const {interfaces}=params.catalog(g12);
  assert.deepEqual(Object.keys(interfaces),['uart']);
  assert(interfaces.uart.mode.every(m=>m==='uart'));
  assert(interfaces.uart.ircHz.includes(24000000));
  assert.equal(flash.accessBlock(g12,'uart'),'');
  assert.equal(flash.writeBlock(g12,'uart'),'');
  assert.deepEqual(args,['burn','image.hex','-s','115200','-d',port]);
  assert.equal(flash.preflight(hex,current,g12),3);
  assert.equal(params.prepare(current,'uart',port,{ircHz:24000000},hex).config.ircHz,24000000);

  // An old project stays intact until the user explicitly chooses UART.
  const cfg=path.join(root,flash.file);
  let saved;
  replace(fs,'lstat',async file=>{
    assert.equal(file,cfg);return {isFile:()=>true,size:Buffer.byteLength(saved),nlink:1};
  });
  replace(fs,'readFile',async file=>{
    if(file!==cfg)return forbidden('read '+file)();
    return saved;
  });
  for(const key of ['mkdir','writeFile','rename','copyFile','open'])replace(fs,key,forbidden(key));
  const rejection=/G12.*(?:暂停|停用).*串口/;
  function restricted(method,next){
    for(const reason of [flash.accessBlock(g12,method,next),flash.writeBlock(g12,method,next)]){
      assert.equal(typeof reason,'string');assert(reason.trim());assert.match(reason,rejection);
    }
    assert.throws(()=>flash.assertWritable(g12,method,next),rejection);
  }
  for(const method of ['usb','swd']){
    const old={...config(g12,method),swdReserveKiB:1,swdKHz:300,
      usbPath:method==='usb'?'\\\\?\\hid#vid_34bf&pid_1001#saved':''};
    saved=JSON.stringify(old);
    const restored=await flash.read(root,g12);
    assert.deepEqual(restored,old);
    restricted(method);
    for(const missingPort of [true,false])
      assert.throws(()=>flash.validate(restored,g12,missingPort),rejection);
    assert.throws(()=>flash.preflight(hex,restored,g12),rejection);
    assert.throws(()=>flash.args(restored,'image.hex'),rejection);
    await assert.rejects(flash.local(root,restored,hex,()=>{}),rejection);
    flash.validate({...restored,method:'uart',usbPath:''},g12);
    assert.deepEqual(restored,old);
    assert.deepEqual(blocked,[]);
  }
  assert.throws(()=>params.prepare(current,'usb','',{ircHz:24000000},hex),rejection);
  for(const op of [['detect','-h','-d',''],['burn','image.hex','-h']])
    await assert.rejects(flash.invoke(op,g12),rejection);
  const link=config(g12,'swd');
  await assert.rejects(swd.inspect(g12,600),rejection);
  await assert.rejects(swd.open(link,false),rejection);
  await assert.rejects(swd.open(link,true),rejection);
  await assert.rejects(swd.connect(link,false,()=>{},()=>{}),rejection);
  await assert.rejects(swd.program(link,hex),rejection);
  assert.deepEqual(blocked,[]);
  restricted('uart','swd');
  for(const next of ['usb','swd0','swd1','swd2','swd3']){
    restricted('uart',next);
    const choice=next==='usb'?{mode:'usb'}:{mode:'swd',pins:Number(next.at(-1))};
    assert.throws(()=>params.plan(current,choice),rejection);
    assert.throws(()=>params.prepare(current,'uart',port,choice,hex),rejection);
    await assert.rejects(flash.invoke(args,g12,()=>{},root,()=>{},'keep',next),rejection);
    assert.deepEqual(blocked,[]);
  }

  assert.deepEqual(flash.methods(stc8),['uart']);assert(!swd.supported(stc8));
  for(const part of [f12,g144]){
    assert.deepEqual(flash.methods(part),['uart','usb','swd']);
    assert(swd.supported(part));
    assert.equal(flash.accessBlock(part,'usb'),'');
    flash.validate(config(part,'usb'),part);
    flash.validate(config(part,'swd'),part);
    assert.equal(params.plan(config(part),{mode:'swd',pins:1}).mode,'swd1');
  }
  assert.deepEqual(flash.writableMethods(f12),['uart','usb','swd']);
  assert.equal(params.plan(config(f12),{mode:'usb'}).mode,'usb');
  assert.deepEqual(flash.writableMethods(g144),['uart','swd']);
  assert.equal(params.catalog(g144).interfaces.usb.readOnly,true);
  assert.throws(()=>params.plan(config(g144),{mode:'usb'}),/G144|仅限读取|暂限读取/);
  await scans(flash);
  assert.deepEqual(blocked,[]);
  console.log('PASS G12 UART only, preserved legacy settings, no USB/SWD subprocess or mode change, isolated parallel scans');
}
test().finally(()=>{for(const restore of undo.reverse())restore();})
  .catch(e=>{console.error(e);process.exitCode=1;});
