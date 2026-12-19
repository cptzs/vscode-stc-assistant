'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path');
const flash=require('./flash'),hw=require('./hardware'),layout=require('./layout'),ports=require('./ports');
const project=require('./project'),{sha}=require('./distribution');
const pins=['P3.0 / P3.1','P3.6 / P3.7','P1.6 / P1.7','P4.3 / P4.4'];
const usbGuide='断电后接 MCU 原生 USB 数据口，按板卡说明拉低 P3.2 再上电，刷新查找 USB Writer。';
const swdGuide=i=>'断电后将 Link1D 接至 '+pins[i]+' 并共地，重新上电后点「读取硬件参数」验证。';
// The UART link is used once to write a single target mode. Never infer a
// chip's boot state from the selected project method or persist the request.
function plan(c,choice,saved=c){
  if(!layout.supported(c.target)||c.method!=='uart'||saved.target!==c.target)
    throw Error('只可通过串口为三款 STC32 修改下载模式。');
  const method=choice?.mode,swd=method==='swd',usb=method==='usb';
  if(!['uart','usb','swd'].includes(method)||!Object.hasOwn(choice,'mode')||
    Object.keys(choice).some(k=>k!=='mode'&&!(swd&&k==='pins')))
    throw Error('请只选择一种下载模式。');
  const i=choice.pins;
  if(swd&&(!Number.isInteger(i)||i<0||i>=pins.length))throw Error('请核对 SWD 引脚组。');
  const mode=swd?'swd'+i:method;
  const name=swd?'SWD':usb?'USB ISP':'串口 ISP';
  const summary='写入后使用 '+name+(swd?'  ·  '+pins[i]+'，不启用 USB ISP':usb?'，退出 SWD 仿真':'，关闭 USB ISP 和 SWD 仿真');
  const next=(swd?swdGuide(i):usb?usbGuide:'重新上电后通过串口 ISP 下载。')+
    (usb&&!hw.usbFrequency(c.ircHz)?'本次串口可设置此频率。以后使用 USB 下载需选择 USB 支持的主频。':'');
  const after={...saved,method,ircHz:0,eepromKiB:0,resetPin:'keep',usbPath:''};
  if(method==='uart')Object.assign(after,{port:c.port,baud:c.baud});
  if(swd)after.swdReserveKiB=Math.max(saved.swdReserveKiB||0,c.eepromKiB);
  flash.validate(after,c.target,true);
  if(swd)layout.bounds(c.target,after.swdReserveKiB*1024);
  return {mode,name,summary,next,after};
}
function validated(target,draft,init=false){
  if(!draft||draft.target!==target||init&&draft.method!=='uart')throw Error('工程型号或串口设置已变化。');
  const c={...flash.defaults(target),...draft};
  if(init)Object.assign(c,{ircHz:0,eepromKiB:0,resetPin:'keep'});
  if(c.method==='swd'){
    hw.verify(c);
    c.swdReserveKiB=Math.max(c.swdReserveKiB,c.eepromKiB);
    Object.assign(c,{ircHz:0,eepromKiB:0,resetPin:'keep'});
  }
  flash.validate(c,target,true);
  if(c.method==='swd')layout.bounds(target,c.swdReserveKiB*1024);
  return c;
}
async function fingerprint(dest){
  const st=await fs.lstat(dest).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!st)return '';
  if(!st.isFile()||st.nlink!==1||st.size>8192)throw Error('下载设置需为不超过 8 KiB 的普通文件。');
  return sha(await fs.readFile(dest));
}
function create(ctx,out,ui,refresh,download){
  const panels=new Map(),writing=new Set();
  const quick=require('./quick');
  let pending;
  async function commit(dest,c,stamp){
    if(writing.has(dest))throw Error('设置正在保存，请稍后再试。');
    writing.add(dest);
    try{
      const data=JSON.stringify(c,null,2)+'\n';
      if(await fingerprint(dest)!==stamp)throw Error('下载设置已更改，请刷新后重试。');
      await fs.writeFile(dest,data,{encoding:'utf8',flag:stamp?'w':'wx'});
      return sha(data);
    }finally{writing.delete(dest);}
  }
  async function onQuick(dir,c,m,devices){
    const dest=path.join(dir,flash.file),target=c.target;
    if(ui.busy()||!v.workspace.isTrusted||!v.workspace.getWorkspaceFolder(v.Uri.file(dir)))throw Error('请在可信工程空闲时操作。');
    if(quick.fingerprint(dir,c)!==m.token)throw Error('当前工程已变化。');
    const stamp=await fingerprint(dest);
    const check=async()=>{
      if(!v.workspace.isTrusted||!v.workspace.getWorkspaceFolder(v.Uri.file(dir))||(await project.config(dir)).target!==target||
          v.workspace.textDocuments.some(d=>d.isDirty&&[dest,path.join(dir,'stc.json')].some(p=>project.key(d.fileName)===project.key(p)))||
          quick.fingerprint(dir,await flash.read(dir,target))!==m.token||await fingerprint(dest)!==stamp)
        throw Error('工程或下载设置已变动，请保存后刷新。');
    };
    await check();
    if(m.action==='quickMode'){
      if(!layout.supported(target))throw Error('该型号只支持串口。');
      return open(dir,'init');
    }
    if(m.action==='quickFlash'){
      if(c.method!=='swd')require('./isp-state').check();
      const signature=c.method==='uart'&&devices?.ports.find(p=>p.port===c.port)?.signature;
      if(c.method==='uart'&&!signature)throw Error('请选择已连接的串口。');
      const r=await ui.run('flash',dir,step=>download(dir,step,{config:{...c},signature,check}));
      return r?'下载完成':'请查看下方任务消息';
    }
    if(m.action!=='quickChange')throw Error('不支持的操作。');
    const {next,note}=quick.changed(dir,c,m,devices),value=validated(target,next);
    if(ui.busy())throw Error('当前任务正在运行。');
    const updated=await commit(dest,value,stamp);
    panels.get(project.key(dir))?.sync(stamp,updated,value);
    refresh();
    return note||'已保存到工程';
  }
  out.bindQuick?.(async(...args)=>{
    if(pending)throw Error('请等待当前操作结束。');
    if(args[2].action!=='quickChange')return onQuick(...args);
    pending=onQuick(...args);
    try{return await pending;}finally{pending=undefined;}
  });
  ctx.subscriptions.push({dispose(){for(const record of [...panels.values()])record.panel.dispose();}});
  async function diagnostics(action){await open(undefined,action);}
  async function open(dir,focus=''){
    if(!v.workspace.isTrusted)return;
    const diag=!dir,key=diag?'diagnostics':project.key(dir),old=panels.get(key);
    if(old){
      old.panel.reveal();
      await old.send({type:'focus',focus});return;
    }
    const target=diag?'STC32F12K54':(await project.config(dir)).target;
    const dest=dir&&path.join(dir,flash.file);
    let stamp=diag?'':await fingerprint(dest),saved=flash.defaults(target),notice='';
    if(dir)try{saved=validated(target,await flash.read(dir,target));}
    catch(e){
      const a=await v.window.showWarningMessage('下载设置无法读取，需要从默认设置开始？',
        {modal:true,detail:e.message+' 保存时会覆盖原下载配置。'},'使用默认设置');
      if(!a)return;
      notice='原设置异常，当前使用默认值。保存将覆盖原配置。';
    }
    if(panels.has(key)){panels.get(key).panel.reveal();return;}
    const panel=v.window.createWebviewPanel('stcAssistant.downloadSettings',diag?'Link1D 检测':'下载模式 · '+path.basename(dir),
      v.ViewColumn.Active,{enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[],enableCommandUris:false});
    let closed=false,busy=false,scanning=false,taskId,external;
    const send=value=>closed?Promise.resolve(false):panel.webview.postMessage(value);
    panels.set(key,{panel,send,sync(before,after,c){
      if(closed||busy||stamp!==before)return;
      external={stamp:after,config:c};void send({type:'external',config:c,stamp:after});
    }});
    const ispChanged=require('./isp-state').onChange(()=>{if(!closed&&!scanning)void scan();});
    const disposed=panel.onDidDispose(()=>{ispChanged.dispose();closed=true;panels.delete(key);listener.dispose();disposed.dispose();});
    const check=async()=>{
      if(closed||!v.workspace.isTrusted)throw Error('面板已关闭或当前文件夹未受信任。');
      if(diag)return;
      if(!v.workspace.getWorkspaceFolder(v.Uri.file(dir))||(await project.config(dir)).target!==target)
        throw Error('工程或型号已变更，请重新打开面板。');
      if(v.workspace.textDocuments.some(d=>d.isDirty&&[dest,path.join(dir,'stc.json')].some(p=>project.key(d.fileName)===project.key(p))))
        throw Error('请先保存工程与下载配置文件，再重新载入面板。');
      if(await fingerprint(dest)!==stamp)throw Error('磁盘上的下载设置已变化，请点「重新载入」后再操作。');
    };
    async function save(c){
      await check();
      flash.validate(c,target,true);
      if(!stamp||JSON.stringify(c)!==JSON.stringify(saved)||notice){
        stamp=await commit(dest,c,stamp);saved={...c};notice='';external=undefined;
        out.appendLine(path.basename(dir)+'  ·  已保存 '+flash.file+'\n'+flash.description(saved));refresh();
      }
      await send({type:'saved',config:saved});
    }
    async function scan(){
      if(diag||scanning||closed)return;
      scanning=true;
      try{await send({type:'devices',...await ports.scan()});}
      catch(e){await send({type:'devices',error:e.message});}
      finally{scanning=false;}
    }
    async function run(name,fn){
      if(ui.busy())throw Error('请先结束当前 STC 任务。');
      const work=ui.run(name,dir,fn);
      taskId=ui.state()?.id;
      if(taskId)await send({type:'running'});
      try{return await work;}finally{taskId=undefined;}
    }
    async function processMessage(m){
      if(!m||typeof m.action!=='string'||closed||!v.workspace.isTrusted)return;
      const action=m.action;
      if(action==='ready'){
        await send({type:'init',target,focus,diag,project:dir&&path.basename(dir),saved,notice,
          chip:hw.limit(target),usbHz:hw.limit(target).hz.filter(hw.usbFrequency),speeds:layout.speeds,pins,models:Object.keys(require('./chips.json')).filter(layout.supported),
          usbGuide,swds:pins.map((_,i)=>swdGuide(i))});
        return scan();
      }
      if(action==='synced'&&external&&external.stamp===m.stamp&&!busy){
        stamp=external.stamp;saved=external.config;external=undefined;notice='';return;
      }
      if(action==='log')return v.commands.executeCommand('stcAssistant.log');
      if(action==='stop'){if(taskId)await v.commands.executeCommand('stcAssistant.stop',taskId);return;}
      if(busy)return;
      if(action==='scan')return scan();
      busy=true;let message='',error=false;
      try{
        if(ui.busy())throw Error('请先结束当前 STC 任务。');
        if(action==='reload'){
          panel.dispose();await open(dir,focus);return;
        }
        await check();
        if(action==='probe'||action==='inspect'){
          const t=diag?m.target:target,khz=m.khz;
          if(!layout.supported(t)||!layout.speeds.includes(khz))throw Error('请选择受支持的型号和速度。');
          const label=action==='probe'?'识别芯片':'读取 '+t+' 硬件参数';
          if(!await v.window.showWarningMessage(label+'？',{modal:true,detail:'Link1D · '+khz+' kHz。可能复位或暂停目标，请关闭其他仿真会话。不会写入程序或选项。'},'开始检测')){message='已取消';return;}
          await check();
          const r=await run(action==='probe'?'probeBoard':'inspectBoard',step=>action==='probe'?
            require('./link').show(v,out,step,khz):require('./swd').inspect(v,out,step,t,khz));
          message=r?(r.model||t)+' · '+r.id+' · '+khz+' kHz，已断开。详细信息见 STC 消息。':'未完成检测，请查看 STC 消息。';
          error=!r;return;
        }
        if(diag)throw Error('此页仅支持检测。');
        if(!['prepare','save','debug'].includes(action))throw Error('未识别的操作。');
        const c=validated(target,m.config,action==='prepare');
        if(action==='save'){await save(c);message='已保存工程设置，未写入芯片。';return;}
        if(action==='debug'){
          if(c.method!=='swd')throw Error('请先选择 SWD。');
          await save(c);
          const r=await v.commands.executeCommand('stcAssistant.linkDebug',v.Uri.file(dir));
          message=r?'已开始源码调试，可按 Shift+F5 停止。':'调试未启动，请查看 STC 消息。';return;
        }
        if(c.method!=='swd')require('./isp-state').check();
        const init=plan(c,m.choice,saved);
        if(!c.port||!m.signature)throw Error('请确认本次配置串口已连接并刷新列表。');
        const r=await run('provision',step=>download(dir,step,{config:{...c},init,signature:m.signature,check}));
        if(!r){error=true;message='未完成初始化，请查看 STC 消息。';return;}
        try{await save(init.after);}
        catch(e){throw Error('芯片已报告写入成功，但工程切换未完成。'+e.message+' '+init.next);}
        message=c.port+' 写入已获应答。工程已切换到 '+init.name+'。'+init.next;
        out.info(message);await scan();
      }catch(e){error=true;message=e.message||String(e);}
      finally{busy=false;await send({type:'done',message,error});}
    }
    const listener=panel.webview.onDidReceiveMessage(m=>void processMessage(m).catch(e=>out.info(e.message)));
    panel.webview.html=require('./settings-panel').html();
  }
  return {open,diagnostics,wait:()=>pending};
}
module.exports={create,plan,validated,pins};

