'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const src=path.join(__dirname,'..'),hw=require(src+'/hardware'),f=require(src+'/flash'),chips=require(src+'/chips.json');
let count=0;
const expect={STC8A8K64D4:[16,512,0xe0],STC32F12K54:[14,512,0xb8],STC32G12K128:[12,1024,0x78],STC32G144K246:[17,2048,0x77]};
for(const [model,[cnt,gran,bound]] of Object.entries(expect)){
 const p=chips[model];
 assert.equal(p.hz.length,cnt);assert.equal(p.step,gran);
 for(const hz of p.hz)for(const mode of ['reset','io'])for(let n=gran;n<p.rom;n+=gran){
  const c={target:model,ircHz:hz,resetPin:mode,eepromKiB:n/1024};
  assert.deepEqual(hw.decode(hw.encode(c),model),c);count++;
 }
 const a={...f.defaults(model),method:'uart',port:'COM9',ircHz:24000000,eepromKiB:8,resetPin:'reset'};
 f.validate(a,model);
 const sample=hw.encode(a),row=sample.split('Option=')[1].split('\r')[0];
 assert.equal(row.slice(2,4),'BF');assert.equal(parseInt(row.slice(6,8),16),bound);
 assert.match(hw.encode({...a,resetPin:'io'}),/Option=BFAF/);
 assert.match(f.description(a),/低电平复位/);
 assert.ok(f.args(a,'check.hex').includes('8K'));
 assert.throws(()=>hw.decode(sample.replace('Option=B','Option=C'),model));
 assert.throws(()=>hw.decode(sample.replace('McuType=', 'McuType=X'),model));
 assert.throws(()=>hw.decode(sample+'Option='+row+'\r\n',model));
 assert.throws(()=>hw.decode(sample.replace('24.000','0.000'),model));
 assert.throws(()=>hw.encode({...a,resetPin:'keep'}));
 assert.throws(()=>f.validate({...a,eepromKiB:gran/2048},model));
 assert.throws(()=>f.validate({...a,eepromKiB:p.rom/1024},model));
 assert.throws(()=>f.validate({...a,ircHz:5000001},model));
 assert.throws(()=>f.validate({...a,method:'swd'},model));
 assert.throws(()=>f.validate({...a,resetPin:'off'},model));
 const snap=path.join(src,'..','原厂配置示例',model+'-8K-RST.cfg');
 if(fs.existsSync(snap))assert.equal(hw.decode(fs.readFileSync(snap,'ascii'),model).eepromKiB,8);
}
const t='STC32F12K54';
const full={...f.defaults(t),method:'uart',port:'COM9',ircHz:52000000,eepromKiB:0.5,resetPin:'reset'};
assert.throws(()=>f.validate({...full,method:'usb'},t));
const args=f.args(full,'check.hex');
assert(args.includes('0.5K')&&args.includes('52000000'));
assert.equal(count,14256);
console.log('PASS 4 models, '+count+' combinations, negative and transport cases. No devices opened.');
