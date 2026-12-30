'use strict';
const part='STM32F103RCT6';
const assert=require('node:assert/strict');
const fw=require('../stm32-firmware').forPart(part),swd=require('../stm32-swd');
const {BASE,SIZE,PAGE}=fw,uid='0123456789ABCDEF76543210';
for(const pair of [[BASE-1,2],[BASE,0],[BASE,0.5],[BASE+SIZE-1,2],[BASE,Infinity],['0x08000000;exit',4]])assert.throws(()=>fw.range(...pair));
assert.deepEqual(fw.range('0x0803ffff','1'),{address:BASE+SIZE-1,length:1});
const full=Buffer.alloc(SIZE);
for(let i=0;i<SIZE;i++)full[i]=i&255;
for(const [start,n] of [[0,SIZE],[65530,27],[SIZE-1,1]]){
  const data=full.subarray(start,start+n);
  const parsed=fw.parseHex(fw.intel(BASE+start,data));
  assert.equal(parsed[0].address,BASE+start);
  assert.deepEqual(Buffer.concat(parsed.map(s=>s.data)),data);
  assert.equal(fw.diff(full,parsed).bytes,0);
}
const code=fw.intel(BASE,Buffer.from([4,5,6]));
assert.throws(()=>fw.parseHex(code.replace('040506','040507')));
assert.throws(()=>fw.parseHex(code.replace(':00000001FF','')));
assert.throws(()=>fw.parseHex(code.replace(':00000001FF',code)));
const change=fw.diff(full,[{address:BASE+PAGE-1,data:Buffer.from([1,2])}]);
assert.deepEqual(change.pages,[0,PAGE]);assert.equal(change.bytes,2);
assert.equal(change.first,BASE+PAGE-1);assert.equal(change.next[PAGE-2],254);assert.equal(change.next[PAGE+1],1);
assert.equal(fw.store('.').file('1797833436986-628b8c108d019c63').endsWith('.stm32bak'),true);
assert.throws(()=>fw.store('.').file('../escape'));
const probe={serial:'TEST',vid:'ABCD',pid:'0123'};
function script(kind,job={},cfg={}){
  return swd.script(swd.settings(cfg),probe,kind,1800,12000,false,BASE+100,0,{...job,part});
}
const read=script('capture',{address:BASE+17,length:55});
assert.match(read,/READ_PROTECTED[\s\S]*dump_image capture\.bin 0x08000011 55[\s\S]*dump_image second\.bin/);
assert.doesNotMatch(read,/flash write|erase|unlock|^reset |^halt/m);
assert.throws(()=>script('restore',{uid,pages:[1]}));
assert.throws(()=>script('restore',{uid,pages:[SIZE]}));
assert.throws(()=>script('restore',{uid:'bad',pages:[0]}));
const restore=script('restore',{uid,pages:[0,PAGE*2]});
assert.match(restore,/UID_CHANGED[\s\S]*FLASH_CHANGED[\s\S]*page0\.bin[\s\S]*page4096\.bin[\s\S]*verify_image expected[\s\S]*dump_image restored/);
assert.doesNotMatch(restore,/page2048\.bin|mass_erase|unlock/);
for(const mode of ['debug','flash']){
  assert.throws(()=>script(mode,{},{autoBackup:true}));
  assert.match(script(mode,{uid},{autoBackup:true}),/verify_image previous\.bin[\s\S]*flash write_image erase/);
  assert.doesNotMatch(script(mode,{},{autoBackup:true,program:false}),/previous\.bin|flash write/);
}
console.log('PASS F103RC Flash range, HEX roundtrip, sparse page merge, backup gating, UID and read protection checks');
