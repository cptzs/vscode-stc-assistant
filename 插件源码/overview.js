'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path'),{execFile}=require('node:child_process');
const project=require('./project'),flash=require('./flash'),ports=require('./ports'),{sha}=require('./distribution');
const stateKey=(dir,target)=>'stc.lastBuild.'+sha(project.key(dir)+'|'+target);
const quick=require('./quick'),isp=require('./isp-state');
const ispKey=(dir,target)=>'stc.ispHint.'+sha(project.key(dir)+'|'+target);
const faultKey=(dir,target)=>'stc.lastSWD.'+sha(project.key(dir)+'|'+target);
const {metrics}=require('./memory');
// Only enumerate the selected transport. The HID metadata query never opens a target session.
async function adapter(){
  const exe=path.join(__dirname,'Link1D.exe');
  if(sha(await fs.readFile(exe))!==require('./link').expected)throw Error('Link1D 工具校验失败');
  return new Promise((resolve,reject)=>{
    execFile(exe,['--list'],{cwd:__dirname,windowsHide:true,encoding:'utf8',timeout:4500,maxBuffer:32768},(error,text)=>{
      try{
        const item=JSON.parse(text.trim().split(/\r?\n/).at(-1));
        if(!error&&item.event==='link'&&item.id==='34BF:1005')return resolve({level:'ok',label:'Link1D 在位',detail:'尚未与芯片握手'});
        if(item.reason==='no-link1d')return resolve({level:'off',label:'未连接',detail:'未找到 STC-USB-Link1D'});
        if(item.reason==='multiple-link1d')return resolve({level:'warn',label:'多台仿真器',detail:'请只接一台 Link1D'});
        reject(Error('无法确认 Link1D 状态'));
      }catch{reject(Error('无法枚举 Link1D'));}
    });
  });
}
function presence(cfg,devices){
  if(devices.ispUnavailable)return {level:'warn',label:'ISP 不可用',
    detail:cfg.method==='uart'?'仅显示系统串口':'USB 未检测',hint:devices.ispUnavailable};
  if(cfg.method==='uart'){
    if(!cfg.port)return {level:'off',label:'未选择',detail:'点击选择串口'};
    const p=devices.ports.find(d=>d.port===cfg.port);
    if(!p)return {level:'off',label:'未连接',detail:cfg.port+' 当前未枚举到'};
    return {level:p.bluetooth?'warn':'ok',label:'串口在位',detail:p.name||p.type,hint:[p.type,p.usb,'仅枚举，未打开串口'].filter(Boolean).join(' · ')};
  }
  const list=devices.hid.filter(d=>!cfg.usbPath||d.path===cfg.usbPath);
  if(!list.length)return {level:'off',label:'未连接',detail:'未找到匹配的 USB Writer'};
  if(list.length>1)return {level:'warn',label:'请选择',detail:'检测到 '+list.length+' 台 USB Writer'};
  return {level:'ok',label:'USB 在位',detail:list[0].name,hint:'仅枚举 USB Writer，未与芯片握手'};
}
function connection(c){
  if(c.method==='uart')return {link:'串口 ISP',setting:(c.port||'未选串口')+' · 写入 '+c.baud+' bps'};
  if(c.method==='swd')return {link:'SWD',setting:'Link1D · '+c.swdKHz+' kHz · '+(c.swdMode==='diff'?'差分':'完整')};
  return {link:'USB ISP',setting:c.usbPath?'指定 USB Writer':'自动匹配唯一设备'};
}
function create(ctx,post,visible){
  let dir,config,info,closed=false,revision=0,timer,updateTimer,active,scanning=false,pending=false,checked=0,last='',reading=false;
  let callback,changing=false;
  const bindQuick=fn=>{callback=fn;};
  const live=new Map(),saved=new Map(),estimates=new Map();
  const show=()=>{
    if(closed||!visible())return;
    const report=info?.key&&(saved.get(info.key)||ctx.workspaceState.get(info.key));
    const same=active?.dir&&dir&&project.key(active.dir)===project.key(dir);
    const inSession=same&&active.debug;
    const device=inSession&&config?.method==='swd'?{level:'ok',label:'调试中',detail:'已连接目标 · '+info.target}:info?.device;
    const data={type:'overview',project:dir?info?.name||path.basename(dir):'',target:info?.target,
      config:config?connection(config):null,device,checked,scanning,reading,
      quick:config?quick.form(dir,config,info.devices):null,fault:info?.fault,lastIsp:info?.lastIsp,
      debugLink:inSession&&config?.method!=='swd',problem:info?.problem,
      latest:report||estimates.get(info?.key),diagnosis:dir?live.get(project.key(dir)):undefined};
    const serial=JSON.stringify(data);if(last===serial)return;last=serial;post(data);
  };
  function later(){
    clearTimeout(timer);
    if(!closed&&visible()&&dir&&config&&!active&&(config.method==='swd'||!isp.notice()))timer=setTimeout(()=>void scan(false),4800);
  }
  async function scan(manual){
    clearTimeout(timer);
    if(closed||!visible()||!config||!dir||!v.workspace.isTrusted)return;
    if(!manual&&config.method!=='swd'&&isp.notice())return;
    if(active||(!manual&&!v.window.state.focused)){later();return;}
    if(scanning){pending=true;return;}
    const id=revision,c=config;
    scanning=true;
    if(manual)show();
    try{
      const devices=c.method==='swd'?undefined:await ports.scan();
      const status=devices?presence(c,devices):await adapter();
      if(id===revision&&!closed&&!active){info.device=status;info.devices=devices;checked=Date.now();
        if(info.lastIsp===undefined&&c.method==='uart'&&!devices.ispUnavailable&&c.target.startsWith('STC32')){
          const sig=devices.ports.find(p=>p.port===c.port)?.signature;
          const legacy=ctx.workspaceState.get('stc.previous.'+sha(dir));
          if(sig&&legacy==='stc.settings23.download.'+sha(dir+JSON.stringify(c)+sig)){
            info.lastIsp={from:'串口 ISP'};
            void Promise.resolve(ctx.workspaceState.update(ispKey(dir,c.target),info.lastIsp)).catch(()=>{});
          }
        }}
    }catch(e){if(id===revision&&!closed&&!active)info.device={level:'warn',label:'检测失败',detail:e.message};}
    finally{
      scanning=false;show();
      if(pending){pending=false;void scan(true);}else later();
    }
  }
  async function read(){
    if(closed||!visible()||!dir||!v.workspace.isTrusted)return;
    const id=++revision,base=dir;
    reading=true;
    try{
      const {target,raw}=await project.config(base);if(id!==revision)return;
      const c=await flash.read(base,target);flash.validate(c,target,true);
      if(id!==revision)return;
      const same=config&&JSON.stringify(c)===JSON.stringify(config);
      const key=stateKey(base,target);
      info={target,key,name:raw.name,device:same?info.device:undefined,devices:same?info.devices:undefined,
        fault:ctx.workspaceState.get(faultKey(base,target)),lastIsp:ctx.workspaceState.get(ispKey(base,target))};
      config=c;if(!same)checked=0;
    }catch(e){
      if(id!==revision)return;
      config=undefined;info={problem:e.message};checked=0;
    }finally{if(id===revision)reading=false;}
    if(id===revision&&!closed){show();if(!active)void scan(true);}
  }
  function select(next,reload=false){
    if(closed)return;
    if(dir!==next){
      revision++;dir=next;config=info=undefined;checked=0;reading=!!dir;clearTimeout(timer);show();
    }else if(!reload)return;
    clearTimeout(updateTimer);
    if(dir&&visible())updateTimer=setTimeout(()=>void read(),60);
  }
  function visibility(){
    last='';clearTimeout(timer);
    if(!visible())return;
    show();if(dir)select(dir,true);
  }
  function record(base,result,published){
    if(closed||!result.memory)return;
    const key=stateKey(base,result.target);
    const row={rows:metrics(result.target,result.memory),time:Date.now(),bytes:result.bytes,published};
    if(published){
      saved.set(key,row);
      void Promise.resolve(ctx.workspaceState.update(key,row)).catch(()=>{});
    }else if(!ctx.workspaceState.get(key)&&!saved.has(key)){
      estimates.set(key,row);
      // Migrate from earlier versions using a byte-for-byte check, never by
      // assuming that an arbitrary existing image was built from the editor.
      if(result.hexDigest)void (async()=>{
        const file=path.join(base,'build',result.target+'.hex');
        const st=await fs.lstat(file);
        if(!st.isFile()||st.size>1024*1024||estimates.get(key)!==row)return;
        if(sha(await fs.readFile(file))!==result.hexDigest||estimates.get(key)!==row||closed)return;
        estimates.set(key,{...row,matched:true,time:st.mtimeMs});show();
      })().catch(()=>{});
    }
    show();
  }
  function diagnosis(base,detail){live.set(project.key(base),detail);show();}
  function operation(next){const was=active;active=next;show();if(next)clearTimeout(timer);else if(was)select(dir,true);}
  function downloaded(base,c,mode){
    if(!c.target.startsWith('STC32'))return;
    const key=ispKey(base,c.target),hint=c.method!=='swd'&&!mode?.startsWith('swd')?
      {time:Date.now(),from:c.method==='usb'?'USB ISP':'串口 ISP'}:null;
    if(dir&&info?.target===c.target&&project.key(dir)===project.key(base)){info.lastIsp=hint;show();}
    void Promise.resolve(ctx.workspaceState.update(key,hint)).catch(()=>{});
  }
  function swdResult(base,c,e,clearing=false){
    if(!e&&!clearing)downloaded(base,c);
    const key=faultKey(base,c.target);
    // Retain the latest diagnosis only, without device UIDs, paths or HEX contents.
    const fault=e?{time:Date.now(),khz:c.swdKHz,stage:String(e.stage||'SWD 连接或调试').slice(0,100),
      reason:/^[a-z0-9-]{1,48}$/.test(e.reason)?e.reason:'swd',
      detail:String(e.message||'操作失败').replace(/[a-f0-9]{16,}/ig,'…').replace(/[a-z]:[\\/][^\r\n]+/ig,'…').slice(0,320)}:undefined;
    if(dir&&info?.target===c.target&&project.key(dir)===project.key(base)){info.fault=fault;show();}
    void Promise.resolve(ctx.workspaceState.update(key,fault)).catch(()=>{});
  }
  function clearFault(){if(dir&&info?.fault)swdResult(dir,config,undefined,true);}
  async function action(name,m){
    if(!v.workspace.isTrusted||closed)return;
    if(['quickMode','quickChange','quickFlash'].includes(name)){
      const base=dir;
      if(changing)return;
      changing=true;let note='',error=false;
      try{
        if(active||!base||!config||!callback||m.token!==quick.fingerprint(base,config))
          throw Error('工程或任务已变化，请刷新。');
        note=await callback(base,config,m,info.devices);
      }catch(e){note=e.message;error=true;}
      finally{
        changing=false;
        if(!closed&&base===dir)await read();
        if(!closed)post({type:'quickReply',note:base===dir?note:'',error});
      }
      return;
    }
    if(name==='refresh'){if(!active)await read();}
    if(name==='settings'&&dir&&!active)await v.commands.executeCommand('stcAssistant.downloadMode',v.Uri.file(dir));
  }
  const sub=v.window.onDidChangeWindowState(e=>{if(e.focused&&Date.now()-checked>3000)void scan(false);});
  const changed=isp.onChange(()=>{if(config&&config.method!=='swd'&&!active)select(dir,true);});
  function dispose(){changed.dispose();closed=true;revision++;clearTimeout(timer);clearTimeout(updateTimer);sub.dispose();}
  return {select,record,visibility,diagnosis,operation,action,dispose,bindQuick,swdResult,clearFault,downloaded};
}
module.exports={create,metrics,presence,connection,adapter,stateKey};
