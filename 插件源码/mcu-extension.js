'use strict';
const v=require('vscode'),path=require('node:path');
const {window,workspace,commands}=v;
const catalog=require('./platforms.json');
const brands=Object.keys(catalog);
const extension=id=>catalog[id]&&v.extensions.getExtension(catalog[id].extension);
const projectActions=['build','check','manage','flash','debug','downloadMode'];
function activate(ctx){
  require('./mcu-cli-register').activate(ctx,v);
  require('./operation-view').attach(ctx,v);
  require('./document-observer').attach(ctx,workspace);
  const providers=new Map(),sub=(...items)=>ctx.subscriptions.push(...items);
  const all=()=>[...providers.values()];
  const {index}=require('./mcu-projects');
  let projects=index([]);
  const dirs=()=>projects.dirs();
  const owner=dir=>projects.owner(dir);
  const platforms={forDir:dir=>dir?owner(dir):providers.size===1?all()[0]:undefined};
  const output=require('./messages').create(ctx,(...args)=>require('./mcu-overview').create(...args,owner));
  const ui=require('./display').display(ctx,output,dir=>owner(dir)?.port?.(dir));
  const receiveDebug=require('./shared-debug').attach(ctx,v,ui,dirs,()=>dispatch(undefined,'debug'),async dir=>{
    await ready();
    return owner(dir)?.canDebug(dir);
  });
  const toolbar=require('./toolbar').attach(ctx,platforms,dirs,output,ui);
  ui.onChange(toolbar.update);
  const serial=require('./serial').attach(ctx,ui,output);
  const button=window.createStatusBarItem(v.StatusBarAlignment.Left,65);
  button.command='mcuAssistant.build';button.tooltip='保存并编译当前工程';
  const tree=new v.EventEmitter();
  const dnd={
    dragMimeTypes:['application/vnd.mcuassistant.project-files'],dropMimeTypes:['application/vnd.mcuassistant.project-files'],
    handleDrag(nodes,...rest){
      const p=owner(nodes[0]?.projectDir);
      if(p&&nodes.every(n=>owner(n.projectDir)===p))return p.dnd?.handleDrag(nodes,...rest);
    },
    handleDrop(node,...rest){return owner(node?.projectDir)?.dnd?.handleDrop(node,...rest);}
  };
  const view=window.createTreeView('mcuAssistant.files',{showCollapseAll:true,canSelectMany:true,dragAndDropController:dnd,
    treeDataProvider:{onDidChangeTreeData:tree.event,getTreeItem:item=>item,
      getChildren:node=>node?(owner(node.projectDir)?.children?.(node)??node.children??[]):
        Promise.all(dirs().map(dir=>owner(dir).root(dir)))}});
  sub(button,tree,view,view.onDidChangeSelection(e=>{
    const dir=e.selection[0]?.projectDir;if(owner(dir))toolbar.select(dir);
  }));
  let disposed=false,revision=0,timeout,scanning=Promise.resolve();
  const set=(key,value)=>commands.executeCommand('setContext',key,value);
  const refresh=()=>{if(!disposed){tree.fire(undefined);toolbar.update();}};
  const locate=uri=>{
    if(!workspace.isTrusted||uri?.scheme!=='file')return;
    return projects.locate(uri.fsPath);
  };
  async function active(changed=false){
    const n=++revision,uri=window.activeTextEditor?.document.uri;
    const dir=locate(uri),p=owner(dir);
    const enabled=!!p&&p.isEditor(uri,dir);
    const canDebug=enabled&&await p.canDebug(dir);
    if(disposed||n!==revision)return;
    if(dir&&(changed||!toolbar.current()))toolbar.select(dir);
    await Promise.all([set('mcuAssistant.active',enabled),set('mcuAssistant.canDebug',!!canDebug),
      set('mcuAssistant.platform',p?.id??''),set('mcuAssistant.arch',p?.arch?.(dir)??'')]);
    if(disposed||n!==revision)return;
    if(enabled){button.text='$(tools) '+p.label+'  F7';button.show();}else button.hide();
    await ui.view(enabled?dir:undefined);
  }
  function scan(){
    scanning=scanning.then(async()=>{
      if(disposed||!workspace.isTrusted)return;
      const list=all();
      const scanned=await Promise.all(list.map(async p=>{
        try{await p.scan();return p;}catch(e){output.appendLine(p.label+' · '+e.message);}
      }));
      if(disposed)return;
      const available=scanned.filter(p=>p&&providers.get(p.id)===p);
      projects=index(available);
      for(const dir of projects.conflicts)output.appendLine('多个平台声明同一目录，已暂停该工程，请仅保留一个工程清单。 '+dir);
      refresh();output.select(toolbar.current(),true);
      await set('mcuAssistant.hasProject',dirs().length>0);
      await active();
      await opener.resume().catch(e=>output.info('工程打开未完成 · '+e.message));
      for(const p of available)if(p.afterScan)void p.afterScan().catch(e=>output.appendLine(e.message));
    }).catch(e=>output.appendLine(e.message));
    return scanning;
  }
  function schedule(){
    clearTimeout(timeout);if(!disposed)timeout=setTimeout(scan,180);
  }
  sub(workspace.onDidGrantWorkspaceTrust(schedule),workspace.onDidChangeWorkspaceFolders(schedule),
    window.onDidChangeActiveTextEditor(()=>void active(true).catch(e=>output.appendLine(e.message))),
    {dispose(){disposed=true;clearTimeout(timeout);}});
  async function ready(){
    // Dependencies activate the core first. Only explicit commands wait for late registrations.
    for(const id of brands){
      const ext=extension(id);
      if(!providers.has(id)&&ext)try{await ext.activate();}catch(e){output.appendLine(id+' · '+e.message);}
    }
    if(!dirs().length)await scan();else await scanning;
  }
  async function components(){
    const items=[...new Set([...brands,...providers.keys()])].map(id=>{
      const p=providers.get(id),ext=extension(id);
      return {label:(p?'$(check) ':'$(extensions) ')+(p?.label||catalog[id].label),
        description:p?'已启用 · '+p.version:ext?'已安装 · 请检查版本或启用状态':'未安装',
        detail:p?.detail||'查看 VS Code 扩展详情',id};
    });
    items.push({label:'$(package) 从本地 VSIX 安装…',detail:'离线安装或更新品牌组件',id:'vsix'});
    const item=await window.showQuickPick(items,{title:'单片机开发助手 · 组件管理　'+ctx.extension.packageJSON.version,
      placeHolder:'选择已启用的组件可配置工具链，管理版本请打开扩展详情'});
    if(!item)return;
    if(item.id==='vsix')return commands.executeCommand('workbench.extensions.action.installVSIX');
    const p=providers.get(item.id);
    if(p){
      const choice=await window.showQuickPick(['配置开发资源','扩展详情与版本管理'],{title:p.label});
      if(!choice)return;
      if(choice==='配置开发资源')return p.resources();
    }
    const id=p?.extensionId||catalog[item.id]?.extension;
    if(!id)return;
    return v.extensions.getExtension(id)?commands.executeCommand('extension.open',id):commands.executeCommand('workbench.extensions.search','@id:'+id);
  }
  const center=require('./environment-panel').create(ctx,providers,ui,components,refresh);
  const environment=(arch,ids)=>center.open(arch,ids);
  const opener=require('./mcu-open').create(ctx,{providers,owner,toolbar,scan,blocked:()=>
    (disposed||center.busy()||ui.busy()||all().some(p=>p.busy?.()))?'请先结束正在运行的任务。':
    v.debug.activeDebugSession?'请先停止调试再切换工程。':
    serial.connected()?'请先断开串口助手再切换工程。':undefined});
  async function dispatch(scope,name,arg,...args){
    if(!workspace.isTrusted||disposed)return;
    try{
      await ready();
      if(name==='import'||name==='openProject')return await opener.choose(name==='openProject',arg);
      if(!providers.size)return environment();
      if(center.busy())throw Error('开发环境正在更新，请稍后重试。');
      if(all().some(p=>p.busy?.()))throw Error('工程管理正在保存，请稍后重试。');
      if(name==='newProject'){
        const p=providers.size===1?all()[0]:(await window.showQuickPick(all().map(provider=>({
          label:provider.label,description:provider.detail,provider})),{title:'选择开发平台'}))?.provider;
        if(p)return await p.run(name,undefined,arg,...args);
        return;
      }
      const uri=arg?.uri??arg?.resourceUri??arg??window.activeTextEditor?.document.uri;
      // Never send commands for an explicit stale tree item to another project.
      let dir=locate(uri);
      if(!dir&&!arg&&!uri)dir=toolbar.current();
      if(!dir&&!arg&&dirs().length&&(!uri||uri.scheme!=='file'))
        dir=await window.showQuickPick(dirs(),{title:'选择目标工程'});
      const p=owner(dir);
      if(!p)throw Error('请打开目标工程或从项目树选择文件。');
      if(scope&&scope!==p.id)throw Error('此命令不适用于当前工程。');
      if(ui.busy()&&['manage','downloadMode'].includes(name))throw Error('请先结束当前任务。');
      toolbar.select(dir);
      return await p.run(name,dir,arg,...args);
    }catch(e){output.info('操作未完成  '+e.message);}
    finally{refresh();if(!disposed&&['flash','downloadMode'].includes(name))void active();}
  }
  for(const name of [...projectActions,'newProject','import','openProject'])sub(commands.registerCommand('mcuAssistant.'+name,(...args)=>dispatch(undefined,name,...args)));
  sub(commands.registerCommand('mcuAssistant.serialMonitor',()=>workspace.isTrusted&&serial.open()),
    commands.registerCommand('mcuAssistant.components',async(group,ids)=>{await ready();const d=toolbar.current(),p=owner(d);return typeof group==='string'?environment(group,ids):environment(p?.arch?.(d)||p?.id);}));
  function registerPlatform(provider){
    if(provider.api!==2||providers.has(provider.id)||!/^[a-z][a-z0-9-]*$/.test(provider.id))throw Error('平台接口版本不兼容或重复注册。');
    if(!['overview','dirs','root','scan','run','isEditor','canDebug','describe','toolbar','resources'].every(k=>typeof provider[k]==='function'))throw Error('平台接口不完整。');
    const model=output.overview.attach(provider);
    providers.set(provider.id,provider);
    const watcher=workspace.createFileSystemWatcher(provider.pattern);
    const events=[watcher.onDidCreate(schedule),watcher.onDidDelete(schedule),watcher.onDidChange(uri=>{
      if(path.basename(uri.fsPath)===provider.manifest)schedule();
    })];
    schedule();
    return {dispose(){
      events.forEach(x=>x.dispose());watcher.dispose();model.dispose();
      providers.delete(provider.id);projects=index(all());schedule();
    }};
  }
  return Object.freeze({api:2,receiveDebug,registerPlatform,environment,toolbar,ui,output,serial,refresh,active,scan,locate,dispatch});
}
module.exports={activate};
