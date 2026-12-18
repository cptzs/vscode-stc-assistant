'use strict';
// No external tools are executed. Test both Node process creation failure paths.
const assert=require('node:assert/strict'),cp=require('node:child_process'),Module=require('node:module');
const {EventEmitter}=require('node:events');
async function run(mode){
  for(const f of ['../flash','../ports','../isp-state','../system-ports','../overview','../quick'])delete require.cache[require.resolve(f)];
  const oldSpawn=cp.spawn,oldExec=cp.execFile,oldLoad=Module._load;
  let attempts=0,reads=0,noRegistry=false;
  const table=['HKEY_LOCAL_MACHINE\\HARDWARE\\DEVICEMAP\\SERIALCOMM',
    '  \\Device\\BthModem0    REG_SZ    COM6','  \\Device\\Serial3   REG_SZ    COM3',
    '  \\Device\\USBSER1    REG_SZ    com4','    \\Device\\Serial2 REG_SZ COM5',
    '  \\Device\\Serial2   REG_SZ   COM5','    garbage REG_SZ COM0',
    '  \\Device\\Test    REG_SZ    COM99;test','  \\Device\\Fake REG_DWORD COM100'].join('\r\n');
  cp.spawn=(file,args)=>{
    ++attempts;
    assert.match(file,/newisp.exe$/i);
    assert.deepEqual(args,['list']);
    const error=Object.assign(new Error('spawn UNKNOWN'),{code:'UNKNOWN'});
    if(mode==='sync')throw error;
    const p=new EventEmitter();
    p.stdout=p.stderr=Object.assign(new EventEmitter(),{setEncoding(){}});
    setImmediate(()=>{p.emit('error',error);p.emit('close',-4094);});
    return p;
  };
  cp.execFile=(file,args,opt,cb)=>{
    ++reads;
    assert.match(file,/\\System32\\reg\.exe$/i);
    assert.deepEqual(args,['query','HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM']);
    assert.equal(opt.shell,false);
    setImmediate(()=>cb(noRegistry?new Error('blocked'):null,table));
  };
  Module._load=function(n,...a){return n==='vscode'?{workspace:{isTrusted:false}}:oldLoad.call(this,n,...a);};
  const state=require('../isp-state'),f=require('../flash'),p=require('../ports'),ui=require('../overview'),q=require('../quick');
  cp.spawn=oldSpawn;cp.execFile=oldExec;Module._load=oldLoad;
  if(mode==='manual')state.setPaused(true);
  const pair=await Promise.all([p.scan(),p.scan()]);
  assert.equal(reads,1);
  const dev=pair[0];
  assert.deepEqual(dev.ports.map(x=>x.port),['COM3','COM4','COM5','COM6']);
  assert(dev.ports.every(x=>x.systemOnly&&!x.signature));
  assert(dev.ports[3].bluetooth);
  assert.deepEqual(dev.hid,[]);
  assert.match(dev.ispUnavailable,mode==='manual'?/系统串口/:/UNKNOWN.*停止重试/);
  for(const method of ['uart','usb']){
    const cfg={...f.defaults('STC32F12K54'),method,port:'COM3'};
    assert.equal(ui.presence(cfg,dev).label,'ISP 不可用');
    assert.equal(ui.presence(cfg,dev).level,'warn');
    assert(q.form('lab',cfg,dev).ispUnavailable);
    if(method==='uart'){
      const form=q.form('lab',cfg,dev);
      assert.equal(q.changed('lab',cfg,{field:'port',token:form.token,value:'COM4'},dev).next.port,'COM4');
    }
  }
  assert.equal(q.form('lab',{...f.defaults('STC32F12K54'),method:'swd'},dev).ispUnavailable,undefined);
  for(let i=0;i<200;i++)await p.scan();
  await assert.rejects(p.forWrite(),{code:'STC_ISP_UNAVAILABLE'});
  for(const verb of ['inspect','burn','list'])await assert.rejects(f.invoke([verb]),{code:'STC_ISP_UNAVAILABLE'});
  noRegistry=true;
  const bad=await p.scan();
  assert.deepEqual(bad.ports,[]);assert.match(bad.ispUnavailable,/未能读取 Windows/);
  if(mode!=='manual'){state.setPaused(true);state.setPaused(false);assert(state.notice());}
  assert.equal(attempts,mode==='manual'?0:1);
  console.log('PASS',mode,'200 scans, ISP attempts',attempts,'COM3-6, no access to devices');
}
(async()=>{for(const type of ['sync','async','manual'])await run(type);})().catch(e=>{console.error(e);process.exitCode=1;});
