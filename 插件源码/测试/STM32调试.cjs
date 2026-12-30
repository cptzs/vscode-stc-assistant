'use strict';
const part='STM32F103RCT6';
// No subprocess, USB, debugger session or hardware writes.
const assert=require('node:assert/strict'),swd=require('../stm32-swd');
const probe={name:'CMSIS-DAP',serial:'ABC123',vid:'0D28',pid:'0204'};
assert.equal(swd.choose([probe],'abc123'),probe);
assert.throws(()=>swd.choose([probe,{...probe,serial:'XYZ'}],''));
assert.throws(()=>swd.choose([],probe.serial));
for(const raw of [{khz:1234},{serial:'x; shutdown'},{reset:'invalid'},{erase:'unlock'},{program:1}]){
  assert.throws(()=>swd.settings(raw));
}
const image=Buffer.alloc(1024);image.writeUInt32LE(0x2000c000);image.writeUInt32LE(0x08000021,4);
swd.validate(image,part);
for(const [sp,pc] of [[0,0x08000021],[0x2000c004,0x08000021],[0x2000c000,0x08000020],[0x2000c000,0x08000801]]){
  const x=Buffer.from(image);x.writeUInt32LE(sp);x.writeUInt32LE(pc,4);assert.throws(()=>swd.validate(x,part));
}
const run=(raw,kind='flash',confirm=false,address=0x08000020)=>swd.script(swd.settings(raw),probe,kind,1024,32000,confirm,address,0,{part});
for(const kind of ['reset','probe']){
  const s=run({},kind);
  assert.doesNotMatch(s,/write_image|mass_erase|verify_image|unlock/);
  if(kind==='probe')assert.doesNotMatch(s,/^reset /m);
}
const normal=run({khz:5000});
assert.match(normal,/adapter speed 5000/);
assert.match(normal,/TARGET_MISMATCH[\s\S]*flash write_image erase[\s\S]*verify_image[\s\S]*dump_image readback[\s\S]*reset run/);
assert.doesNotMatch(normal,/mass_erase|unlock/);
assert.throws(()=>run({erase:'full'}));assert.throws(()=>run({erase:'full'},'flash',true));
assert.match(run({erase:'full',serial:probe.serial},'flash',true),/mass_erase 0/);
assert.match(run({erase:'none'}),/NOT_BLANK[\s\S]*write_image firmware/);
assert.doesNotMatch(run({program:false}),/write_image|mass_erase/);
assert.doesNotMatch(run({run:false,verify:false}),/reset run|verify_image/);
assert.throws(()=>run({program:false,verify:false}));
const debug=run({verify:false},'debug');
assert.equal(debug.match(/flash write_image/g).length,1);
assert.match(debug,/verify_image[\s\S]*bp 0x8000020 2 hw[\s\S]*rbp 0x8000020[\s\S]*NO_MAIN_STOP/);
assert.match(debug,/bindto 127.0.0.1\ntcl port disabled\ntelnet port disabled\ngdb port 32000/);
assert.throws(()=>run({},'debug',false,0x20000000));
console.log('PASS CMSIS-DAP binding, F103RC vector checks, erase guards, verify, reset, one download and main breakpoint');
