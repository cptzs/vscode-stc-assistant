'use strict';
// No hardware: reject stale or unsafe requests before the driver, and check MI records.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises');
const cli=require('../mcu-cli'),arm=require('../stm32-cli'),swd=require('../stm32-swd');
const {expression}=require('../stm32-session'),{decode}=require('../stm32-mi');
const fw=require('../stm32-firmware').forPart('STM32F103RCT6');
const probe={serial:'ABC123',vid:'0D28',pid:'0204'};
const job={part:'STM32F103RCT6',uid:'0123456789ABCDEF01234567',mode:'halt'};
for(const feature of arm.features){
  const name=feature.replace('.',' ');
  assert(Object.hasOwn(require('../mcu-cli-commands.json'),name),name);
}
assert.equal(cli.parse(['debug','open','--mode','halt','--approval','DEBUG','--target','a','--artifact','b','--live','on']).live,'on');
for(const args of [['flash','apply','--plan','a'],['debug','continue','--session','a'],['break','add','--location','x:7'],['build','--approval','WRITE']])
  assert.throws(()=>cli.parse(args),e=>e.exit===2);
for(const name of ['ticks','g_control.action.phase','array[2].value'])assert.equal(expression(name),name);
for(const name of ['i++','foo()','a=0','foo\nquit','*p','x;resume','x[0xFFFFFFFF]'])assert.throws(()=>expression(name));
const cfg=swd.settings({program:false,run:false,verify:true});
const script=swd.script(cfg,probe,'attach',512,32000,false,null,0,job);
assert.match(script,/UID_CHANGED[\s\S]*\nhalt\nwait_halt 3000\ndump_image readback.bin/);
assert.doesNotMatch(script,/reset halt|reset run|mass_erase|flash write_image|resume|shutdown/);
assert.throws(()=>swd.script({...cfg,program:true},probe,'attach',512,32000,false,null,0,job));
assert.throws(()=>swd.script(cfg,probe,'attach',512,32000,false,null,0,{...job,uid:''}));
assert.equal(arm.pages(fw,43548,258048,'0x0803F000..0x0803FFFF').pages,22);
assert.throws(()=>arm.pages(fw,2049,262144,'0x08000FFF..0x08001FFF'));
assert.throws(()=>arm.pages(fw,258049,258048));
const msg=decode('*stopped,reason="watchpoint-trigger",wpt={number="2",exp="ticks"},value={old="21",new="28"},frame={args=[{name="p",value="1"}],line="17"}');
assert.equal(msg.data.frame.args[0].name,'p');
assert.equal(msg.data.value.new,'28');
assert.equal(decode('7^done,stack=[frame={func="main"},frame={func="caller"}]').data.stack[1].func,'caller');
assert.equal(decode('8^done,value="a\\042b"').data.value,'a"b');
assert.equal(decode('=thread-created,id="1"'),undefined);
assert.throws(()=>decode('9^done,value={'));
(async()=>{
  const storage=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'cli-swd-'));
  const ctx={dir:storage,ext:{storage,tools:{}},info:{part:job.part,platform:'stm32',profile:'Debug'},
    fail:(exit,code,message)=>{throw Object.assign(Error(message),{code,exit});}};
  const fail=async(opts,code)=>assert.rejects(arm.hardware({...ctx,opts}),e=>e.code===code);
  await fail({cmd:'flash apply',plan:'0'.repeat(32),approval:'no'},'APPROVAL');
  await fail({cmd:'flash apply',plan:'1'.repeat(32),approval:'WRITE'},'PLAN');
  await fail({cmd:'flash plan',target:'ABC123',after:'run'},'TARGET');
  await fail({cmd:'flash plan',target:'ABC123@'+job.uid,artifact:'old',after:'run'},'STALE');
  console.log('PASS CLI debug syntax, attach-only script, MI parsing, UID, approval and protected pages');
})().catch(e=>{console.error(e);process.exitCode=1;});
