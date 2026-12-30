'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path');
const forms=require('./formats'),p=require('./project'),f=require('./flash'),layout=require('./layout');
const offline=require('./offline');
const {window,workspace,commands,Uri}=v;
async function empty(title='选择或创建空文件夹，导入时会复制文件'){
  const result=await window.showOpenDialog({title,canSelectFolders:true,canSelectFiles:false,canSelectMany:false});
  return result?.[0];
}
async function newProject(out,ui,ctx){
  const target=await window.showQuickPick([...Object.keys(p.devices)],{title:'选择目标芯片'});
  if(!target)return;

  if(p.devices[target].compatible)out.info('F12K54 使用 251 兼容编译，限定 54 KiB ROM、4 KiB xdata、4 KiB edata。支持 Link1D 本地 SWD 下载与指令调试，也可选择串口或 USB ISP。');
  const layout=await window.showQuickPick([
    {id:'ide',label:'STC IDE',description:p.devices[target]?.compatible?'按 v3 结构本地使用，网页版暂不支持编译此型号':'生成官方 v3 工程包和空循环 main.c'},
    {id:'aicube',label:'AiCube 源码目录',description:'Sources / inc / lib，图形配置由 AiCube 生成'},
    {id:'modular',label:'分模块工程',description:'src / include / drivers'}],{title:'选择工程结构 · 仅生成器件头文件引用与空循环'});
  if(!layout)return;
  const dest=await empty('选择或创建空文件夹，完成后在当前窗口打开');if(!dest)return;
  await forms.create(dest.fsPath,target,layout.id);
  // Reusing the window restarts the extension host. Never interrupt a running task.
  if(ui.busy())return out.info('工程已创建，当前任务正在运行。结束后请打开 '+dest.fsPath);
  await commands.executeCommand('vscode.openFolder',dest,{forceReuseWindow:true});
}
async function importProject(out,ui,ctx){
  const kind=await window.showQuickPick(['STC IDE 工程包','AiCube 文件夹','AiCube 工程文件'],{title:'导入一份可独立编辑的工程副本'});
  if(!kind)return;

  const folder=kind.endsWith('文件夹'),web=kind.startsWith('STC');
  const choice=await window.showOpenDialog({title:kind,canSelectFiles:!folder,canSelectFolders:folder,canSelectMany:false,
    filters:folder?undefined:web?{'STC IDE 工程包':['json']}:{'AiCube 工程':['aic','uvproj','uvprojx']}});
  if(!choice?.length)return;
  const entry=choice[0].fsPath;
  let files,notes=[];
  if(web)files=forms.fromWeb(JSON.parse(await forms.read(entry)));
  else{
    const info=await forms.cubeInfo(entry);
    if(info.unsupported)throw Error('原工程为 '+info.raw+'，请勿直接替换不兼容的芯片。');
    const target=info.chip||await window.showQuickPick(Object.keys(p.devices).filter(n=>!info.raw||n.startsWith(info.raw.split(/[ -]/)[0].toUpperCase())),{title:'请确认原工程的具体芯片型号'});
    if(!target)return;
    ({files,notes}=await forms.fromCube(entry,target));
  }
  const dest=await empty();if(!dest)return;
  await forms.saveAs(dest.fsPath,files);
  if(notes.length)await window.showWarningMessage('工程含未链接的库或汇编文件，请先看“导入提示.txt”。',{modal:true},'打开工程');
  await commands.executeCommand('vscode.openFolder',dest,{forceNewWindow:true});
}
const ports=require('./ports');
function attach(ctx,out,register,compile,ui,refresh,serial,selectedTarget=()=>undefined){
  let downloading=false,syncing;
  const base=ctx.globalStorageUri.fsPath;
  const home=path.join(base,'include');
  const options=()=>workspace.getConfiguration('stcAssistant');
  const runSync=async(manual=false)=>{
    if(syncing)return syncing;
    if(!manual&&(!options().get('autoHeaders',true)))return;
    syncing=(async()=>{
      try{
        const version=await offline.headers(base);
        out.appendLine('已校验并部署 STC芯片头文件库  '+version+'  '+home);
        if(manual)out.info('STC芯片头文件库已就绪，可在 include 行按 F12 查看。');
        return version;
      }catch(e){out.appendLine('参考头文件同步失败，本地编译可继续使用内置定义。'+e.message);if(manual){out.info(e.message);await commands.executeCommand('stcAssistant.resources');}}
    })();
    try{return await syncing;}finally{syncing=null;}
  };
  register('newProject',()=>newProject(out,ui,ctx),false);
  register('import',()=>importProject(out,ui,ctx),false);
  register('headers',()=>runSync(true),false);
  register('devices',async(_,step)=>require('./stc-device-view').list(out,step,await selectedTarget()),false);
  require('./debug').attach(ctx,out,register,compile);
  const settings=require('./settings').create(ctx,out,ui,refresh,download,selectedTarget);
  register('linkInfo',()=>settings.diagnostics('inspect'),false);
  register('identify',()=>settings.diagnostics('probe'),false);
  register('downloadMode',dir=>settings.open(dir));
  async function download(dir,step,request){
    if(downloading)throw Error('有一个下载任务正在进行。');
    downloading=true;
    try{
      await settings.wait?.();
      const target=(await p.config(dir)).target;
      const init=request?.init;
      const c=request?.config||await f.read(dir,target);
      const check=async()=>{
        if(request)return request.check();
        if(workspace.textDocuments.some(d=>d.isDirty&&p.key(d.fileName)===p.key(path.join(dir,f.file)))||
           JSON.stringify(await f.read(dir,target))!==initial)throw Error('编译过程中下载设置已变动，已停止。');
      };
      const initial=JSON.stringify(c);
      if(c.method==='uart'&&!c.port){
        if(!request){await settings.open(dir,'uart');out.info('请先选择串口并保存工程模式，再点击下载。');return;}
        throw Error('请先在面板选择串口。');
      }
      f.validate(c,target);
      f.assertWritable(target,c.method,init?.mode);
      if(c.method!=='swd')require('./isp-state').check();
      if(workspace.textDocuments.some(d=>d.isDirty&&p.key(d.fileName)===p.key(path.join(dir,f.file))))throw Error('请先保存下载参数。');
      let device;
      if(c.method==='uart'){
        step('检查 '+c.port+' 是否已连接');
        device=(await ports.forWrite(step,target)).ports.find(p=>p.port===c.port);
        if(!device){
          if(!request)await settings.open(dir,'uart');
          throw Error(c.port+' 未连接。请插入设备并刷新。');
        }
        if(request?.signature && request.signature!==device.signature)throw Error('串口设备发生变化，请刷新设备列表。');
        out.appendLine(c.port+'  '+device.type+'  '+device.name+'  '+device.usb);
      }
      const swd=c.method==='swd';
      let detail;
      if(c.method==='usb'){
        const devices=(await ports.forWrite(step,target)).hid;
        const matches=c.usbPath?devices.filter(d=>d.path===c.usbPath):devices;
        if(matches.length!==1)throw Error('请连接唯一的 USB Writer 或在面板中明确选择设备，按板卡说明重新上电。');
        c.usbPath=matches[0].path;
      }
      const extra=swd?layout.swdEvidence(target)+'\n':
        target==='STC32G144K246'?'仅适用于未划分用户系统区的开发板，将使用原厂默认系统区设置。\n':'';
      if(init)out.appendLine('本次配置串口  '+c.port+'  ·  '+c.baud+' bps\n'+init.summary+'\n'+init.next);
      if(init){
        step('等待确认写入下载模式');
        const confirm='通过 '+c.port+' 写入并切换至 '+init.name;
        const ok=await window.showWarningMessage('将 '+target+' 的下载模式改为 '+init.name+'？',
          {modal:true,detail:dir+'\n本次配置连接  '+f.description(c)+'\n'+extra+
            (device?.bluetooth?'蓝牙虚拟串口，请核对后继续。\n':'')+
            '将覆盖程序并写入下载模式。主频、复位脚和 EEPROM 分区沿用芯片值，请先备份。\n'+init.summary+'\n'+init.next},confirm);
        if(ok!==confirm)return;
      }else{
        if(extra)out.appendLine(extra.trim());
        if(!swd&&layout.supported(target))out.appendLine('普通 ISP 写入会退出 SWD 仿真。');
      }
      await check();
      step.check();
      const result=await compile(dir,step);
      step.check();
      if(!result?.hex||!result.snap)throw Error('本次没有生成 HEX，停止下载。');
      const hex=result.firmware;
      if(result.target!==target||typeof hex!=='string'||(await fs.readFile(result.hex,'utf8'))!==hex)throw Error('编译目标或固件已变化。');
      const top=!swd?f.preflight(hex,c,target):null;
      out.appendLine('\n'+f.description(c)+(swd?'':( '\nHEX 末地址 0x'+(top-1).toString(16).toUpperCase())));
      if(!swd){
        if(device){
          step('再次核对 '+c.port);
          const current=(await ports.forWrite(step,target)).ports.find(x=>x.port===c.port);
          step.check();
          if(current?.signature!==device.signature)throw Error('串口已断开或设备类型发生变化，请重新选择。');
        }
        if(c.method==='usb'&&!(await ports.forWrite(step,target)).hid.some(d=>d.path===c.usbPath))throw Error('指定 USB Writer 已断开。');
        await check();
        step.check();
        if(c.method==='uart'&&serial){
          const released=await serial.releaseForDownload(c.port,step);
          if(released){
            step.check();
            const after=(await ports.forWrite(step,target)).ports.find(x=>x.port===c.port);
            if(after?.signature!==device.signature)throw Error('串口释放后设备已变动，请重新选择。');
            await check();
          }
        }
        step.check();
        await f.local(base,c,hex,s=>out.append(s),false,step,init?.mode);
        out.downloaded?.(dir,c,init?.mode);
      }else{
        const swdTool=require('./swd');
        const reserve=result.snap.config.raw?.ide?.eepromSize??0;
          await check();step.check();
          try{
            detail=await swdTool.program(c,hex,step,s=>out.appendLine(s),reserve);
            out.swdResult?.(dir,c);
          }catch(e){
            if(e.code!=='MCU_STOP')out.swdResult?.(dir,c,e);
            throw e;
          }
      }
      step.check();
      const msg=init?c.port+' → '+init.name+'，串口已确认程序和选项写入。'+init.next:
        swd?'SWD 重连读回 '+detail.verified+' B 一致，CPU 报告运行。':'下载接口报告成功，请核对板上运行结果。';
      out.appendLine(msg);out.summary(msg);
      return {method:c.method,target,bytes:result.bytes,...(detail?{swd:detail}:{})};
    }finally{downloading=false;}
  }
  register('flash',(dir,step)=>download(dir,step));
  return runSync;
}
module.exports={attach};
