'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),{join}=require('node:path');
const crypto=require('node:crypto'),cli=require('../mcu-cli'),spec=require('../cli-spec');
const plans=require('../environment-plan'),agent=require('../agent-cli'),env=require('../environment-cli');
const {rates}=require('../baud-rates');
const fail=(exit,code,message)=>{throw Object.assign(Error(message),{exit,code});};
async function test(){
  const {commands}=spec.schema('test');
  const help=await cli.execute({cmd:'help'});
  assert.deepEqual(Object.keys(commands),help.commands);
  for(const [name,c] of Object.entries(commands)){
    assert.equal(c.name,name);
    assert(help.usage.some(x=>x.startsWith(c.usage)),name);
    const args=name.split(' ');
    for(const [key,p] of Object.entries(c.params))if(p.required)args.push('--'+key,p.values?.[0]||(p.type==='integer'?String(p.minimum||1):'abc'));
    assert.equal(cli.parse(args).cmd,name);
    assert.throws(()=>cli.parse([...args,'--bad-test','a']),{exit:2});
    for(let k=name.split(' ').length;k<args.length;k+=2)
      assert.throws(()=>cli.parse(args.filter((_,i)=>i!==k&&i!==k+1)),{exit:2});
  }
  assert.deepEqual(commands['serial open'].params.baud.values,rates.map(String));
  for(const [name,c] of Object.entries(commands)){
    if(c.effectsByInterface||c.effectNote)assert(help.usage.includes(c.usage+'  '+c.title+'  '+spec.describeEffects(c)),name);
    for(const variant of Object.values(c.effectsByInterface||{})){
      if(variant.approval)assert(c.params.approval.values.includes(variant.approval),name);
      if(c.params.approval?.required)assert(variant.approval,name);
    }
  }
  assert(commands['target inspect'].effects.includes('reset'));
  for(const name of ['params read','flash verify','firmware backup','firmware compare','debug open'])
    assert(commands[name].effects.includes('may-reset'),name);
  for(const name of ['debug continue','debug step','watch until'])
    assert(commands[name].effects.includes('resume')&&!commands[name].effects.includes('program'),name);
  assert(commands['debug close'].effects.includes('may-run'));
  assert(commands['params apply'].effects.includes('change-options'));
  for(const name of ['params plan','flash plan','firmware restore-plan'])
    assert(!commands[name].effects.includes('device'),name);
  assert.throws(()=>cli.parse(['doctor','--goal','danger']),{exit:2});
  assert.throws(()=>spec.schema('test','bogus',fail),{exit:2});
  const base=await fs.mkdtemp(join(os.tmpdir(),'MCU CLI 环境 ')),home=join(base,'profile');
  const step=Object.assign(()=>{},{signal:new AbortController().signal,check(){}});
  const data=Buffer.from('signed-off-test-asset');
  const asset={id:'mock',url:'https://example.invalid/never',size:data.length,sha:crypto.createHash('sha256').update(data).digest('hex')};
  let installs=0,requests=0,ready=false;
  const provider={
    items:[{id:'test',title:'模拟',group:'stm32',files:[asset],async install([file]){
      assert.deepEqual(await fs.readFile(file),data);installs++;ready=true;
    }}],
    async inspect(){return [{id:'test',path:ready?'test':''}];}
  };
  const config={home,version:'test',cache:join(home,'downloads'),step,providers:[provider],
    request:async()=>{requests++;return new Response(data);}};
  const engine=plans.create(config),ids=['test'];
  const plan=await engine.preview({ids,source:'online'});
  assert.equal(requests,0);assert.deepEqual(await fs.readdir(base),[]);
  await assert.rejects(engine.preview({source:'cache',ids}));
  await assert.rejects(engine.apply(plan.planId,()=>fail(7,'APPROVAL','denied')),{exit:7});
  assert.equal(requests,0);
  const wrong=plans.create({...config,version:'new'});
  await assert.rejects(wrong.apply(plan.planId,assert.fail),{code:'STALE'});
  await assert.rejects(engine.apply((await engine.preview({ids,source:'online',expires:1})).planId,assert.fail),{code:'STALE'});
  await engine.apply(plan.planId,()=>{});
  assert.equal(requests,1);assert.equal(installs,1);
  await assert.rejects(engine.apply(plan.planId,assert.fail),{code:'STALE'});
  const offline=await engine.preview({source:'cache',ids});
  await engine.apply(offline.planId,()=>{});assert.equal(requests,1);
  const file=join(base,'pack.mcuenv');
  await engine.exportPack(file,ids,()=>{});
  await assert.rejects(engine.exportPack(file,ids,()=>{}));
  const dest=plans.create({...config,cache:join(base,'offline')});
  const selection=await dest.preview({source:'file',file});
  await assert.rejects(fs.stat(join(base,'offline')),{code:'ENOENT'});
  await dest.apply(selection.planId,()=>{});
  assert.equal(requests,1);assert.equal(installs,3);
  const corrupt=await fs.readFile(file);
  corrupt[corrupt.length-1]^=1;await fs.writeFile(file,corrupt);
  await assert.rejects(dest.apply(selection.planId,()=>{}));
  assert.equal(installs,3);
  const components=['stm','stc'].map((id,index)=>({id,service:[require('../stm-cli'),require('../stc-cli')][index],
    ext:{storage:join(base,id),tools:{gcc:join(base,'missing.exe')}}}));
  const ctx={components,summary:components.map(c=>({id:c.id,compatible:true})),reg:{version:'test',storage:home},
    registry:join(home,'cli.json'),log(){},fail,lock:async()=>()=>{},identify:part=>components[part.startsWith('STM')?0:1].service.identify(part)};
  const inspect=(cmd,part,goal)=>agent.inspect({...ctx,opts:{cmd,part,goal}});
  const a=await inspect('agent guide','STC8A8K64D4','debug');
  assert(!a.steps.length&&a.next[0].command==='agent guide');
  assert(!a.ready&&a.missing.includes('debug')&&!a.commands.includes('debug open'));
  const d=await inspect('doctor','STM32F103C8T6','build');
  assert(!d.ready&&d.missing.includes('gcc'));
  assert(d.next[0].args.components.split(',').includes('gcc'));
  const cap=await inspect('capabilities','STM32F103RCT6');
  assert(cap.features.includes('check.stdin')&&!cap.deviceVerified&&cap.abilities['watch add'].supported);
  const stc=await inspect('capabilities','STC32F12K54');
  const g12=await inspect('capabilities','STC32G12K128');
  assert(!g12.testing.firmware&&!g12.workflow&&!g12.inspection&&g12.testing.serial);
  assert.match(g12.limits,/G12/);
  for(const name of ['debug open','debug continue','target inspect','flash verify','firmware backup',
      'firmware compare','firmware restore-plan','firmware restore','workflow run','watch until']){
    assert.equal(g12.abilities[name].supported,false,name);
    assert(!g12.commands.includes(name),name);
  }
  for(const name of ['firmware list','firmware export','project info','check','build','serial open','source generate'])
    assert(g12.commands.includes(name),name);
  for(const name of ['params read','params apply','flash apply'])
    assert.deepEqual(Object.keys(g12.abilities[name].effectsByInterface),['stc.uart']);
  for(const goal of ['debug','backup','restore','workflow']){
    const blocked=await inspect('agent guide','STC32G12K128',goal);
    assert.equal(blocked.steps.length,0);
    assert(blocked.checks.some(v=>v.code==='UNSUPPORTED'&&v.message===g12.limits));
  }
  for(const goal of ['flash','params']){
    const guide=await inspect('agent guide','STC32G12K128',goal);
    assert(guide.steps.some(s=>s.name===goal+' apply'));
    assert(!guide.steps.some(s=>['target inspect','flash verify','firmware backup'].includes(s.name)));
    assert(guide.guidance.includes(g12.limits));
  }
  const stc8=await inspect('capabilities','STC8A8K64D4');
  assert.deepEqual(Object.keys(stc8.abilities['params read'].effectsByInterface),['stc.uart']);
  assert(stc8.abilities['params read'].effects.includes('may-run'));
  assert(!stc8.abilities['debug open'].supported);
  const g144=await inspect('capabilities','STC32G144K246');
  assert(g144.abilities['params read'].effectsByInterface['stc.usb']);
  for(const name of ['params apply','flash apply']){
    assert(!g144.abilities[name].effectsByInterface['stc.usb'],name);
    assert(stc.abilities[name].effectsByInterface['stc.usb'],name);
  }
  for(const name of ['params read','flash verify','firmware backup','firmware compare']){
    const read=cap.abilities[name];
    assert.deepEqual(Object.keys(read.effectsByInterface),['stm32.swd']);
    assert.equal(read.effectsByInterface['stm32.swd'].approval,null);
    assert(!read.effects.some(e=>e.includes('reset')||e.includes('halt')||e.includes('program')));
    const link=stc.abilities[name].effectsByInterface['stc.link1d'];
    assert.equal(link.approval,'RESET');assert(link.effects.includes('reset')&&link.effects.includes('may-halt'));
  }
  for(const [part,features] of [['STM32F103RCT6',cap],['STC32F12K54',stc],['STC32G12K128',g12]]){
    for(const goal of ['debug','flash','params']){
      const guide=await inspect('agent guide',part,goal);
      for(const step of guide.steps){
        assert.deepEqual(step.effects,features.abilities[step.name].effects);
        if(!step.effectsByInterface&&!step.effectNote)continue;
        assert.deepEqual(step.effectsByInterface,features.abilities[step.name].effectsByInterface);
        assert(guide.guidance.includes(step.name+' · '+spec.describeEffects(step)));
        if(step.effectsByInterface){
          const rules=Object.values(step.effectsByInterface);
          assert(rules.length>0);
          if(rules.every(v=>v.approval)){
            assert(step.params.approval.required);
            assert(step.usage.includes(' --approval '+rules[0].approval));
          }else if(rules.every(v=>!v.approval)){
            assert(!step.params.approval&&!step.usage.includes('--approval'));
          }
        }
      }
    }
  }
  assert(stc.abilities['debug open'].effects.includes('reset'));
  assert(cap.abilities['debug open'].effects.includes('may-reset'));
  assert(commands['flash verify'].effectsByInterface['stc.link1d']);
  assert.equal(commands['flash verify'].params.approval.required,false);
  assert.equal((await inspect('doctor','STM32F103RCT6','trace')).ready,false);
  const p=await env.execute({...ctx,opts:{cmd:'env plan',components:'stc'}});
  assert(p.requiresConsent);
  await assert.rejects(env.execute({...ctx,opts:{cmd:'env apply',plan:p.planId,approval:'INSTALL'}}),{exit:7});
  await assert.rejects(fs.stat(join(base,'stc')),{code:'ENOENT'});
  console.log('PASS CLI schema, all commands, platform guidance, preview, cache, stale plan, offline verification and consent');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
