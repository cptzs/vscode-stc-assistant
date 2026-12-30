'use strict';
// No physical transport. Exercise the real Windows worker, protocol and controller.
const assert=require('node:assert/strict'),path=require('node:path');
const io=require('../cli-host'),dbg=require('../cli-embedded'),pub=require('../cli-publish');
const stc=require('../stc-cli'),stm=require('../stm-cli');
const part='STC32G12K128',dir=__dirname;
const bin=Buffer.from([2,0,3,128,254]);
function fake(){
  const points=new Map([[0xff0000,5],[0xff0003,6],[0xff0004,8]]);
  const map={
    frame:pc=>({file:'src/main.c',line:points.get(pc),pc}),
    symbols:()=>({variables:[{expr:'src/main.c:ticks'}]}),
    resolve:loc=>[...points].find(([,line])=>loc==='src/main.c:'+line)?.[0],
    returnPc:pc=>pc===0xff0000?0xff0003:undefined
  };
  let pc=0xff0000,value=0,running=false,point;
  const state=async()=>({pc,running});
  return {...map,async read(expr){assert.equal(expr,'ticks');return {value:String(value)};},
    async fresh(){},async arm(address){point=address;},async clear(){point=undefined;},
    async go(){running=true;return state();},async pause(){running=false;return state();},
    async step(){if(pc===0xff0004)value++;pc=pc===0xff0000?0xff0004:pc===0xff0004?0xff0003:0xff0000;return state();},
    async state(){if(point&&running){pc=point;running=false;}return state();},async stop(){}};
}
async function plans(){
  const fs=require('node:fs/promises'),storage=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'mcu-plan-'));
  const ctx={dir,ext:{storage},opts:{cmd:'flash plan'},info:{part}};
  const file=path.join(storage,'input.bin'),artifactId='sha256:'+io.hash(Buffer.concat([Buffer.from(part+'bin'),bin]));
  await fs.writeFile(file,bin);
  await pub.invalidate(ctx);
  await pub.record(ctx,ctx.info,{files:{bin:file},artifactId},'v1');
  const latest=()=>pub.current(ctx,artifactId,async()=>'v1');
  const state=await latest(),req={target:'mock',artifact:artifactId,after:'run'};
  const plan=await pub.prepare(ctx,req,state,req);
  ctx.opts={cmd:'flash apply',plan:plan.planId,approval:'NO'};
  await assert.rejects(pub.loadPlan(ctx),e=>e.code==='APPROVAL');
  ctx.opts.approval='WRITE';
  const apply=await pub.loadPlan(ctx);
  await assert.rejects(pub.prepare(ctx,apply,state,{...req,after:'halt'}),e=>e.code==='PLAN');
  await assert.rejects(pub.prepare(ctx,apply,{...state,generation:'other'},req),e=>e.code==='PLAN');
  await pub.prepare(ctx,apply,state,req);
  await assert.rejects(pub.loadPlan(ctx),e=>e.code==='PLAN');
  await assert.rejects(pub.current(ctx,artifactId,async()=>'v2'),e=>e.code==='STALE');
  await fs.writeFile(file,Buffer.alloc(5));
  await assert.rejects(latest(),e=>e.code==='STALE');
}
async function run(){
  await plans();
  assert(!stc.features({part:'STC8A8K64D4'}).includes('debug.open'));
  assert(!stc.features({part:'STC32G12K128'}).includes('watch.until'));
  for(const part of ['STC32F12K54','STC32G144K246'])assert(stc.features({part}).includes('watch.until'));
  assert.throws(()=>stm.identify('UNSUPPORTED'));
  assert(!stm.features({platform:'stm32'}).includes('watch.until'));
  assert.throws(()=>pub.authorize({cmd:'debug open',mode:'reset-halt'}));
  assert.throws(()=>pub.authorize({cmd:'flash verify'}));
  assert.throws(()=>pub.authorize({cmd:'target inspect'}));
  const api=stc.adapter({info:{edata:4096},ram:async()=>Buffer.from([0,7])},
    {symbols:[{kind:'edata',address:10,bytes:2,name:'a',type:'u16'}],dir,files:new Map(),byPc:new Map(),ops:new Map()});
  assert.match((await api.read('a')).value,/^7 /);
  assert.equal(api.resolve('foo.c:1'),undefined);
  for(const info of [{platform:'stc',part},{platform:'stc',part:'STC32F12K54'}]){
    const cfg={dir,artifact:'test',info};
    const {session,stopId}=await io.open(__filename,cfg);
    const input={version:1,steps:[{points:[{id:'hit',location:'src/main.c:8'}],timeoutMs:1000,assert:[{expr:'ticks',op:'==',value:0}]}]};
    const preview=require('../debug-workflow').plan(input,{dir,...info});
    try{
      const r=await io.request(dir,{cmd:'workflow run',session,stop:stopId,input,approval:'RUN',plan:preview.planId,artifact:'test'});
      assert(r.passed&&r.steps[0].hit==='hit'&&r.steps[0].points[0].removed);
      assert.equal(r.part,info.part);
    }finally{
      const s=await io.request(dir,{cmd:'debug pause',session});
      await io.request(dir,{cmd:'debug close',session,stop:s.stopId,leave:'halt'});
    }
  }
  const init=await io.open(__filename,{dir,artifact:'test'});
  const call=(cmd,extra={})=>io.request(dir,{session:init.session,cmd,...extra});
  const stop=init.stopId;
  try{
    await assert.rejects(io.request(path.dirname(dir),{session:init.session,cmd:'debug status'}),e=>e.code==='SESSION');
    assert.equal((await call('debug symbols')).variables[0].expr,'src/main.c:ticks');
    await call('watch monitor',{stop,expr:'ticks'});
    const p=await call('break add',{stop,location:'src/main.c:8'});
    assert.equal(p.address,0xff0004);
    await assert.rejects(call('break add',{stop,location:'src/main.c:6'}),e=>e.code==='NO_SLOT');
    await call('debug continue',{stop});
    const hit=await call('debug wait',{'timeout-ms':'1000'});
    assert.equal(hit.reason,'breakpoint-hit');assert.equal(hit.frame.line,8);
    await assert.rejects(call('debug step',{stop,kind:'into'}),e=>e.code==='STALE_STOP');
    await call('break remove',{stop:hit.stopId,point:p.pointId});
    const event=await call('watch until',{expr:'ticks',stop:hit.stopId,steps:'8'});
    assert.equal(event.reason,'value-changed');assert.equal(event.values[0].value,'1');
    const step=await call('debug step',{stop:event.stopId,kind:'into'});
    const over=await call('debug step',{stop:step.stopId,kind:'over'});
    assert.equal(over.frame.line,6);assert.equal(over.steps,2);
    assert.equal((await call('debug eval',{stop:over.stopId,expr:'ticks'})).value,'2');
    await call('debug continue',{stop:over.stopId});
    const wait=call('debug wait',{'timeout-ms':'1500'});
    const pause=await call('debug pause');
    assert.equal((await wait).stopId,pause.stopId);
    await assert.rejects(call('call add',{stop:pause.stopId,function:'tick'}),{code:'UNSUPPORTED'});
  }finally{
    const now=await call('debug pause');
    assert.equal((await call('debug close',{stop:now.stopId,leave:'halt'})).closed,true);
  }
  console.log('PASS STC and STM32 features, mapping, Link1D guards, IPC, breakpoint, step, watch, pause and close');
}
if(process.send)process.once('message',cfg=>io.host(cfg,fake,dbg.controller));
else run().catch(e=>{console.error(e);process.exitCode=1;});
