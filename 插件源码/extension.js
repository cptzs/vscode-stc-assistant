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
const titles={deployResources:'部署官方资源',install:'编译器管理',update:'离线更新编译器',devices:'检测串口与 USB',provision:'初始化下载模式',inspectBoard:'读取硬件参数',debug:'Link1D 源码调试',probeBoard:'Link1D 识别芯片',buildLib:'生成静态库'};
const finished={deployResources:'官方资源已就绪',install:'编译器已就绪',update:'编译器已就绪',devices:'设备列表已更新',provision:'串口写入完成，请重新上电验证',inspectBoard:'硬件参数已读取',probeBoard:'芯片识别完成',buildLib:'已生成静态库'};
async function activate(ctx){
  const isp=require('./isp-state');
  const syncIsp=()=>isp.setPaused(workspace.getConfiguration('stcAssistant').get('systemPortsOnly')===true);
  syncIsp();
  ctx.subscriptions.push(workspace.onDidChangeConfiguration(e=>{
    if(e.affectsConfiguration('stcAssistant.systemPortsOnly'))syncIsp();
  }));
  const core=await v.extensions.getExtension('lidranger.mcu-assistant')?.activate();
  if(core?.api!==2)throw Error('请安装配套版本的单片机开发助手。');
  const output={...core.output};
  const {toolbar,serial,refresh,active,scan}=core;
  const ui=core.ui.scope({titles,finished:{...finished,build:'已生成 HEX'},
    device:{inspectBoard:'STC-USB-Link1D',probeBoard:'STC-USB-Link1D'},debugEnd:'调试已结束，断点已清除，CPU 已恢复运行'});
  let dirs=[],disposed=false;
  const handlers=new Map();
  const tools=require('./toolchain').create(ctx,output,()=>refresh());
  const support=language.attach(ctx,tools,output,locate);
  const resources=require('./resource-panel').attach(ctx,tools,ui,output,()=>{
    support.resourcesChanged();refresh();
  },()=>refresh(),()=>core.environment('stc',['stc']));
  const provider={
    api:2,id:'stc',extensionId:ctx.extension.id,commands:{generateCode:'stcAssistant.generateCode',newModule:'stcAssistant.newModule'},version:ctx.extension.packageJSON.version,label:'STC助手',detail:'STC8 / STC32 · STC CLI · Link1D',
    importLabel:'STC IDE / AiCube',
    inspectProject:dir=>require('./stc-project-service').entry(dir),
    manifest:'stc.json',pattern:'**/{stc.json,*.[cChH],*.[lL][iI][bB]}',dirs:()=>dirs,
    isEditor:uri=>/\.[ch]$|[\\/]stc\.json$/i.test(uri.fsPath),
    canDebug:dir=>project.config(dir).then(c=>require('./swd').supported(c.target),()=>false),
    describe:require('./stc-toolbar').describe,port:require('./stc-toolbar').port,
    toolbar:(info,dir)=>require('./stc-toolbar').state(tools,resources,info,dir),
    environment:require('./stc-environment').create(ctx.globalStorageUri.fsPath,tools,rows=>{resources.update(rows);support.resourcesChanged();refresh();}),
    resources:()=>resources.open(),suggest:()=>resources.suggest(),
    overview:(post,visible)=>require('./overview').create(ctx,post,visible),
    root:require('./navigation').projectRow,
    async scan(){
      const matches=await workspace.findFiles('**/stc.json','{**/node_modules/**,**/.git/**,**/build/**,**/out/**}');
      dirs=[...new Set(matches.filter(u=>u.scheme==='file').map(u=>path.dirname(u.fsPath)))].sort();
    },
    async afterScan(){
      if(disposed)return;
      if(dirs.length){
        support.backend();await tools.start();
        if(!disposed&&tools.status.current)await syncHeaders();
        if(!disposed)support.recheck();
      }
      if(!disposed&&(dirs.length||!workspace.workspaceFolders?.length))await resources.suggest();
    },
    busy:()=>projectManager.busy(),
    async run(name,dir,arg,...args){
      const fn=handlers.get(name);
      if(!fn)throw Error('当前 STC 工程不支持此操作。');
      if(name==='manage')args=[arg];
      return ui.run(name,dir,step=>step?fn(dir,step,...args):fn(dir,...args));
    }
  };
  ctx.subscriptions.push(core.registerPlatform(provider),{dispose(){disposed=true;}});
  const model=core.output.overview.modelFor(provider.id);
  Object.assign(output,{bindQuick:model.bindQuick,downloaded:model.downloaded,swdResult:model.swdResult});
  const downloadWatcher=workspace.createFileSystemWatcher('**/stc.download.json');
  const outputs=workspace.createFileSystemWatcher('**/build/{*.hex,*.lib,stc.debug.json}');
  ctx.subscriptions.push(outputs,outputs.onDidCreate(refresh),outputs.onDidDelete(refresh));
  ctx.subscriptions.push(isp.onChange(()=>{if(!disposed)toolbar.update();}));
  const downloadChanged=()=>{refresh();output.select(toolbar.current(),true);void active();};
  ctx.subscriptions.push(downloadWatcher,downloadWatcher.onDidChange(downloadChanged),downloadWatcher.onDidCreate(downloadChanged),downloadWatcher.onDidDelete(downloadChanged));
  async function choose(arg){
    const uri=arg?.uri??arg?.resourceUri??arg??window.activeTextEditor?.document.uri;
    const dir=await locate(uri);
    if(dir)return dir;
    if(!dirs.length){await scan();if(!dirs.length)throw Error('请打开含 stc.json 的工程文件夹，或运行“STC助手：新建工程”。');}
    if(dirs.length===1)return dirs[0];
    return window.showQuickPick(dirs,{title:'选择 STC 工程'});
  }
  function register(name,handler,needProject=true){
    if(['build','check','manage','flash','debug','downloadMode','newProject','import'].includes(name)){
      handlers.set(name,handler);return;
    }
    ctx.subscriptions.push(commands.registerCommand('stcAssistant.'+name,async(arg,...args)=>{
      if(!workspace.isTrusted)return;
      try{
        const dir=needProject?await choose(arg):undefined;
        if(dir&&!dirs.includes(dir))throw Error('请选择 STC 工程。');
        if(projectManager.busy()&&['check','build','flash','debug','export','buildLib','newModule','newProject','import','provision'].includes(name))
          throw Error('工程管理正在保存，请稍后重试。');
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
  require('./generator-host').attach(ctx,register,()=>toolbar.current(),toolbar.onDidSelectProject);
  register('downloadSummary',()=>require('./download-report').show(ctx),false);
  const resync=()=>{refresh();support.recheck();};
  const projectManager=manager.attach(ctx,()=>dirs,ui,output,resync,toolbar.select,()=>tools.status.current);
  const dnd=require('./group-actions').attach(ctx,projectManager);
  provider.dnd=dnd;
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
  },ui,()=>{refresh();output.select(toolbar.current(),true);void active();},serial,async()=>{
    const root=toolbar.current()||await locate(window.activeTextEditor?.document.uri);
    const dir=dirs.includes(root)?root:(!root&&dirs.length===1?dirs[0]:undefined);
    return dir?(await project.config(dir)).target:undefined;
  });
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
    if(write&&result?.target==='STC32F12K54')result.summary='兼容编译 · 已生成 HEX';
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
}
module.exports={activate};
