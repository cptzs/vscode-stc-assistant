'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {launch}=require('../debug-launch'),{request}=require('../session-service'),{createTask}=require('../task');
const fixture=path.resolve(__dirname,'../../tools/test-debug-fixture.cjs');
const stm=require('../stm-debug-device'),stc=require('../stc-debug-device'),arm=require('../arm-inputs');
const swd=require('../stm32-swd');
const link=require('../swd'),flash=require('../flash'),maps=require('../source-map');
const simple=()=>createTask(()=>{});
async function child(dir){
  const cfg={dir,operations:dir,part:'STC32G12K128',platform:'stc',ask:true};
  // Invalid platform must fail before probe enumeration or opening a device.
  for(const brand of ['stm','stc']){
    const file=path.join(__dirname,'..',brand+'-debug-worker.js');
    await assert.rejects(launch(file,{...cfg,part:'STC32F12K54',platform:'invalid'},{step:simple()}),/无效|需要 STC32/);
    if(brand==='stc')await assert.rejects(launch(file,cfg,{step:simple()}),/G12K128.*暂停/);
  }
  const events=()=>fs.readFile(path.join(dir,'events.txt'),'utf8');
  let approvals=0;
  await assert.rejects(launch(fixture,cfg,{step:simple(),check:async()=>{throw Error('dirty');},approve:()=>{approvals++;}}),/dirty/);
  assert.equal(approvals,0);
  await assert.rejects(launch(fixture,cfg,{step:simple(),approve:()=>false}),/rejected/);
  assert(!/write-complete/.test(await events()));
  const cancel=simple();
  await assert.rejects(launch(fixture,cfg,{step:cancel,approve:()=>{cancel.stop();return true;}}),{code:'MCU_STOP'});
  assert(!/write-complete/.test(await events()));
  const critical=simple(),protect=critical.protect;
  critical.protect=()=>{protect();critical.stop();};
  await assert.rejects(launch(fixture,cfg,{step:critical,approve:()=>true}),{code:'MCU_STOP'});
  assert(critical.didWrite());assert((await events()).includes('write-complete'));
  const r=await launch(fixture,cfg,{step:simple(),approve:()=>true});
  assert(r.hostPid!==process.pid&&r.part===cfg.part&&r.owner==='gui');
  const call=(cmd,opts={})=>request(dir,{session:r.session,stop:r.stopId,cmd,...opts});
  try{
    const s=await call('debug status');
    assert.equal(s.hostPid,r.hostPid);
    assert.equal(s.idleTimeoutSeconds,600);
    const ticket=(await call('debug offer',{to:'cli',approval:'HANDOFF'})).ticket;
    const next=await request(dir,{cmd:'debug accept',ticket,to:'cli',approval:'HANDOFF'});
    assert.equal(next.hostPid,r.hostPid);
    await assert.rejects(call('debug close',{leave:'halt'}),{code:'TRANSFERRED'});
    await request(dir,{cmd:'debug close',session:next.session,stop:next.stopId,leave:'halt'});
    assert((await events()).includes('close '+r.hostPid));
  }finally{await call('debug close',{leave:'halt'}).catch(()=>{});}
}
async function drivers(dir){
  const io={step:simple(),log(){},check:async()=>true,approve:async()=>false};
  const bin=path.join(dir,'test.bin');
  await fs.writeFile(bin,'mock');
  const artifact={files:[bin],expected:await arm.inputs([bin])};
  let writes=0;
  swd.operate=async(kind,c,{image,archive,fullConfirmed})=>{
    assert.equal(kind,'debug');assert.equal(image.toString(),'mock');
    assert.equal(archive.part,'STM32F103RCT6');assert(!fullConfirmed);writes++;
    return {probe:{serial:'fake'},hardware:{},stop(){}};
  };
  const a={platform:'stm32',part:'STM32F103RCT6',artifact,bin,elf:'mock.elf',archiveDir:dir};
  const device=await stm.open(a,io);
  assert.equal(device.summary.probe.serial,'fake');
  await fs.writeFile(bin,'changed');
  await assert.rejects(device.fresh(),{code:'STALE'});
  await assert.rejects(stm.open(a,io),{code:'STALE'});
  assert.equal(writes,1);
  await assert.rejects(stm.open({...a,platform:'unknown'},io),/无效/);
  const target='STC32F12K54',settings={...flash.defaults(target),method:'swd'};
  const options={dir,part:target,settings,platform:'stc',firmware:'mock',original:JSON.stringify(settings)};
  let flashCount=0,closed=0;
  link.image=()=>({bytes:4});
  maps.bind=async()=>({symbols:[],meta:{lines:[]}});
  maps.verify=async()=>{};flash.read=async()=>settings;
  link.connect=async()=>({info:{id:'F874',uid:'one',limit:10},end:async()=>{closed++;},ask:async()=>({running:false,pc:link.base})});
  link.compare=async()=>{if(!flashCount)throw Object.assign(Error('diff'),{code:'STC_FIRMWARE_MISMATCH'});};
  link.program=async(c,firmware,step,log,reserve,id)=>{assert.equal(id.uid,'one');flashCount++;};
  await assert.rejects(stc.open(options,io),{code:'MCU_STOP'});
  assert.equal(flashCount,0);
  const result=await stc.open(options,{...io,approve:async()=>true});
  assert.equal(result.summary.id,'F874');assert.equal(flashCount,1);
  await result.device.stop();assert.equal(closed,3);
}
async function run(){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mcu-host-'));
  await child(dir);await drivers(dir);
  console.log('PASS detached debug host: launch, cancellation, protected write, stale input, ownership, PID, two driver bindings');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
