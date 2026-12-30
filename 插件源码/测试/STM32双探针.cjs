'use strict';
// Run on fixtures only. The optional executable parses the generated OpenOCD
// configuration up to (and excluding) init. Never connects to USB or the MCU.
const assert=require('node:assert/strict'),vm=require('node:vm'),Module=require('node:module');
const probes=require('../stm32-probes'),swd=require('../stm32-swd'),cli=require('../stm32-cli');
const part='STM32F103RCT6',uid='0123456789ABCDEF00000001',sn='57FF72067265575742132067';
const listing=[
  'InstanceId,DeviceDescription',
  '"USB\\VID_1234&PID_0001\\'+sn+'","USB Composite Device"',
  '"USB\\VID_1234&PID_0001&MI_01\\7&888&0001","Horco CMSIS-DAP v2"',
  '"USB\\VID_0483&PID_3748\\'+sn+'","STM32 STLink"',
  '"USB\\VID_0483&PID_3748&MI_00\\7&999&0000","ST-LINK"',
  '"USB\\VID_0483&PID_3744\\OTHER","ST-LINK/V1"',
  '"USB\\VID_0483&PID_DF11\\OTHER","STM32 DFU"'
];
const list=probes.csv(listing.join('\r\n')),[dap,st]=list;
assert.equal(list.length,2);
assert.equal(st.usbSerial,dap.usbSerial);
assert.equal(st.target,'STLINK-3748-'+sn);
assert.equal(dap.target,sn);
assert.equal(swd.choose(list,sn),dap);
assert.equal(swd.choose(list,st.target.toLowerCase()),st);
assert.throws(()=>swd.choose(list,''),/多个/);
assert.throws(()=>swd.choose([dap],st.target),/找不到/);
assert.throws(()=>swd.choose([st],dap.serial),/找不到/);
assert.throws(()=>swd.choose(probes.csv([listing[3],listing[3]].join('\n')),st.serial),/重复/);
const opaque=probes.parse([{id:'USB\\VID_0483&PID_3748\\6&111&0&2',name:'STLink'}]);
assert.throws(()=>swd.choose(opaque,''),/序列号/);
assert.equal(opaque[0].target,undefined);
assert.throws(()=>probes.adapter({...st,pid:'3744'}));
assert.throws(()=>probes.adapter({...st,usbSerial:'X; shutdown'}));
const h=swd.info('Info : STLINK V2J45S7 (API v2)\nMCU_ID 1BA01477 10036414 256 411FC231\nMCU_TRACE 40000001 00000800\nclock speed 1000 kHz');
assert.equal(h.fw,'V2J45S7');assert.equal(h.comparators,4);assert.equal(h.swo,false);
const traceLog='Info : STLINK V2J45S7 (API v2) VID:PID 0483:3748\nMCU_ID 1BA01477 10036414 256 411FC231\nMCU_TRACE 40000001 00000800';
assert.equal(swd.info(traceLog).swo,true);
assert.equal(swd.info(traceLog.replace('J45','J21')).swo,false);
assert.equal(swd.info(traceLog.replace('00000800','00000000')).swo,false);
const [v21]=probes.csv([listing[3].replace('3748','374B'),listing[4].replace('3748','374B'),
  '"USB\\VID_0483&PID_374B&MI_02\\7&888&0001","ST-Link Virtual COM Port"'].join('\n'));
