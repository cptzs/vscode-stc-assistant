'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const engine=require('../pipeline'),router=require('../pipeline-cli'),renderer=require('../test-report');
async function test(){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mcu-flow-')),part='STM32F103RCT6';
  const ctx={dir,part,profile:'Debug',platform:'stm32',features:['debug.open']};
  const serial={port:'LOOP',baud:230400};
  const suite={version:1,serial,cases:[{name:'测心跳',runMs:400,changed:['ticks'],serial:{send:'PING',timeoutMs:100,expect:{equals:'PING'}}}]};
  const config={version:1,name:'演练',part,artifact:'sha256:'+'2'.repeat(64),target:'DAP@123456789ABC123456789ABC',
    flash:{after:'halt',restore:'halt'},mode:'halt',suite};
  const plan=engine.design(config,ctx);
  for(const bad of [{part:'bad'},{target:'DAP'},{artifact:'bad'},{shell:'test'},{mode:'wrong'},{approval:'RUN'}])
    assert.throws(()=>engine.design({...config,...bad},ctx));
  assert.throws(()=>engine.authorize(plan.approval,{...plan.approval,write:undefined}),{exit:7});
  let calls=[];
  plan.flash={artifact:config.artifact};
  const io={current:async()=>{},call:async(cmd,o)=>{
    calls.push(cmd);
    switch(cmd){
      case 'flash plan':return {...plan.flash,planId:'plan'};
      case 'flash apply':assert.equal(o.approval,'WRITE');return {backupId:'pre',verified:true,targetState:'halted'};
      case 'debug open':return {session:'secretD',stopId:'stop1',targetState:'halted',verified:true};
      case 'serial open':return {session:'secretS'};
      case 'test run':
        assert.equal(o.approval,'RUN_TX');assert.equal(o.stop,'stop1');
        return {format:'mcu/suite-1',passed:true,stopId:'stop2',targetState:'halted',cases:[{name:'t',state:'passed',kind:'firmware'}]};
      case 'debug close':assert.equal(o.stop,'stop2');assert.equal(o.leave,'halt');return {};
      case 'serial close':return {};
      case 'firmware backup':return {target:config.target,backupId:'mid'};
      case 'firmware compare':return {identical:false};
      case 'firmware restore-plan':assert.equal(o.backup,'pre');assert.equal(o.baseline,'mid');return {planId:'restore'};
      case 'firmware restore':assert.equal(o.approval,'RESTORE');return {verified:true,targetState:'halted'};
      default:assert.fail(cmd);
    }
  }};
  const {report}=await engine.run(config,plan,io);
  assert(report.passed,JSON.stringify(report));assert.equal(report.summary.restore,'verified');
  assert(!JSON.stringify(report).includes('secret'));
  assert(renderer.render(report).includes('恢复原始固件'));
  calls=[];
  const failure=await engine.run(config,plan,{...io,call:(cmd,o)=>{
    if(cmd==='test run')throw Object.assign(Error('no reply'),{code:'TIMEOUT',exit:9,suite:{stopId:'stop3',targetState:'halted'}});
    return io.call(cmd,o);
  }});
  assert.equal(failure.recovery.stop,'stop3');assert.equal(failure.recovery.session,'secretD');
  assert.equal(calls.at(-1),'serial close');assert(!calls.includes('firmware restore'));
  const mismatch=await engine.run(config,{...plan,flash:{}},io);
  assert.equal(mismatch.report.failure.code,'STALE');assert.equal(calls.at(-1),'flash plan');
  const file=path.join(dir,'in.json'),out=path.join(dir,'result.json'),html=path.join(dir,'page.html');
  const local={version:1,part,name:'<img src=x>'};
  const service={features:()=>[]};
  const execute=opts=>router.execute({dir,operations:dir,info:ctx,opts:{file,...opts},invoke:async cmd=>cmd==='check'?{}:{bytes:80,artifactId:'artifact',memory:[{key:'Flash',used:80,limit:1024}]}},service);
  await fs.writeFile(file,JSON.stringify(local));
  const p=await execute({cmd:'pipeline check'});
  assert.deepEqual(await fs.readdir(dir),['in.json']);
  const cmd={cmd:'pipeline run',plan:p.planId};
  await fs.writeFile(file,JSON.stringify({...local,name:'change'}));
  await assert.rejects(execute(cmd),{code:'PLAN'});
  await fs.writeFile(file,JSON.stringify(local));
  const r=await execute({...cmd,out,html});
  assert(r.passed);assert.equal(JSON.parse(await fs.readFile(out)).summary.bytes,80);
  const page=await fs.readFile(html,'utf8');
  assert(!page.includes('<img')&&page.includes('Flash')&&page.includes('&lt;img'));
  await assert.rejects(execute(cmd),{code:'PLAN'});
  console.log('PASS pipeline no-write preview, one-use plans, grants, stage order, recovery, failure cleanup and standalone report');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
