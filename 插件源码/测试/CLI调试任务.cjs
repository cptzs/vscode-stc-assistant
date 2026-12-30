'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {plan}=require('../debug-workflow'),{jobs}=require('../workflow-session');
const io=require('../cli-host'),cli=require('../mcu-cli');
const ctx={dir:__dirname,part:'STM32F103RCT6',platform:'stm32',artifact:'test'};
const shot={name:'停机读数',capture:['ticks'],assert:[{expr:'ticks',op:'>=',value:'0x10'}]};
const run={points:[{id:'tick',function:'tick',condition:'ticks >= 16'},{id:'trap',location:'main.c:7'}],expect:'tick',timeoutMs:1000,...shot};
const input={version:1,steps:[shot,run]};
const request=(data=input,stop='s1')=>({cmd:'workflow run',stop,input:data,artifact:ctx.artifact,plan:plan(data,ctx).planId,approval:'RUN'});
const tick=ms=>new Promise(r=>setTimeout(r,ms));
function controller(config){
  let n=0,running=false,stop=1,values=0,pauses=0;
  const points=new Set(['prior']);
  const status=async()=>running?{targetState:'running'}:{targetState:'halted',stopId:'s'+stop,reason:'breakpoint-hit',pointId:config.hit||'1'};
  return {status,points,get values(){return values;},get pauses(){return pauses;},async command(o){
    if(o.cmd==='debug status')return status();
    if(o.cmd==='debug pause'){
      pauses++;
      if(config.noPause)throw Error('lost');
      running=false;stop++;return status();
    }
    if(o.cmd==='debug wait'){
      if(config.slow){
        await tick(+o['timeout-ms']);io.reject('TIMEOUT','waiting',9);
      }
      running=false;stop++;return status();
    }
    assert.equal(o.stop,'s'+stop);
    if(o.cmd.endsWith(' add')){
      if(n===1&&config.full)io.reject('NO_SLOT','full');
      const pointId=String(++n);points.add(pointId);return {pointId};
    }
    if(o.cmd==='break remove'){assert(points.delete(o.point));return {};}
    if(o.cmd==='debug eval'){values++;return {stopId:o.stop,value:config.value||'16 (0x0010)'};}
    if(o.cmd==='debug continue'){running=true;return status();}
    if(o.cmd==='debug close')return {};
    assert.fail(o.cmd);
  }};
}
async function tests(){
  const data=steps=>({version:1,steps});
  assert.equal(plan(input,ctx).resumes,1);
  assert.equal(plan(plan(input,ctx).limits.example,ctx).resumes,1);
  for(const bad of [{shell:'any'},{...run,expect:'absent'},{...run,timeoutMs:0},
    {...run,points:[run.points[0],run.points[0]]},{...shot,capture:['f()']},{...shot,assert:[{expr:'x',op:'=',value:1}]},
    {...run,points:[{id:'tick',function:'tick',condition:'x = 0'}]}, {...run,points:[{id:'tick',location:'a/../b.c:5'}]},
    {...shot,approval:'RUN'},{...shot,capture:['x;continue']}])assert.throws(()=>plan(data([bad]),ctx),{exit:2});
  assert.throws(()=>plan(data([{...run,timeoutMs:30000},run]),ctx));
  assert.throws(()=>plan(input,{...ctx,platform:'stc',part:'STC8A8K64D4'}),{exit:3});
  for(const [platform,part] of [['stc','STC32G144K246'],['stc','STC32F12K54']]){
    const cfg={...ctx,platform,part};
    assert.equal(plan(data([{points:[{id:'p',location:'main.c:2'}],timeoutMs:10}]),cfg).resumes,1);
    assert.throws(()=>plan(input,cfg));
    assert.throws(()=>plan(data([{points:[{id:'p',location:'main.c:2',hits:2}],timeoutMs:10}]),cfg),{exit:3});
  }
  assert.throws(()=>cli.parse(['workflow','run','--approval','YES']),{exit:7});
  const sig=new AbortController().signal,ctrl=controller({}),api=jobs(ctx,ctrl);
  for(const [key,code] of [['approval','APPROVAL'],['artifact','STALE'],['stop','STALE_STOP'],['plan','STALE']])
    await assert.rejects(api.dispatch({...request(),[key]:'bad'},sig),{code});
  assert.equal(ctrl.values,0);
  const good=await api.dispatch(request(),sig);
  assert(good.passed);assert.equal(good.steps.length,2);assert.equal(ctrl.values,2);
  assert.deepEqual([...ctrl.points],['prior']);
  for(const [cfg,expected] of [[{hit:'2'},'UNEXPECTED_STOP'],[{value:'16.1'},'ASSERTION'],[{full:true},'NO_SLOT'],[{slow:true},'TIMEOUT']]){
    const c=controller(cfg),runner=jobs(ctx,c);
    const result=await runner.dispatch(request(data([{...run,timeoutMs:10},shot])),sig);
    assert.equal(result.failure.code,expected);assert.equal(result.steps.length,1);
    assert.equal(result.targetState,'halted');assert.deepEqual([...c.points],['prior']);
    if(cfg.slow)assert.equal(c.pauses,1);
  }
  const disconnected=controller({slow:true,noPause:true}),driver=jobs(ctx,disconnected);
  const token=new AbortController();
  const pending=driver.dispatch(request(),token.signal);
  await tick(15);token.abort();
  const report=await pending;
  assert.equal(report.state,'cancelled');assert.equal(report.targetState,'unknown');
  assert.equal(report.cleanup.length,1);assert(!report.steps[1].points[0].removed);
  const init=await io.open(__filename,{...ctx,slow:true});
  const call=o=>io.request(ctx.dir,{session:init.session,...o});
  try{
    const running=call(request());
    let state;
    for(let i=0;i<30;i++){state=await call({cmd:'workflow status'});if(state.targetState==='running')break;await tick(10);}
    assert.equal(state.state,'running');
    await assert.rejects(call({cmd:'debug continue',stop:'s1'}),{code:'BUSY'});
    await assert.rejects(call({cmd:'workflow cancel',job:'wrong'}),{code:'JOB'});
    assert((await call({cmd:'workflow cancel',job:state.job})).cancelling);
    const done=await running;
    assert.equal(done.state,'cancelled');assert.equal(done.targetState,'halted');
    assert(done.steps[1].points.every(p=>p.removed));
    assert.deepEqual(await call({cmd:'workflow status'}),done);
    await assert.rejects(call(request()),{code:'STALE_STOP'});
    await assert.rejects(io.request(path.dirname(ctx.dir),{session:init.session,cmd:'workflow status'}),{code:'SESSION'});
  }finally{await call({cmd:'debug close'});}
  console.log('PASS debug workflow: approval, invalid input, hit identity, assertion, timeout, IPC cancellation, rollback and lost target');
}
if(process.send)process.once('message',config=>io.host(config,async()=>({stop(){}}),async(c,id,dev,shutdown)=>{
  const ctrl=controller(c);
  return {...ctrl,status:async()=>({session:id,...await ctrl.status()}),command:o=>o.cmd==='debug close'?shutdown().then(()=>({closed:true})):ctrl.command(o)};
}));
else tests().catch(e=>{console.error(e);process.exitCode=1;});
