'use strict';
const fs=require('node:fs/promises'),{join}=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const hw=require('../stc-parameters'),flash=require('../flash'),chips=require('../chips.json');
const quick=require('../quick'),layout=require('../layout'),plans=require('../operation-plan');
const pub=require('../cli-publish'),stc=require('../stc-cli'),cli=require('../mcu-cli');
const hex=':03000000020003F8\n:00000001FF\n';
const expected={STC8A8K64D4:[16,0,0.5,63.5],STC32F12K54:[14,9,0.5,53.5],STC32G12K128:[12,12,1,127],STC32G144K246:[17,11,2,244]};
async function test(){
  const native=await fs.readFile(join(__dirname,'../../tools/newisp/include/newisp/assistant_options.h'),'utf8');
  const trim=await fs.readFile(join(__dirname,'../../tools/newisp/include/newisp/protocol_stc8_hid.h'),'utf8');
  const usb=new Set([...trim.matchAll(/\{\s*(\d+),\s*0x00,\s*\{/g)].map(m=>+m[1]).filter(hz=>hz<=45158400));
  const table=new Map([...native.matchAll(/case 0x([\dA-F]+): return \{(\d+)u, (\d+)u, (\d+)u, \{([^}]+)\}\}/g)]
    .map(m=>[parseInt(m[1],16),[+m[2],+m[3],+m[4],m[5].split(', ').map(n=>parseInt(n,10))]]));
  let tried=0,protectedCases=0,pausedCases=0;
  for(const [part,[serial,usbCount,step,max]] of Object.entries(expected)){
    const c=chips[part],base=flash.defaults(part),{interfaces}=hw.catalog(part);
    assert.deepEqual(table.get(c.magic),[c.rom,c.step,c.unit,c.hz]);
    assert.equal(interfaces.uart.ircHz.length,serial);
    const limited=part==='STC32G144K246';
    const paused=part==='STC32G12K128';
    const usbRates=c.hz.filter(h=>usb.has(h));
    if(usbCount)assert.equal(usbRates.length,usbCount);
    assert.equal(interfaces.usb?.ircHz.length??0,limited||paused?0:usbCount);
    if(paused)assert.deepEqual(Object.keys(interfaces),['uart']);
    else if(usbCount)assert.deepEqual(interfaces.usb.ircHz,limited?[]:usbRates);
    if(layout.supported(part))assert.deepEqual(interfaces.uart.mode,paused?['uart']:limited?['uart','swd']:['uart','usb','swd']);
    if(limited){
      const u=interfaces.usb;
      assert.equal(u.readOnly,true);assert.equal(u.reason,flash.writeBlock(part,'usb'));
      assert.deepEqual(u.resetPin,[]);assert.equal(u.eepromKiB,null);
    }
    assert.equal(interfaces.uart.eepromKiB.max,max);
    assert.equal(interfaces.uart.eepromKiB.step,step);
    for(const method of ['uart','usb','swd']){
      const hz=interfaces[method]?.ircHz||[];
      const attempt=changes=>hw.prepare(base,method,'COM12',changes,hex);
      if(paused&&method==='usb'){
        for(const ircHz of usbRates)for(const eepromKiB of interfaces.uart.eepromKiB.values)for(const resetPin of ['io','reset']){
          assert.throws(()=>attempt({ircHz,eepromKiB,resetPin}),/G12K128.*暂停/);pausedCases++;
        }
      }
      if(method==='swd'||!interfaces[method]){
        assert.throws(()=>attempt({ircHz:24000000}));
        continue;
      }
      const allowed=quick.form('.',{...base,method},{}).hz.filter(row=>!row[2]).map(row=>row[0]);
      assert.deepEqual(allowed,hz);
      if(limited&&method==='usb'){
        for(const ircHz of usbRates)for(const eepromKiB of interfaces.uart.eepromKiB.values)for(const resetPin of ['io','reset']){
          assert.throws(()=>attempt({ircHz,eepromKiB,resetPin}),/G144 USB ISP/);
          protectedCases++;
        }
        continue;
      }
      for(const v of new Set([...Object.values(chips).flatMap(x=>x.hz),23999999,60000001,1])){
        if(!hz.includes(v))assert.throws(()=>attempt({ircHz:v}));
      }
      for(const ircHz of hz)for(const eepromKiB of interfaces[method].eepromKiB.values)for(const resetPin of ['io','reset']){
        const x=attempt({ircHz,eepromKiB,resetPin});
        assert.equal(x.config.eepromKiB,eepromKiB);tried++;
      }
      for(const eepromKiB of [-1,step/2,max+step,max+step/2,'1',null,0.25])
        assert.throws(()=>attempt({eepromKiB}));
      assert.throws(()=>attempt({mode:'swd',pins:0,resetPin:'reset'}));
      assert.throws(()=>attempt({ircHz:0,resetPin:'keep',eepromKiB:0}));
      assert.throws(()=>attempt({mode:'swd',pins:4}));
    }
    const line='STC_STATUS_V1 '+c.magic+' 24000000 16 '+(c.rom-8192)+'\r\n';
    const r=hw.fromIsp(part,'uart',line);
    assert.equal(r.fields.eepromKiB.value,8);assert.equal(r.fields.resetPin.value,'reset');
    assert.throws(()=>hw.fromIsp(part,'uart',line+line));
    assert.throws(()=>hw.fromIsp(part,'uart',line.replace(String(c.magic),'1234')));
    if(layout.supported(part)){
      for(const choice of [{mode:'uart'},{mode:'usb'},...hw.pins.map((_,pins)=>({mode:'swd',pins}))]){
        if(paused&&choice.mode!=='uart'){
          assert.throws(()=>hw.plan({...base,port:'COM8'},choice,base),/G12K128.*暂停/);
          assert.throws(()=>hw.prepare(base,'uart','COM8',choice,hex),/G12K128.*暂停/);
          assert.throws(()=>hw.prepare(base,'usb','',choice,hex),/G12K128.*暂停/);
          continue;
        }
        if(limited&&choice.mode==='usb'){
          assert.throws(()=>hw.plan({...base,port:'COM8'},choice,base),/G144 USB ISP/);
          assert.throws(()=>hw.prepare(base,'uart','COM8',choice,hex),/G144 USB ISP/);
          assert.throws(()=>hw.prepare(base,'usb','',choice,hex),/G144 USB ISP/);
          continue;
        }
        assert.deepEqual(hw.prepare(base,'uart','COM8',choice,hex).route,hw.plan({...base,port:'COM8'},choice,base));
        assert.throws(()=>hw.prepare(base,'usb','',choice,hex));
      }
      const link=hw.fromLink(part,{limit:c.rom-8192,rstCfg:0});
      assert.equal(link.fields.eepromKiB.value,8);assert(!link.fields.ircHz);
    }else assert.throws(()=>hw.prepare(base,'uart','COM8',{mode:'swd',pins:0},hex));
  }
  const storage=await fs.mkdtemp(join(os.tmpdir(),'mcu-options-')),part='STC32F12K54';
  const ctx={dir:storage,info:{part},ext:{storage},log(){}};
  const artifact='sha256:'+crypto.createHash('sha256').update(part).update('hex').update(hex).digest('hex');
  const file=join(storage,'app.hex');await fs.writeFile(file,hex);
  const project=require('../project'),ports=require('../ports');
  const snap={config:{raw:{}},files:[],libs:[]};
  project.snapshot=async()=>snap;
  await pub.invalidate(ctx);await pub.record(ctx,ctx.info,{artifactId:artifact,files:{hex:file}},stc.digest(snap));
  let burns=0,scans=0;
  ports.forWrite=async()=>{scans++;return {ports:[{port:'COM8'}]};};
  flash.local=async(...args)=>{assert.equal(args[6],'swd2');burns++;};
  const run=opts=>stc.hardware({...ctx,opts});
  const preview=()=>run({cmd:'params plan',artifact,target:'COM8',input:'{"mode":"swd","pins":2}'});
  const plan=await preview();
  assert.equal(scans,0);assert.equal(burns,0);
  assert.throws(()=>plans.unpack('restore',plan.planId));
  assert.throws(()=>plans.unpack('params',plans.preview('params',{target:'x'},{},{expires:1,nonce:crypto.randomUUID()}).planId));
  const apply={cmd:'params apply',plan:plan.planId,approval:'OPTIONS'};
  await assert.rejects(run({...apply,approval:'WRITE'}));
  await assert.rejects(run({cmd:'params read',target:'COM8'}));
  await fs.writeFile(join(storage,flash.file),JSON.stringify({...flash.defaults(part),port:'COM12'}));
  await assert.rejects(run(apply),{code:'PLAN'});
  assert.equal(scans,0);
  const p=await preview();apply.plan=p.planId;
  assert((await run(apply)).settingsSaved);
  assert.equal((await flash.read(storage,part)).method,'swd');
  await assert.rejects(run(apply));
  assert.equal(burns,1);
  assert.throws(()=>cli.parse(['params','apply','--plan','fake','--approval','WRITE']));
  // Exercise all three UART result paths with a split status line, stderr
  // interleaving and a transcript-only mock. No real serial port or IPC.
  const messages=[],lock=require('../serial-lock'),originalLock=lock.acquire;
  let released=0;
  const transcript='STC_UART t=11 wake_tx=1 round=1\nSTC_UART t=23 status_chunk=30 buffered=0 round=1\n'+
    'STC_UART wake=1 rx_ms=0 t=23 round=1 bsl=7.4U\n';
  const status='STC_STATUS_V1 '+chips[part].magic+' 24000000 16 54272\n';
  const uart=opts=>stc.hardware({...ctx,opts,log:s=>messages.push(s)});
  await fs.writeFile(join(storage,flash.file),JSON.stringify({...flash.defaults(part),port:'COM8'}));
  lock.acquire=async(port,kind)=>{assert.equal(port,'COM8');assert.equal(kind,'isp');return ()=>{released++;};};
  flash.invoke=async(args,t,log)=>{
    assert.deepEqual(args,['detect','-s','-d','COM8','-output','normal']);
    log('[UID] SECRET\nSTC_UA');
    log.stderr('STC_UART t=10 purge_rx=0 purge_tx=0 errors=0 queried=1\n');
    log(transcript.slice(6));
    assert(messages.some(s=>s==='STC_UART t=11 wake_tx=1 round=1'));
    log(status);
    return transcript+status;
  };
  const read=await uart({cmd:'params read',target:'COM8',approval:'RESET'});
  lock.acquire=originalLock;assert.equal(released,1);assert.equal(read.fields.ircHz.value,24000000);
  assert.equal(read.uart.wakeCount,1);assert.equal(read.uart.firstDataAfterWakeMs,12);assert.equal(read.uart.bsl,'7.4U');
  assert.equal(messages.filter(s=>s.includes('wake_tx')).length,1);
  assert.doesNotMatch(messages.join(' '),/SECRET|STC_STATUS_V1/);
  flash.local=async(base,c,data,log)=>{log('SECRET UID\n');return transcript;};
  await fs.writeFile(join(storage,'stc.json'),JSON.stringify({target:part}));
  await fs.writeFile(join(storage,'main.c'),'void main(void){}\n');
  const download=await uart({cmd:'flash plan',artifact,target:'COM8',after:'run'});
  assert.equal(download.uart,undefined);
  const applied=await uart({cmd:'flash apply',plan:download.planId,approval:'WRITE'});
  assert.deepEqual(applied.uart,read.uart);assert.equal(applied.verified,null);
  const options=await uart({cmd:'params plan',artifact,target:'COM8',input:'{"ircHz":24000000}'});
  const changed=await uart({cmd:'params apply',plan:options.planId,approval:'OPTIONS'});
  assert.deepEqual(changed.uart,read.uart);assert.doesNotMatch(messages.join(' '),/SECRET/);
  for(const command of ['params read','flash apply','params apply'])
    assert(require('../cli-spec').commands[command].resultFields.includes('uart'));
  assert.equal(protectedCases,11*122*2);
  assert.equal(pausedCases,12*127*2);
  const chip='STC32G144K246',usbCtx={...ctx,info:{part:chip}};
  const app='sha256:'+crypto.createHash('sha256').update(chip).update('hex').update(hex).digest('hex');
  await pub.record(usbCtx,usbCtx.info,{artifactId:app,files:{hex:file}},stc.digest(snap));
  const runG=opts=>stc.hardware({...usbCtx,opts});
  const mockHid={name:'simulated',path:'hid:mock'};
  const writer=require('../stc-device').usbId(mockHid);
  const saved=JSON.stringify({...flash.defaults(chip),method:'usb',ircHz:24000000});
  await fs.writeFile(join(storage,flash.file),saved);
  let reads=0;
  scans=0;burns=0;
  ports.forWrite=async()=>{scans++;return {hid:[mockHid],ports:[{port:'COM8'}]};};
  flash.local=async()=>{burns++;throw Error('unexpected burn');};
  flash.invoke=async(args,t,log)=>{
    reads++;assert.equal(t,chip);assert.deepEqual(args,['detect','-h','-d',mockHid.path]);
    log('STC_STATUS_V1 '+chips[chip].magic+' 60000000 16 249856\n');
  };
  for(const [target,changes] of [['COM8',{mode:'usb'}],[writer,{ircHz:24000000}],[writer,{resetPin:'io'}],[writer,{eepromKiB:4}]]){
    const request={target,artifact:app,changes};
    await assert.rejects(runG({cmd:'params plan',artifact:app,target,input:JSON.stringify(changes)}),/G144 USB ISP/);
    const old=plans.preview('params',request,{});
    await assert.rejects(runG({cmd:'params apply',plan:old.planId,approval:'OPTIONS'}),/G144 USB ISP/);
    const expired=plans.preview('params',request,{},{expires:1,nonce:crypto.randomUUID()});
    await assert.rejects(runG({cmd:'params apply',plan:expired.planId,approval:'OPTIONS'}),{code:'PLAN'});
  }
  await assert.rejects(runG({cmd:'flash plan',target:writer,artifact:app,after:'run'}),/G144 USB ISP/);
  assert.equal(scans,0);assert.equal(burns,0);assert.equal(reads,0);
  assert.equal(await fs.readFile(join(storage,flash.file),'utf8'),saved);
  const detect=await runG({cmd:'params read',target:writer,approval:'RESET'});
  assert(!Object.hasOwn(detect,'uart'));
  assert.equal(reads,1);assert.equal(scans,1);assert.equal(burns,0);
  assert.equal(detect.fields.ircHz.value,60000000);assert.equal(detect.fields.eepromKiB.value,2);
  await pausedG12(ctx,snap,storage,file,writer,mockHid);
  console.log('PASS STC model tables, GUI/CLI/native agreement, '+tried+' ISP combinations, '+protectedCases+' read-only USB and '+pausedCases+' paused USB, mode isolation and stale plans');
}
async function pausedG12(ctx,snap,storage,file,writer,mockHid){
  const part='STC32G12K128',info={part,platform:'stc'},ports=require('../ports'),swd=require('../swd');
  const fail=(exit,code,message)=>{throw Object.assign(Error(message),{exit,code});};
  const local={...ctx,info,fail},call=opts=>stc.hardware({...local,opts});
  const blocked=/G12K128.*暂停/,link='link1d@f7e31234567890@130048';
  const artifact='sha256:'+crypto.createHash('sha256').update(part).update('hex').update(hex).digest('hex');
  await fs.writeFile(join(storage,'stc.json'),JSON.stringify({target:part}));
  const state=await pub.record(local,info,{artifactId:artifact,files:{hex:file}},stc.digest(snap));
  const config=join(storage,flash.file);
  const save=async method=>{
    const bytes=JSON.stringify({...flash.defaults(part),port:'COM8',method});
    await fs.writeFile(config,bytes);return bytes;
  };
  let touched=0;
  const forbidden=async()=>{touched++;throw Error('forbidden access');};
  ports.forWrite=flash.local=flash.invoke=swd.connect=swd.inspect=swd.program=forbidden;
  ports.scan=async(_,model)=>{
    assert.equal(model,part);
    return {ports:[{port:'COM8'}],hid:[mockHid]};
  };
  const devices=await call({cmd:'probe list'});
  assert.equal(devices.ports[0].port,'COM8');assert.deepEqual(devices.usb,[]);assert(!devices.link);
  for(const method of ['usb','swd']){
    const old=await save(method);
    assert.equal((await flash.read(storage,part)).method,method);
    await assert.rejects(call({cmd:'flash plan',artifact,target:'COM8',after:'run'}),blocked);
    await assert.rejects(call({cmd:'params read',target:'COM8',approval:'RESET'}),blocked);
    assert.equal(await fs.readFile(config,'utf8'),old);
  }
  const original=await save('uart');
  for(const cmd of ['target inspect','firmware backup','firmware compare','firmware restore-plan','firmware restore',
    'flash verify','debug open','debug continue','watch monitor','test status','workflow status']){
    await assert.rejects(call({cmd,target:'link1d',artifact,approval:'RESET',...(cmd.endsWith(' status')?{session:'old'}:{})}),blocked);
  }
  await assert.rejects(stc.checkSession(storage),blocked);
  await assert.rejects(stc.hardware({dir:storage,opts:{cmd:'debug status',session:'old'}}),blocked);
  for(const target of [writer,link]){
    await assert.rejects(call({cmd:'params read',target:target===link?'link1d':target,approval:'RESET'}),blocked);
    const req={target,artifact,after:'run'};
    await assert.rejects(call({cmd:'flash plan',...req}),blocked);
    const old=await pub.prepare({...local,opts:{cmd:'flash plan'}},req,state,req);
    await assert.rejects(call({cmd:'flash apply',plan:old.planId,approval:'WRITE'}),blocked);
    const cfg={version:1,part,target,artifact,flash:{after:'run'}};
    const input=join(storage,'pipeline.json');await fs.writeFile(input,JSON.stringify(cfg));
    for(const cmd of ['pipeline check','pipeline run'])
      await assert.rejects(require('../pipeline-cli').execute({...local,opts:{cmd,file:input},invoke:forbidden},stc),blocked);
  }
  for(const [target,changes] of [[writer,{resetPin:'io'}],['COM8',{mode:'usb'}],['COM8',{mode:'swd',pins:1}]]){
    const req={target,artifact,changes},old=plans.preview('params',req,{});
    await assert.rejects(call({cmd:'params plan',target,artifact,input:JSON.stringify(changes)}),blocked);
    await assert.rejects(call({cmd:'params apply',plan:old.planId,approval:'OPTIONS'}),blocked);
  }
  const loadProject=async()=>({...local,service:stc});
  const suiteInput={version:1,cases:[{name:'run',runMs:40,changed:['ticks']}]};
  for(const cmd of ['test check','test run'])
    await assert.rejects(require('../test-cli').execute({cmd,suiteInput},{registry:file,loadProject,fail}),blocked);
  await assert.rejects(require('../workflow-cli').execute({...local,opts:{cmd:'workflow run'}},stc),blocked);
  const listed=await call({cmd:'firmware list'});assert.deepEqual(listed.backups,[]);
  const archive=require('../program-archive').store(storage,part),image=Buffer.alloc(512,0xa5);
  const backup=await archive.save(link,0xff0000,image);
  const out=join(storage,'old-G12.bin');
  await call({cmd:'firmware export',backup:backup.backupId,out,approval:'EXPORT'});
  assert.deepEqual(await fs.readFile(out),image);
  assert.equal(await fs.readFile(config,'utf8'),original);assert.equal(touched,0);
  const target='COM8',p=await call({cmd:'flash plan',target,artifact,after:'run'});
  ports.forWrite=async(_,model)=>{assert.equal(model,part);return {ports:[{port:target}],hid:[]};};
  const lock=require('../serial-lock'),old=lock.acquire;
  lock.acquire=async()=>async()=>{};
  flash.invoke=async(args,model)=>{
    assert.equal(model,part);assert.equal(args[1],'-s');assert.equal(args[3],target);
    return 'STC_STATUS_V1 '+chips[part].magic+' 24000000 16 130048\n';
  };
  try{assert.equal((await call({cmd:'params read',target,approval:'RESET'})).fields.eepromKiB.value,1);}
  finally{lock.acquire=old;}
  let written=0;
  flash.local=async(_,device)=>{assert.equal(device.method,'uart');assert.equal(device.port,target);written++;};
  assert((await call({cmd:'flash apply',plan:p.planId,approval:'WRITE'})).programmed);
  assert.equal(written,1);assert.equal(touched,0);
}
test().catch(e=>{console.error(e);process.exitCode=1;});
