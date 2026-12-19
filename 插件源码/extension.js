'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path');
const {window,workspace,commands,Uri}=v;
const project=require('./project'),compiler=require('./compiler');
const language=require('./language'),manager=require('./management');
async function locate(uri){
  if(!uri || uri.scheme!=='file'||!workspace.isTrusted)return;
  const root=workspace.getWorkspaceFolder(uri);
  if(!root)return;
  const dir=(await fs.stat(uri.fsPath).catch(()=>null))?.isDirectory()?uri.fsPath:path.dirname(uri.fsPath);
  return project.rootOf(dir,root.uri.fsPath);
}
async function save(dir,step){
  const list=[];
  for(const doc of workspace.textDocuments){
    if(!doc.isDirty||!/\.[ch]$|[\\/]stc\.json$/i.test(doc.fileName))continue;
    if(await locate(doc.uri)===dir)list.push(doc);
  }
  for(const doc of list){step?.check();if(!await doc.save())throw Error('保存失败  '+doc.fileName);}
}
async function activate(ctx){
  const upgrade=require('./upgrade');
  if(v.extensions.getExtension(upgrade.legacyId)){
    void window.showWarningMessage('检测到旧版 STC助手。请先禁用 2.17.x 或更早版本并重新加载窗口，再使用新版。');
    return;
  }
  const isp=require('./isp-state');
  const syncIsp=()=>isp.setPaused(upgrade.options(workspace).get('systemPortsOnly')===true);
  syncIsp();
  ctx.subscriptions.push(workspace.onDidChangeConfiguration(e=>{
    if(e.affectsConfiguration('stcAssistant.systemPortsOnly')||e.affectsConfiguration('stcClass.systemPortsOnly'))syncIsp();
  }));
  const output=require('./messages').create(ctx);
  if(workspace.isTrusted){
    try{
      const count=await upgrade.migrate(ctx.globalStorageUri);
      if(count)output.appendLine('已从旧版校验并复制 '+count+' 个本地资源文件。');
    }catch(err){output.appendLine('迁移未完成，请检查官方资源。'+(err.code||''));}
  }
  const ui=require('./display').display(ctx,output);
  const status=window.createStatusBarItem(v.StatusBarAlignment.Left,65);
  status.text='$(tools) STC助手  F7';status.command='stcAssistant.build';status.tooltip='保存当前工程并编译 HEX';
  ctx.subscriptions.push(status);
  let dirs=[],refresh=()=>{},disposed=false,rescanTimer,activeToken=0;
  const tools=require('./toolchain').create(ctx,output,()=>refresh());
  const support=language.attach(ctx,tools,output,locate);
  const resources=require('./resource-panel').attach(ctx,tools,ui,output,()=>{
    support.resourcesChanged();refresh();
  },()=>refresh());
  const toolbar=require('./toolbar').attach(ctx,tools,()=>dirs,output,ui,resources);
  ui.onChange(toolbar.update);
  let files=()=>{};
  refresh=()=>{if(!disposed){files();toolbar.update();}};
  async function active(editorChanged=false){
    const token=++activeToken;
    const uri=window.activeTextEditor?.document.uri;
    const dir=await locate(uri);
    if(disposed||token!==activeToken)return;
    if(dir&&(editorChanged||!toolbar.current()))toolbar.select(dir);
    const ok=!!dir&&/\.[ch]$|[\\/]stc\.json$/i.test(uri.fsPath);
    await commands.executeCommand('setContext','stcAssistant.active',ok);
    const canDebug=ok&&await project.config(dir).then(c=>require('./layout').supported(c.target),()=>false);
    if(disposed||token!==activeToken)return;
    await commands.executeCommand('setContext','stcAssistant.canDebug',canDebug);
    if(ok)status.show();else status.hide();
    if(token===activeToken&&!disposed)await ui.view(ok?dir:undefined);
  }
  async function scan(){
    if(!workspace.isTrusted||disposed)return;
    const matches=await workspace.findFiles('**/stc.json','{**/node_modules/**,**/.git/**,**/build/**,**/out/**}');
    if(disposed)return;
    dirs=[...new Set(matches.filter(u=>u.scheme==='file').map(u=>path.dirname(u.fsPath)))].sort();
    refresh();output.select(toolbar.current(),true);
    await commands.executeCommand('setContext','stcAssistant.hasProject',dirs.length>0);
    await active();
    if(dirs.length){
      support.backend();
      await tools.start();
      if(!disposed&&tools.status.current)await syncHeaders();
      if(!disposed)support.recheck();
    }
    // Empty windows can set up before creating a project. Leave unrelated
    // workspaces alone until the user explicitly opens the STC toolbar.
    if(!disposed&&(dirs.length||!workspace.workspaceFolders?.length))
      void resources.suggest().catch(e=>output.appendLine(e.message));
  }
  function update(){
    clearTimeout(rescanTimer);
    rescanTimer=setTimeout(()=>scan().catch(e=>output.appendLine(e.message)),300);
  }
  // First launch may be in Restricted Mode. Resume the normal project scan only after trust is granted.
  ctx.subscriptions.push(workspace.onDidGrantWorkspaceTrust(update));
  const downloadWatcher=workspace.createFileSystemWatcher('**/stc.download.json');
  const outputs=workspace.createFileSystemWatcher('**/build/{*.hex,*.lib,stc.debug.json}');
  ctx.subscriptions.push(outputs,outputs.onDidCreate(files),outputs.onDidDelete(files));
  ctx.subscriptions.push(isp.onChange(()=>{if(!disposed)toolbar.update();}));
  const downloadChanged=()=>{refresh();output.select(toolbar.current(),true);void active();};
  ctx.subscriptions.push(downloadWatcher,downloadWatcher.onDidChange(downloadChanged),downloadWatcher.onDidCreate(downloadChanged),downloadWatcher.onDidDelete(downloadChanged));
  const watcher=workspace.createFileSystemWatcher('**/{stc.json,*.[cChH],*.[lL][iI][bB]}');
  ctx.subscriptions.push(watcher,watcher.onDidCreate(update),watcher.onDidDelete(update),
    watcher.onDidChange(u=>{if(path.basename(u.fsPath)==='stc.json')update();}),
    workspace.onDidChangeWorkspaceFolders(update),window.onDidChangeActiveTextEditor(()=>active(true)),
    {dispose(){disposed=true;clearTimeout(rescanTimer);}});
  async function choose(arg){
    const uri=arg?.uri??arg?.resourceUri??arg??window.activeTextEditor?.document.uri;
    const dir=await locate(uri);
    if(dir)return dir;
    if(!dirs.length){await scan();if(!dirs.length)throw Error('请打开含 stc.json 的工程文件夹，或运行“STC助手：新建工程”。');}
    if(dirs.length===1)return dirs[0];
    return window.showQuickPick(dirs,{title:'选择 STC 工程'});
  }
  function register(name,handler,needProject=true){
    ctx.subscriptions.push(commands.registerCommand('stcAssistant.'+name,async(arg,...args)=>{
      if(!workspace.isTrusted)return;
      try{
        const dir=name==='manage'&&!arg&&toolbar.current()?toolbar.current():needProject?await choose(arg):undefined;
        if(projectManager.busy()&&['check','build','flash','linkDebug','export','buildLib','newModule','newProject','import','provision'].includes(name))
          throw Error('工程管理正在保存，请稍后重试。');
        if(name==='manage')args=[arg];
        if(needProject&&!dir)return;
        if(dir&&dirs.includes(dir)&&toolbar.current()!==dir)toolbar.select(dir);
        if(ui.busy()&&['downloadMode'].includes(name))throw Error('请等待当前任务结束后再切换下载接口。');
        const task=ui.run(name,dir,step=>step?handler(dir,step,...args):handler(dir,...args));
        toolbar.update();
        return await task;
      }catch(e){
        const msg=e.message||String(e);
        output.info('操作未完成  '+msg);
      }finally{refresh();if(!disposed&&['downloadMode','flash'].includes(name))void active();}
    }));
  }
  const serial=require('./serial').attach(ctx,ui,output);
  require('./generator-host').attach(ctx,register,()=>toolbar.current(),toolbar.onDidSelectProject);
  register('downloadSummary',()=>require('./download-report').show(ctx),false);
  register('serialMonitor',()=>serial.open(),false);
  const resync=()=>{refresh();support.recheck();};
  const projectManager=manager.attach(ctx,()=>dirs,ui,output,resync,toolbar.select,()=>tools.status.current);
  const dnd=require('./group-actions').attach(ctx,projectManager);
  files=require('./navigation').tree(ctx,()=>dirs,toolbar.select,dnd);
  require('./tree-actions').attach(ctx,()=>dirs,{busy:()=>ui.busy()||projectManager.busy()},output,resync);
  const syncHeaders=require('./workflow').attach(ctx,output,register,async(dir,step)=>{
    step('保存工程文件');await save(dir,step);
    const doc=window.activeTextEditor?.document;
    if(doc&&/\.c$/i.test(doc.fileName)&&await locate(doc.uri)===dir){
      const cfg=await project.config(dir);
      const rel=project.slash(path.relative(dir,doc.fileName));
      if(!cfg.sources.includes(rel))throw Error('当前源文件没有参与编译，请先确认工程文件清单。');
    }
    step.check();
    return support.run(dir,true,true,true,step);
  },ui,()=>{refresh();output.select(toolbar.current(),true);void active();},serial);
  register('resources',()=>resources.open(),false);
  register('install',async(_,step)=>{const x=await tools.manage(step);support.recheck();return x?.version;},false);
  register('update',async(_,step)=>{const x=await tools.checkUpdates(step);support.recheck();return x?.version;},false);
  register('manage',projectManager.manage);
  register('newModule',async(dir,name)=>{const pair=await manager.makeModule(dir,name,output);support.recheck();return pair;});
  register('export',async dir=>{
    await save(dir);
    const bundle=project.web(await project.snapshot(dir));
    const where=await window.showSaveDialog({defaultUri:Uri.file(path.join(dir,bundle.name.replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,70)+'.stcproj.json')),
      filters:{'STC 网页工程':['stcproj.json']}});
    if(!where)return;
    if(where.scheme!=='file'||!where.fsPath.toLowerCase().endsWith('.stcproj.json'))throw Error('请保留 .stcproj.json 后缀。');
    await fs.writeFile(where.fsPath,JSON.stringify(bundle,null,2),'utf8');
    window.showInformationMessage('已导出 STC IDE 工程  '+where.fsPath);
    return where.fsPath;
  });
  for(const action of ['build','check'])register(action,async(dir,step)=>{
    const write=action==='build';
    if(write){step('保存工程文件');await save(dir,step);}
    step.check();
    const doc=window.activeTextEditor?.document;
    if(doc&&/\.c$/i.test(doc.fileName)&&await locate(doc.uri)===dir){
      const cfg=await project.config(dir);
      const name=project.slash(path.relative(dir,doc.fileName));
      if(!cfg.sources.includes(name))window.showWarningMessage(name+' 未参与本次编译，请在工程管理中添加。');
    }
    const result=await support.run(dir,write,true,false,step);
    if(result?.hex)output.appendLine('生成 HEX  '+result.hex+'  数据 '+result.bytes+' B');
    return result;
  });
  const libBusy=new Set();
  register('buildLib',async(dir,step,names)=>{
    if(libBusy.has(dir))throw Error('正在生成此工程的库，请稍后重试。');
    libBusy.add(dir);
    try{
      step('保存工程并查找模块');await save(dir,step);
      const snap=await project.snapshot(dir);
      if(!snap.config.chip.edata)throw Error('当前仅对 STC32 开放建库。STC8 请直接使用 .c 和 .h。');
      step('等待选择建库模块');
      const chosen=names??await window.showQuickPick(snap.config.sources,{canPickMany:true,ignoreFocusOut:true,title:'选择要打包的模块，不要勾选主程序'},step.token);
      step.check();if(!chosen?.length)return;
      step('检查官方建库工具');const entry=await tools.ensure(true,step);
      if(!entry)return;
      step.check();
      const cache=path.join((ctx.storageUri||ctx.globalStorageUri).fsPath,'syntax');
      const result=await compiler.build(snap,cache,entry,s=>output.appendLine(s),true,chosen,step);
      output.appendLine('已生成库  '+result.library+'。使用时将它和配套头文件放入目标工程，并排除相同实现的 .c。');
      return result;
    }finally{libBusy.delete(dir);}
  });
  upgrade.aliases(ctx,commands);
  void scan().catch(e=>output.appendLine(e.message));
}
module.exports={activate};