assert.equal(v21.type,'ST-LINK/V2-1');
assert.equal(v21.serial,'STLINK-374B-'+sn);
assert.equal(probes.identity(v21.serial).usbSerial,sn);
assert.throws(()=>probes.adapter({...v21,pid:'3748'}));
assert.throws(()=>probes.adapter({...st,pid:'374B'}));
assert.throws(()=>swd.choose([v21],st.serial),/找不到/);
assert.throws(()=>swd.choose([v21],dap.serial),/找不到/);
assert.equal(swd.choose([...list,v21],v21.serial),v21);
assert.equal(swd.info(traceLog.replace('3748','374b').replace('J45S7','J46M35')).swo,true);
const configs=[];
for(const p of [...list,v21])for(const kind of ['probe','flash','capture','restore','reset','debug','attach']){
  const cfg=swd.settings({serial:p.serial,program:kind!=='attach',autoBackup:true,events:true});
  const job={part,uid,pages:[0],after:'halt',mode:'halt'};
  const script=swd.script(cfg,p,kind,512,21000,false,0x08000020,21001,job);
  configs.push({p,kind,script});
  assert.match(script,p!==dap?/interface\/stlink\.cfg[\s\S]*st-link vid_pid 0x0483 0x374[8b]/:/interface\/cmsis-dap\.cfg/);
  if(p!==dap)assert(script.includes('st-link vid_pid 0x0483 0x'+p.pid.toLowerCase()));
  assert.doesNotMatch(script,p!==dap?/cmsis-dap|hla_swd/:/stlink\.cfg/);
  assert(script.includes('adapter serial '+sn+'\ntransport select swd'));
  assert.match(script,/TARGET_MISMATCH/);
  if(['flash','restore','reset','debug','attach'].includes(kind))assert.match(script,/UID_CHANGED/);
  if(['flash','restore','debug'].includes(kind))assert.match(script,/FLASH_CHANGED[\s\S]*flash write_image[\s\S]*verify_image/);
  else assert.doesNotMatch(script,/write_image|mass_erase/);
  assert.throws(()=>swd.script(cfg,p!==dap?dap:st,kind,512,21000,false,0x08000020,21001,job),/不符/);
}
function panel(st,list){
  const load=Module._load;
  let html;
  try{
    Module._load=function(id,...args){return id==='vscode'?{}:load.call(this,id,...args);};
    html=require('../stm32-panel').html(require('../stm32-devices').get(part));
  }finally{Module._load=load;}
  const elements={},messages=[],listeners={};
  const document={getElementById(id){return elements[id]??={classList:{toggle(){}},add(){},replaceChildren(...items){this.items=items;}};},querySelectorAll(){return [];}};
  vm.runInNewContext(html.match(/<script nonce="[^"]+">([\s\S]+)<\/script>/)[1],{
    document,window:{addEventListener(k,f){listeners[k]=f;}},Option:class{constructor(text,value){Object.assign(this,{text,value});}},
    acquireVsCodeApi:()=>({postMessage:m=>messages.push(m)})
  });
  listeners.message({data:{data:swd.settings(),speeds:swd.speeds,probes:list}});
  assert.deepEqual(elements.serial.items.map(i=>i.value),['',dap.target,st.target]);
  elements.serial.value=st.target;document.onchange({target:{id:'serial'}});
  assert.match(elements.hint.textContent,/ST-LINK\/V2/);
  elements.probe.onclick();
  const selected=messages.at(-1).data.serial;
  listeners.message({data:{data:swd.settings({serial:selected}),info:{probe:st,hardware:h}}});
  assert.match(elements.fw.textContent,/V2J45S7/);
  assert.equal(elements.swo.disabled,true);
  return selected;
}
async function run(){
  let calls=0;
  assert.deepEqual(await probes.enumerate(async()=>{calls++;return {stdout:listing[5]};}),[]);
  assert.equal(calls,1);
  assert.deepEqual(await probes.enumerate(async()=>{if(++calls===2)throw Error('old Windows');return {stdout:''};}),[]);
  assert.equal(calls,3);
  for(const chosen of [list[1],v21]){
  const st=chosen,active=[dap,st],selected=panel(st,active),original={...swd};
  try{
    swd.enumerate=async()=>active;
    swd.operate=async(kind,c,opts)=>{
      const p=swd.choose(active,c.serial);
      assert.equal(p,st);assert.equal(c.serial,selected);
      if(kind==='reset'){assert.equal(opts.expectedUid,uid);return {hardware:{uid}};}
      assert.equal(kind,'capture');return {hardware:h,snapshot:{uid}};
    };
    const cliRun=(cmd,params)=>cli.hardware({info:{part},ext:{storage:__dirname,tools:{}},opts:{cmd,...params},fail:(_n,_code,msg)=>{throw Error(msg);}});
    const discovery=await cliRun('probe list');
    const {target,fields}=await cliRun('params read',{target:discovery.probes[1].target});
    assert.equal(fields.chipId.source,st.type+' SWD');assert.equal(target,selected+'@'+uid);
    assert.equal((await cliRun('target reset',{target,approval:'RESET',after:'halt'})).targetState,'halted');
    await assert.rejects(cliRun('params read',{target:selected+'@'+'AB'.repeat(12)}),/不符/);
  }finally{Object.assign(swd,original);}
  }
  if(process.argv[2]){
    const exe=process.argv[2];
    await require('../stm-environment').verify('openocd',exe,{});
    for(const {p,kind,script} of configs){
      const index=script.indexOf('\ninit\n');assert(index>0);
      const commands=script.slice(0,index).split('\n');
      const output=require('node:child_process').spawnSync(exe,[...commands.flatMap(line=>['-c',line]),
        '-c','echo [adapter name]; echo [transport select]; echo [target names]; shutdown'],{windowsHide:true,encoding:'utf8',timeout:10000});
      const text=output.stdout+output.stderr;
      assert.equal(output.status,0,kind+': '+text);
      assert.match(text,p!==dap?/st-link\s+swd \(dapdirect\)/:/cmsis-dap\s+swd/);
      assert.match(text,/stm32f1x\.cpu/);
    }
    console.log('PASS OpenOCD parsed '+configs.length+' configurations without init');
  }
  console.log('PASS STM32 dual probe discovery, GUI/CLI selection, identity checks, flash, reset, restore and debug scripts');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
