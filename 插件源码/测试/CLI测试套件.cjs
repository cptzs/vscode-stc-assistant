'use strict';
const assert=require('node:assert/strict');
const suite=require('../test-suite'),html=require('../test-report'),io=require('../cli-host');
const {tests}=require('../test-session');
const ctx={dir:__dirname,part:'STM32F103RCT6',platform:'stm32',artifact:'image'};
const port={port:'LOOP',baud:230400},s={send:'PING',timeoutMs:200,until:'PING',expect:{equals:'PING',bytes:4}};
const a={name:'串口',serial:s},b={name:'心跳',runMs:50,changed:['ticks'],assert:[{expr:'ticks',op:'>=',value:1}]};
const batch=(...cases)=>({version:1,cases});
const sample=(...cases)=>({...batch(...cases),serial:port});
const fake=(early=false)=>{
  let stop=1,running=false;
  return {status:async()=>({targetState:'halted',stopId:'s'+stop}),async command(o){
    switch(o.cmd){
      case 'debug eval':return {stopId:o.stop,value:String(stop-1)};
      case 'debug continue':running=true;return {targetState:'running'};
      case 'debug pause':assert(running);running=false;return {targetState:'halted',stopId:'s'+(++stop),reason:'pause'};
      case 'debug wait':
        if(early)return {targetState:'halted',stopId:'s'+(++stop),reason:'breakpoint-hit',pointId:'foreign'};
        await new Promise(r=>setTimeout(r,+o['timeout-ms']));io.reject('TIMEOUT','wait',9);
      default:assert.fail(o.cmd);
    }
  }};
};
async function run(){
  const plan=input=>suite.plan(input,ctx);
  const good=plan(sample({...a,repeat:2}));
  assert.equal(good.transmissions,2);assert.equal(good.approval,'TX');
  assert.equal(plan(sample({...a,serial:{timeoutMs:200,expect:{contains:'A'}}})).approval,'READ');
  for(const bad of [{...sample(a),serial:{...port,framing:'99'}},batch({...b,changed:['ticks','ticks']}),batch(),batch({...b,runMs:5}),batch({...b,repeat:33}),batch({...b,runMs:9000,repeat:4}),
    sample({...a,serial:{...s,expect:{}}}),sample({...a,serial:{...s,expect:{regex:'.*'}}}),
    sample({...a,serial:{...s,encoding:'hex',send:'0'}}),sample({...a,serial:{...s,expect:{bytes:0}}}),
    sample({...a,serial:{...s,send:''}}),sample(a,b),batch({...b,changed:['x=1']}),batch({...b,shell:'bad'})])assert.throws(()=>plan(bad));
  const expect=(p,rx)=>suite.serialResult(plan(sample({name:'t',serial:p})).cases[0].serial,{base64:Buffer.from(rx).toString('base64')}).assertions;
  assert.deepEqual(expect({timeoutMs:5,encoding:'hex',expect:{equals:'00 ab c0',contains:'AB',prefix:'00',suffix:'C0',bytes:3}},[0,171,192]).map(x=>x.passed),Array(5).fill(true));
  assert(!expect({timeoutMs:5,encoding:'hex',expect:{contains:'AB'}},[10,176])[0].passed);
  assert.throws(()=>expect({timeoutMs:5,expect:{bytes:1}},[255]));
  const token=new AbortController(),signal=token.signal;
  const request=input=>({cmd:'test run',input,artifact:'image',stop:'s1',approval:plan(input).approval,plan:plan(input).planId});
  const jobs=tests(ctx,fake(),false);
  await assert.rejects(jobs.dispatch({...request(batch(b)),approval:'READ'},signal),{code:'APPROVAL'});
  await assert.rejects(jobs.dispatch({...request(batch(b)),plan:'gone'},signal),{code:'STALE'});
  await assert.rejects(jobs.dispatch({...request(batch(b)),stop:'s2'},signal),{code:'STALE_STOP'});
  const r=await jobs.dispatch(request(batch({...b,repeat:2})),signal);
  assert(r.passed&&r.cases[1].changes[0].actual==='2'&&r.targetState==='halted',JSON.stringify(r));
  const early=await tests(ctx,fake(true),false).dispatch(request(batch(b,b)),signal);
  assert.equal(early.failure.code,'UNEXPECTED_STOP');assert.equal(early.totals.skipped,1);
  for(const [platform,part] of [['stc','STC32F12K54'],['stc','STC32G12K128']]){
    const cfg={...ctx,info:{platform,part}},input=batch(b);
    const session=tests(cfg,fake(),false);
    const result=await session.dispatch({...request(input),plan:suite.plan(input,{...cfg.info,dir:cfg.dir}).planId},signal);
    assert(result.passed&&result.part===part);
  }
  const lost=fake(),command=lost.command;
  lost.command=o=>o.cmd==='debug pause'?io.reject('DISCONNECTED','lost',8):command(o);
  const unknown=await tests(ctx,lost,false).dispatch(request(batch(b,b)),signal);
  assert.equal(unknown.targetState,'unknown');assert.equal(unknown.stopId,undefined);assert.equal(unknown.totals.skipped,1);
  const slow=tests(ctx,fake(),false);
  const pending=slow.dispatch(request(batch({...b,runMs:3000})),signal);
  await new Promise(r=>setTimeout(r,20));
  const current=await slow.dispatch({cmd:'test status'});
  await slow.dispatch({cmd:'test cancel',job:current.job});
  const end=await pending;assert.equal(end.state,'cancelled');assert.equal(end.targetState,'halted');
  const serial=async(p)=>({base64:Buffer.from('PING').toString('base64'),sentBytes:4,reason:'matched',matched:true,dropped:0});
  const mixed=plan({...sample({...b,runMs:80,serial:{...s,timeoutMs:60,expect:{equals:'FAIL'}}},b),failFast:false});
  const device=require('../workflow-session').deviceAdapter(fake());
  const resume=await suite.execute(mixed,{targetState:'halted',stopId:'s1'},{...device,serial},signal,suite.create(mixed,'image','s1'));
  assert.equal(resume.totals.failed,1);assert.equal(resume.totals.passed,1);assert.equal(resume.stopId,'s3');
  const fail=plan({...sample({...a,serial:{...s,expect:{equals:'FAIL'}}},a),failFast:false});
  const test=await suite.execute(fail,null,{serial},signal,suite.create(fail));
  assert.equal(test.totals.failed,1);assert.equal(test.totals.passed,1);
  const clipped=await suite.execute(fail,null,{serial:async p=>({...await serial(p),dropped:2})},signal,suite.create(fail));
  assert.equal(clipped.failure.code,'INCOMPLETE');assert.equal(clipped.totals.skipped,1);
  test.name='</title><script>alert(1)</script>';
  test.cases[1].serial.data='<img src=x onerror=alert(1)>';
  const invalid=await suite.execute(fail,null,{serial:async()=>({base64:'/w==',bytes:1})},signal,suite.create(fail));
  assert.equal(invalid.failure.code,'ENCODING');assert.equal(invalid.cases[0].serial.data,'FF');
  test.cases[0].steps=[{frame:{file:'C:\\private\\main.c'}}];
  test.cases[0].serial.data='A\r\nB';
  const page=html.render(test);
  assert(!page.includes('private')&&page.includes('main.c')&&page.includes('A\\r\\nB'));
  assert(!page.includes('<script')&&!page.includes('<img')&&page.includes('&lt;img')&&page.includes('Content-Security-Policy'));
  assert.throws(()=>html.render({format:'mcu/suite-1',state:'passed',cases:[]}));
  console.log('PASS suite guards, framed bytes, runtime, cancellation, early halt, fail-fast, dropped bytes and HTML escaping');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
