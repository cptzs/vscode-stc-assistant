const assert=require('node:assert/strict'),sw=require('../swd'),f=require('../flash'),layout=require('../layout');
const c={...f.defaults('STC32F12K54'),method:'swd'};
function row(addr,data,type=0){
 const b=Buffer.from([data.length,addr>>8,addr&255,type,...data]);
 return ':'+b.toString('hex')+Buffer.from([-b.reduce((a,v)=>a+v,0)&255]).toString('hex');
}
const hex=(...r)=>[row(0,[2,0,3]),...r,':00000001FF'].join('\n');
const ext=k=>row(0,[0,k],4);
const banks=(k,off,...body)=>[ext(k),row(off,[7,8]),...body,ext(255),row(0,[2,0,3]),':00000001FF'].join('\n');
let total=0;
function check(name,job){job();total++;}
function reject(msg,fn){check(msg,()=>assert.throws(fn,undefined,msg));}
reject('芯片型号不符',()=>sw.image(hex(),{...c,target:'STC8A8K64D4'}));

reject('SWD 试图设置上电 IRC',()=>sw.image(hex(),{...c,ircHz:24000000}));
reject('SWD 试图改变 EEPROM 分区',()=>sw.image(hex(),{...c,eepromKiB:2}));
reject('非法 SWD 保护长度',()=>sw.image(hex(),{...c,swdReserveKiB:54}));
reject('不能携带未知复位选项',()=>sw.image(hex(),{...c,resetPin:true}));
reject('空程序',()=>sw.image(':00000001FF',c));
reject('错误校验和',()=>sw.image(hex().replace('020003','020004'),c));
reject('重叠记录',()=>sw.image(hex(row(1,[0])),c));
reject('缺失复位向量',()=>sw.image(row(24,[1,2,3])+'\n:00000001FF',c));
reject('缺失 EOF',()=>sw.image(row(0,[2,0,3]),c));
reject('高位扩展地址超界',()=>sw.image(hex(row(0,[0,1],4),row(1,[0])),c));
reject('Flash 超界',()=>sw.image(hex(row(0xd800,[1])),c));
reject('跨 EEPROM 边界',()=>sw.image(hex(row(0xb7ff,[1,2])),{...c,swdReserveKiB:8}));
reject('工程 EEPROM 预留不足一扇区仍保护整个扇区',()=>sw.image(hex(row(0xd620,[1])),c,1));
reject('板端程序区小于 HEX',()=>sw.checkRange({limit:512},sw.image(hex(row(512,[1])),c)));
check('54 KiB 最后一个字节合法',()=>assert.equal(sw.image(hex(row(0xd7ff,[1])),c).top,55296));
check('稀疏数据保留空洞、分离扇区',()=>{
 const im=sw.image(hex(row(0x3ff,[7,8]),row(0xb7ff,[9])),{...c,swdReserveKiB:8});
 assert.deepEqual(im.pages.map(x=>x[0]),[0xff0000,0xff0200,0xff0400,0xffb600]);
 const old=Buffer.alloc(512,11),d=sw.merge(im.pages[1][1],old);
 assert.deepEqual(d.subarray(0,511),old.subarray(0,511));assert.equal(d[511],7);assert.equal(old[511],11);
});
check('G144 保持 SWD，G12 与 STC8 仅串口',()=>{
 assert.deepEqual(f.methods('STC8A8K64D4'),['uart']);
 f.validate({...f.defaults('STC32G144K246'),method:'swd'},'STC32G144K246');
 assert.throws(()=>f.validate({...f.defaults('STC32G12K128'),method:'swd'},'STC32G12K128'),/暂停/);
});
for(const [t,id,bank,off,hi] of [['STC32G12K128','F7E3',254,8192,7],['STC32G144K246','F8D1',252,18432,3]]){
 const g={...f.defaults(t),method:'swd'},pr=layout.profile(t),begin=pr.start+8192;
 const info={khz:600,id,uid:id.toLowerCase()+'0102030405',limit:pr.rom-8192,partition:hi,edata:pr.edata,timing:24,begin,end:0xfffe00};
 for(let partition=0;partition<=255;partition++){
    const limit=pr.rom-(partition+1)*pr.step,begin=0x1000000-limit;
    const snapshot={...info,partition,limit,begin};
    if(limit>=65536){
      check('G 系列分区 '+partition,()=>assert.deepEqual(layout.device(t,snapshot,600),{begin,end:0xfffe00}));
      reject('伪造分区上限',()=>layout.device(t,{...snapshot,limit:limit+pr.step},600));
    }else reject('越过复位向量',()=>layout.device(t,snapshot,600));
 }
 const valid=banks(bank,off),im=sw.image(valid,g);
 check('低地址及跨段',()=>{
    assert.equal(sw.checkRange(info,im).begin,begin);
    assert.deepEqual(im.pages.map(r=>r[0]),[0xff0000,begin]);
    assert.equal(sw.image(hex(),g).pages[0][0],0xff0000);
 });
 reject('实板分区边界外',()=>sw.checkRange(info,sw.image(banks(bank,off-2),g)));
 reject('工程预留向上对齐',()=>sw.image(valid,g,8193));
 reject('额外保护',()=>sw.image(valid,{...g,swdReserveKiB:16}));
 reject('分区保护步长',()=>sw.image(valid,{...g,swdReserveKiB:0.5}));
 reject('实际容量之外',()=>sw.image(banks(bank-1,0x4000),g));
 reject('尾部扇区',()=>sw.image(hex(row(0xfe00,[1])),g));
 reject('HEX 地址回绕',()=>sw.image(banks(bank,65535),g));
 reject('跨段别名',()=>sw.image(hex(ext(255),row(15,[1])),g));
 reject('重复地址',()=>sw.image(banks(bank,off,row(off,[99])),g));
 reject('冒充型号',()=>sw.checkRange({...info,id:'F874'},im));
 reject('ID 不一致',()=>sw.checkRange({...info,uid:'f8740102030405'},im));
 reject('入口被占用',()=>sw.image(hex(),g,pr.rom-512));
 reject('上限不匹配',()=>sw.checkRange({...info,end:0x1000000},im));
 reject('下限不匹配',()=>sw.checkRange({...info,begin:pr.start},im));
 reject('不可靠分区编码',()=>sw.checkRange({...info,partition:255},im));
 reject('未匹配速度',()=>sw.checkRange({...info,khz:1000},im));
 check('最后可用字节',()=>assert.equal(sw.image(hex(row(0xfdff,[42])),g).pages[1][0],0xfffc00));
}
console.log('PASS '+total+' SWD map and range tests');

