'use strict';
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const p=require('./project'),flash=require('./flash'),g=require('./generator');
async function context(dir){
  let target='',hz=0,note='',title=dir?path.basename(dir):'';
  if(dir)try{
    const stat=await fs.lstat(path.join(dir,'stc.json'));
    if(!stat.isFile()||stat.size>1024*1024)throw Error();
    const cfg=JSON.parse((await fs.readFile(path.join(dir,'stc.json'),'utf8')).replace(/^\uFEFF/,''));
    if(typeof cfg.target!=='string'||!Object.hasOwn(p.devices,cfg.target))throw Error();
    target=cfg.target;
    if(typeof cfg.name==='string'&&cfg.name.trim())title=cfg.name.trim().slice(0,100);
    try{
      const c=await flash.read(dir,target);
      flash.validateStored(c,target,true);
      hz=c.ircHz;
    }catch{note='下载参数无效，请自行核对时钟。';}
  }catch{note='无法读取工程型号，请检查当前工程的 stc.json。';}
  return {type:'project',project:title,target,hz,note,
    models:Object.entries(require('./chips.json')).map(([id,c])=>({id,hz:c.hz}))};
}
const tools=require('./peripherals')(require('./peripheral-base'),require('./oled-font.json'),g);
const zip=require('./module-zip');
function attach(ctx,register,current,onDidSelectProject){
  let panel,last,serial=0,epoch=0,identity=0,lastDir,pending;
  const send=(win,message)=>{if(panel===win)void win.webview.postMessage(message).then(undefined,()=>{});};
  const keyFor=(dir,info)=>JSON.stringify([dir,info.project,info.target,info.hz,info.note]);
  async function refresh(win,force){
    if(!win||win!==panel)return;
    const id=++serial,dir=current(),info=await context(dir);
    if(id!==serial||panel!==win)return;
    if(current()!==dir)return refresh(win,true);
    const key=keyFor(dir,info);
    if(force||last!==key){
      if(lastDir!==dir){lastDir=dir;identity++;}
      last=key;
      send(win,{...info,identity,epoch:++epoch});
    }
  }
  function schedule(){
    if(!panel)return;
    clearTimeout(pending);
    pending=setTimeout(()=>{void refresh(panel,false);},95);
  }
  if(onDidSelectProject)ctx.subscriptions.push(onDidSelectProject(schedule));
  if(v.workspace.createFileSystemWatcher){
    const watcher=v.workspace.createFileSystemWatcher('**/{stc.json,stc.download.json}');
    ctx.subscriptions.push(watcher,watcher.onDidChange(schedule),watcher.onDidCreate(schedule),watcher.onDidDelete(schedule));
  }
  if(v.workspace.onDidChangeWorkspaceFolders)ctx.subscriptions.push(v.workspace.onDidChangeWorkspaceFolders(schedule));
  register('generateCode',async()=>{
    if(panel){panel.reveal();return refresh(panel,false);}
    const win=panel=v.window.createWebviewPanel('stcAssistant.generator','代码生成',v.ViewColumn.Active,
      {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[],enableCommandUris:false});
    const receiver=win.webview.onDidReceiveMessage(async m=>{
      if(!m||win!==panel||!v.workspace.isTrusted)return;
      if(m.action==='ready'||m.action==='project')return refresh(win,true);
      if(!win.visible||!(m.action==='export'||(m.action==='copy'&&['code','call','compat'].includes(m.part))))return;
      const dir=current();
      async function stillCurrent(){
        const info=await context(dir);
        if(win!==panel||!win.visible||!v.workspace.isTrusted)return false;
        if(!dir||current()!==dir||!info.target||m.input?.target!==info.target||m.epoch!==epoch||last!==keyFor(dir,info)){
          await refresh(win,true);
          send(win,{type:'failed',message:'工程已变化，请核对型号和参数后再操作。'});
          return false;
        }
        return true;
      }
      try{
        if(!await stillCurrent())return;
        const r=tools.generate(m.input);
        if(m.action==='copy'){
          const text=m.part==='compat'?g.compat.header:r[m.part];
          if(typeof text!=='string'||(m.part==='compat'&&!r.headers.includes(g.compat.file)))throw Error();
          await v.env.clipboard.writeText(text);
          send(win,{type:'copied',part:m.part});
          return;
        }
        if(!r.files||!/^[a-z0-9_]+$/i.test(r.file))throw Error();
        const file=await v.window.showSaveDialog({title:'导出模块和 main.c 示例',filters:{'ZIP 压缩包':['zip']},
          defaultUri:v.Uri.file(path.join(dir,r.file+'-'+m.input.target+'.zip'))});
        if(!file||!await stillCurrent())return;
        if(file.scheme!=='file'||!file.fsPath.toLowerCase().endsWith('.zip'))throw Error();
        await v.workspace.fs.writeFile(file,zip(r.files));
        send(win,{type:'exported'});
      }catch{
        send(win,{type:'failed',message:m.action==='export'?'导出失败，请检查保存位置和参数。':'复制失败，请检查参数或选择预览中的代码。'});
      }
    });
    const view=win.onDidChangeViewState?.(()=>{if(win.visible)schedule();});
    win.onDidDispose(()=>{receiver.dispose();view?.dispose();if(panel===win){clearTimeout(pending);last=undefined;panel=undefined;}});
    win.webview.html=require('./generator-panel').html();
  },false);
  ctx.subscriptions.push({dispose(){clearTimeout(pending);panel?.dispose();}});
}
module.exports={context,attach};
