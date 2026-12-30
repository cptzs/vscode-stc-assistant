'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const bus=require('../operation-bus'),io=require('../cli-host'),cli=require('../mcu-cli'),swd=require('../stm32-swd');
async function verify(){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mcu-jobs-'));
  let cancelled=false;
  const task=await bus.start(dir,'build',{onCancel:()=>{cancelled=true;}});
  try{
    for(let i=0;i<135;i++)task.emit('step '+i);
    assert.equal((await bus.list(dir))[0].job,task.job);
    const status=await bus.query(dir,task.job);
    assert.equal(status.events.length,128);assert.equal(status.dropped,8);
    assert.equal((await bus.query(dir,task.job,'status',135)).events.length,1);
    await bus.query(dir,task.job,'cancel');assert(cancelled);
    await assert.rejects(bus.query(dir,task.job,'cancel'));
  }finally{await task.finish('cancelled');}
  assert.equal((await bus.query(dir,task.job)).state,'cancelled');
  await assert.rejects(bus.query(dir,task.job,'cancel'));
  await assert.rejects(bus.query(dir,'../broken'));
  const part='STM32F103RCT6',session=await io.open(__filename,{operations:dir,dir,part});
  const call=cmd=>io.request(dir,{cmd,session:session.session});
  try{
    const published=await bus.list(dir,'debug');
    assert.equal(published[0].job,session.observationId);
    const snap=await bus.query(dir,session.observationId,'observe');
    assert.equal(snap.view.targetState,'halted');
    assert(!JSON.stringify(snap).includes(session.session));
    await assert.rejects(bus.query(dir,session.observationId,'cancel'));
    assert.deepEqual((await call('debug resources')).dataComparators,{capacity:4,used:1,available:3});
  }finally{await call('debug close');}
  assert.equal((await bus.list(dir,'debug')).length,0);
  const probe={name:'CMSIS-DAP',serial:'ABC123',vid:'0D28',pid:'0204'};
  const reset=(uid,mode)=>swd.script(swd.settings({}),probe,'reset',0,0,false,0,0,{part,uid,mode});
  assert.throws(()=>reset('BAD','run'));
  for(const mode of ['run','halt']){
    const script=reset('1234567890ABCDEF12345678',mode);
    assert(script.includes('UID_CHANGED')&&script.indexOf('UID_CHANGED')<script.indexOf('reset '+mode));
    assert(!script.includes('write_image')&&!script.includes('erase_sector'));
  }
  assert.equal(cli.parse(['build','--format','jsonl']).format,'jsonl');
  console.log('PASS background job sequence, cancellation, lost events, read-only debug snapshot, resource usage and reset identity guard');
}
if(process.send)process.once('message',config=>io.host(config,async()=>({hardware:{comparators:4},stop(){}}),async(c,id,dev,shutdown)=>({
  status:async()=>({session:id,targetState:'halted'}),
  command:async o=>{
    if(o.cmd==='break list')return {points:[{access:'change'}]};
    if(o.cmd==='watch list')return {monitors:[]};
    if(o.cmd==='debug close'){await shutdown();return {closed:true};}
    throw Error('unexpected '+o.cmd);
  }
})));
else verify().catch(e=>{console.error(e);process.exitCode=1;});
