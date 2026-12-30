'use strict';
// Isolate VS Code, the compiler and every external transport. Exercise the real
// settings handler, download workflow, HEX inspection, gate and serial arguments.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cp=require('node:child_process'),Module=require('node:module'),{EventEmitter}=require('node:events');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'stc-panel-'));
const disposable={dispose(){}},noop=()=>{},commands={},posted=[],burns=[];
let panel,recv,dispose,permit=true,fail=false,changed=false,calls=0,confirmations=0,spawned=0,blocked=0;
const v={ViewColumn:{Active:1},Uri:{file:fsPath=>({fsPath})},workspace:{isTrusted:true,getWorkspaceFolder:()=>true,textDocuments:[]},
  window:{
    createWebviewPanel:()=>panel={webview:{postMessage:async m=>{posted.push(m);return true;},onDidReceiveMessage(fn){recv=fn;return disposable;}},
      onDidDispose(fn){dispose=fn;return disposable;},dispose(){dispose();},reveal:noop},
    async showWarningMessage(title,o,yes){assert(o.modal);confirmations++;return permit?yes:undefined;}
  },commands:{registerCommand:()=>disposable},debug:{registerDebugAdapterDescriptorFactory:()=>disposable}};
const load=Module._load,spawn=cp.spawn;
Module._load=function(n,...args){return n==='vscode'?v:load.call(this,n,...args);};
cp.spawn=(exe,argv,opts)=>{
  spawned++;
  assert.equal(path.basename(exe),'newisp.exe');
  const proc=new EventEmitter(),env=opts.env,op=argv[0];
  const stream=()=>Object.assign(new EventEmitter(),{setEncoding:noop});
  proc.stdout=stream();proc.stderr=stream();
  proc.stdin=Object.assign(stream(),{end(s){
    assert.equal(s,'STC_ERASE_OK\n');burns.push({mode:env.STC_ASSISTANT_INTERFACE,reset:env.STC_ASSISTANT_RESET,argv});
    setImmediate(()=>proc.emit('close',fail?6:0));
  }});
  setImmediate(()=>{
    if(op==='burn'){
      assert.equal(env.STC_ASSISTANT_ERASE_GATE,'1');
      proc.stderr.emit('data','STC_CONFIRM_ERASE\n');
    }else{
      assert.equal(env.STC_ASSISTANT_INTERFACE,undefined);
      assert(['list','inspect'].includes(op));
      if(op==='list')proc.stdout.emit('data','STC_PORT\tCOM12\t'+(changed&&++calls===2?'Changed':'Board')+'\tUART\t0\t0\t0\nSTC_HID\t\\\\?\\hid#vid_34bf&pid_1001#test\tDevice\nSTC_END\n');
      proc.emit('close',0);
    }
  });return proc;
};
// Use a synthetic executable in the unbuilt source tree. Neither system port
// fallback nor the interprocess COM mutex may touch the user's environment.
const fixture=Buffer.from('test-only ISP transport'),dist=require('../distribution'),sha=dist.sha,read=fs.promises.readFile;
const checksum=fs.readFileSync(require.resolve('../flash'),'utf8').match(/const checksum='([0-9a-f]{64})'/)[1];
dist.sha=b=>b===fixture?checksum:sha(b);
fs.promises.readFile=async(f,...args)=>path.basename(f)==='newisp.exe'?fixture:read(f,...args);
require('../system-ports').list=async()=>assert.fail('unexpected system port discovery');
require('../serial-lock').acquire=async()=>noop;
const flash=require('../flash'),p=require('../project'),settings=require('../settings'),workflow=require('../workflow');
const {createTask}=require('../task'),{html}=require('../settings-panel');
const oldDebug=require('../debug');
cp.spawn=spawn;Module._load=load;dist.sha=sha;
let right;
const out={bindQuick:f=>{right=f;},summary:noop,appendLine:noop,append:noop,info:noop};
const ui={busy:()=>false,state:()=>({id:123}),run:async(name,dir,job)=>job(createTask(noop))};
const ctx={globalStorageUri:{fsPath:temp},subscriptions:[],workspaceState:{get:()=>false,update:noop}};
const hex=':03000000020003F8\n:00000001FF\n';
let t,dir,inputs,config;
p.config=async()=>({target:t});
workflow.attach(ctx,out,(name,fn)=>commands[name]=fn,async()=>{
  const dest=path.join(dir,'student.hex');fs.writeFileSync(dest,hex);
  return {hex:dest,snap:{config:{}},target:t,firmware:hex,bytes:3};
},ui,noop,{async releaseForDownload(port,step){step.check();assert.equal(port,'COM12');return true;}},()=>t);
const current=()=>fs.readFileSync(config,'utf8');
async function send(body){
  posted.length=0;recv(body);
  for(let j=0;j<400;j++){
    const m=posted.find(x=>x.type===(body.action==='ready'?'devices':'done'));
    if(m)return m;
    await new Promise(resolve=>setTimeout(resolve,5));
  }
  throw Error('timeout '+body.action);
}
(async()=>{
  const page=html();
  assert.match(page,/default-src 'none'/);assert(!page.includes('http://'));assert(!page.includes('https://'));
  const modes=Array.from(page.matchAll(/type="radio" name="targetMode" value="(\w+)"/g),m=>m[1]);
  assert.deepEqual(modes,['uart','usb','swd']);
  assert(page.includes('本次配置目标所在串口')&&page.indexOf('id="basic"')<page.indexOf('id="boot"'));
  assert(!page.includes('首次启用')&&!page.includes('type="checkbox"'));
  assert(!page.includes('innerHTML'));assert.notEqual(page,html());
  for(t of Object.keys(require('../chips.json'))){
    dir=path.join(temp,t);fs.mkdirSync(dir);config=path.join(dir,flash.file);
    inputs={...flash.defaults(t),baud:115200,port:'COM12',ircHz:24000000,resetPin:'reset',eepromKiB:8};
    fs.writeFileSync(config,JSON.stringify({...inputs,port:'COM4',baud:9600}));
    await commands.downloadMode(dir);const dev=await send({action:'ready'});
    assert.equal(dev.ports[0].port,'COM12');
    const init=posted.find(m=>m.type==='init');
    assert(!init.models.includes('STC32G12K128'));assert(init.models.includes('STC32F12K54')&&init.models.includes('STC32G144K246'));
    assert.equal(init.usbBlock,flash.writeBlock(t,'usb'));
    assert.equal(init.swdEvidence,require('../layout').swdEvidence(t));
    const req={action:'prepare',signature:dev.ports[0].signature,config:inputs,choice:{mode:'swd',pins:0}};
    const initial=current(),n=burns.length;
    if(t.startsWith('STC8')){
      assert((await send(req)).error);assert.equal(burns.length,n);assert.equal(current(),initial);
      panel.dispose();continue;
    }
    if(t==='STC32G12K128'){
      assert.equal(init.swdBlock,flash.accessBlock(t,'swd'));
      assert.equal(dev.hid.length,0);
      const prompts=confirmations,starts=spawned;
      for(const choice of [{mode:'usb'},...[0,1,2,3].map(pins=>({mode:'swd',pins}))]){
        const reply=await send({...req,choice});assert(reply.error);assert.match(reply.message,/暂停/);
      }
      for(const action of ['probe','inspect','debug']){
        const result=await send({...req,action,khz:600});assert(result.error);assert.match(result.message,/暂停/);
      }
      await assert.rejects(commands.identify(),/暂停/);
      await assert.rejects(commands.linkInfo(),/暂停/);
      await assert.rejects(commands.debug(dir,createTask(noop)),/暂停/);
      await assert.rejects(oldDebug.connect(dir,{target:t}),/暂停/);
      const view=require('../stc-device-view');
      await assert.rejects(view.show(out,noop,600,t),/暂停/);
      await assert.rejects(view.inspect(out,noop,t,600),/暂停/);
      assert.equal(current(),initial);assert.equal(spawned,starts);assert.equal(confirmations,prompts);
      panel.dispose();
      for(const method of ['usb','swd']){
        const old={...flash.defaults(t),method,port:'COM4',swdKHz:300};
        const raw=JSON.stringify(old,null,2);fs.writeFileSync(config,raw);
        await commands.downloadMode(dir);
        const devices=await send({action:'ready'}),model=posted.find(m=>m.type==='init');
        assert.equal(model.saved.method,method);assert.equal(current(),raw);assert.deepEqual(devices.hid,[]);
        const launches=spawned;
        const token=require('../quick').fingerprint(dir,old);
        await assert.rejects(commands.flash(dir,createTask(noop)),/暂停/);
        await assert.rejects(right(dir,old,{action:'quickFlash',token},devices),/暂停/);
        await right(dir,old,{action:'quickMode',token},devices);
        assert(posted.some(m=>m.type==='focus'&&m.focus==='uart'));
        const uart={...old,method:'uart',port:'COM12'};
        assert((await send({action:'save',config:uart})).error);
        assert((await send({action:'saveUart',config:old})).error);
        assert((await send({action:'saveUart',config:{...uart,port:''}})).error);
        assert.equal(current(),raw);
        assert(!(await send({action:'saveUart',config:uart})).error);
        assert.deepEqual(JSON.parse(current()),uart);
        assert.equal(burns.length,n);assert.equal(spawned,launches);assert.equal(confirmations,prompts);
        panel.dispose();
      }
      await commands.flash(dir,createTask(noop));
      assert.equal(burns.length,n+1);assert(burns.at(-1).argv.includes('COM12'));
      assert(!burns.at(-1).argv.includes('-h'));assert.equal(burns.at(-1).mode,undefined);
      continue;
    }
    const preview=await send({...req,action:'preview'});
    assert(preview.error);assert(!commands.preflight);assert(!commands.configure);
    const badChoices=[{swd:true,usb:true,pins:0},{mode:'both0'},{mode:'swd',usb:true,pins:0},
      {mode:'usb',pins:0},{mode:'uart',swd:true},{mode:['usb','swd']},{mode:'swd'},{mode:'swd',pins:4},null];
    for(const choice of badChoices)for(const action of ['preview','prepare'])assert((await send({...req,action,choice})).error);
    for(const mode of ['both0','both1','both2','both3'])await assert.rejects(
      flash.invoke(['burn','dummy.hex','-s','115200','-d','COM12'],t,noop,temp,noop,'keep',mode),/三选一/);
    assert.equal(current(),initial);assert.equal(burns.length,n);
    for(const bad of [{...req,config:{...inputs,method:'usb'}},{...req,choice:{swd:true,usb:true,pins:4}},
      {...req,signature:'wrong'},{...req,config:{...inputs,init:'swd0'}}])assert((await send(bad)).error);
    permit=false;assert((await send(req)).error);permit=true;
    assert.equal(current(),initial);assert.equal(burns.length,n);
    calls=0;changed=true;assert((await send(req)).error);changed=false;
    assert.equal(current(),initial);assert.equal(burns.length,n);
    fail=true;assert((await send(req)).error);fail=false;
    assert.equal(current(),initial);assert.equal(burns.length,n+1);
    for(const method of ['usb','swd','uart'])for(const pins of method==='swd'?[0,1,2,3]:[0]){
      const swd=method==='swd',choice=swd?{mode:method,pins}:{mode:method};
      const before=burns.length;
      const previous=current();
      assert((await send({...req,choice,action:'preview'})).error);assert.equal(previous,current());
      assert.equal(before,burns.length);
      const starts=spawned,prompts=confirmations;
      const rsp=await send({...req,choice});
      if(t==='STC32G144K246'&&method==='usb'){
        assert(rsp.error);assert.equal(rsp.message,init.usbBlock);
        assert.equal(previous,current());assert.equal(burns.length,before);
        assert.equal(spawned,starts);assert.equal(confirmations,prompts);blocked++;
        continue;
      }
      assert(!rsp.error,rsp.message);assert.equal(burns.length,before+1);
      const {argv,mode,reset}=burns.at(-1);
      assert.equal(mode,swd?'swd'+pins:method);
      assert.equal(reset,'keep');assert(!argv.includes('-h'));assert(argv.includes('COM12'));
      assert(!argv.includes('8K')&&!argv.includes('24000000'));
      const saved=JSON.parse(current());assert.equal(saved.method,method);
      assert.equal(saved.port,method==='uart'?'COM12':'COM4');assert.equal(saved.baud,method==='uart'?115200:9600);
      assert(!saved.eepromKiB&&!saved.ircHz&&saved.resetPin==='keep');assert(!('init'in saved));
      if(swd)assert.equal(saved.swdReserveKiB,0);
    }
    const count=confirmations;permit=false;
    const final=await send({...req,action:'save'});assert(!final.error,final.message);await commands.flash(dir,createTask(noop));
    assert.equal(burns.at(-1).mode,undefined);assert.equal(confirmations,count);
    const q=require('../quick'),token=q.fingerprint(dir,inputs);
    const updated={...inputs,ircHz:12000000};
    await right(dir,inputs,{action:'quickChange',token,field:'ircHz',value:12000000},dev);
    assert.equal(JSON.parse(current()).ircHz,12000000);
    recv({action:'synced',stamp:posted.find(m=>m.type==='external').stamp});
    await assert.rejects(right(dir,inputs,{action:'quickFlash',token},dev),/变动/);
    await right(dir,updated,{action:'quickFlash',token:q.fingerprint(dir,updated)},dev);
    assert(burns.at(-1).argv.includes('12000000'));assert.equal(confirmations,count);
    await commands.flash(dir,createTask(noop));assert.equal(confirmations,count);
    const usb={...updated,method:'usb'};
    const original=current(),starts=spawned;
    const usbResult=await send({action:'save',config:usb});
    if(t==='STC32G144K246'){
      assert(usbResult.error);assert.equal(usbResult.message,init.usbBlock);
      assert.equal(current(),original);
      await assert.rejects(right(dir,updated,{action:'quickChange',token:q.fingerprint(dir,updated),field:'method',value:'usb'},dev),/擦除前/);
      assert.equal(current(),original);
      fs.writeFileSync(config,JSON.stringify(usb));
      await assert.rejects(commands.flash(dir,createTask(noop)),/擦除前/);
      await assert.rejects(flash.invoke(['burn','dummy.hex','-s','115200','-d','COM12'],t,noop,temp,noop,'keep','usb'),/擦除前/);
      await assert.rejects(flash.invoke(['burn','dummy.hex','-h'],t,noop,temp,noop),/擦除前/);
      await assert.rejects(flash.local(temp,updated,hex,noop,false,noop,'usb'),/擦除前/);
      assert.equal(spawned,starts);assert.equal(confirmations,count);
      fs.writeFileSync(config,original);blocked++;
    }else{
      await commands.flash(dir,createTask(noop));assert(!usbResult.error,usbResult.message);
      const result=burns.at(-1);
      assert(result.argv.includes('-h')&&result.argv.includes('12000000')&&result.argv.includes('8K'));
      assert.equal(result.reset,'reset');assert.equal(confirmations,count);
    }
    const swd=require('../swd');let swdCalls=0;
    swd.program=async cfg=>{swdCalls++;assert.equal(cfg.method,'swd');assert(!cfg.ircHz&&!cfg.eepromKiB&&cfg.resetPin==='keep');return {verified:512};};
    const swdResult=await send({action:'save',config:{...usb,method:'swd'}});await commands.flash(dir,createTask(noop));assert(!swdResult.error,swdResult.message);
    assert.equal(swdCalls,1);assert.equal(confirmations,count);
    permit=true;
    const external=current()+' ';fs.writeFileSync(config,external);
    assert((await send(req)).error);assert.equal(current(),external);
    panel.dispose();
  }
  assert.equal(blocked,2);assert.equal(burns.length,21);assert.equal(confirmations,17);
  console.log('PASS panel to UART, G12 saved USB/SWD retained until explicit UART save, G144 USB guarded, port swap, stale settings, one-shot reset. No hardware.');
})().catch(e=>{console.error(e);process.exitCode=1;});
