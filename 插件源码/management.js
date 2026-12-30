'use strict';
const v=require('vscode'), path=require('node:path');
const p=require('./project'),templates=require('./templates');
const uri=(dir,file='.')=>v.Uri.file(path.join(dir,file));
const open=(dir,file)=>v.window.showTextDocument(uri(dir,file),{preview:false});
const relative=(dir,file)=>p.safe(p.slash(path.relative(dir,file)));
const match=(g,name)=>p.pattern(p.safe(g,true)).test(name);
async function edit(dir,change){
  const doc=await v.workspace.openTextDocument(uri(dir,'stc.json'));
  if(doc.isDirty)throw Error('请先保存正在编辑的 stc.json。');
  const before=doc.getText(), cfg=JSON.parse(before.replace(/^\uFEFF/,''));
  change(cfg);
  if(JSON.stringify(cfg)===JSON.stringify(JSON.parse(before.replace(/^\uFEFF/,''))))return;
  const we=new v.WorkspaceEdit();
  we.replace(doc.uri,new v.Range(doc.positionAt(0),doc.positionAt(before.length)),JSON.stringify(cfg,null,2)+'\n');
  if(!await v.workspace.applyEdit(we)||!await doc.save())throw Error('无法保存 stc.json，请检查文件权限。');
}
async function makeModule(dir,name,out){
  if(typeof name!=='string')name=undefined;
  name=name??await v.window.showInputBox({title:'新建一对 .c / .h 文件',prompt:'输入模块名，例如 uart。使用英文字母、数字或下划线。'});
  if(!name)return;
  if((await v.workspace.openTextDocument(uri(dir,'stc.json'))).isDirty)throw Error('请先保存 stc.json。');
  const pair=await templates.modulePair(dir,name);
  await edit(dir,cfg=>{
    if(cfg.sources&&!cfg.sources.some(g=>match(g,pair.source)))cfg.sources.push(pair.source);
    if(pair.folder!=='.'&&!cfg.includePaths?.some(d=>p.key(p.safe(d))===p.key(pair.folder)))
      (cfg.includePaths??=[]).push(pair.folder);
  });
  await open(dir,pair.source);
  out.info('已加入 '+pair.source+' 和 '+pair.header+'。在调用处写 #include "'+name+'.h"。');
  return pair;
}
const fs=require('node:fs/promises'),items=require('./project-items'),tree=require('./tree-actions');
const service=require('./stc-project-service');
const {read,guard,configFile}=service;
const eq=(a,b)=>p.key(a)===p.key(b);
const fileOf=(root,x)=>v.workspace.textDocuments.find(d=>d.uri.scheme==='file'&&eq(d.uri.fsPath,path.join(root,x)));
function ensureReady(ready){
  if(!ready())throw Error('请先结束编译、下载或调试，并确认工程仍在当前工作区。');
}
async function pickFiles(root,folder){
  return v.window.showOpenDialog({title:'添加到工程 · 工程外文件将复制到 '+(folder==='.'?'工程根目录':folder),defaultUri:uri(root,folder),
    canSelectMany:true,canSelectFiles:true,canSelectFolders:false,
    filters:{'工程文件':['c','h','lib'],'C 源文件':['c'],'头文件':['h'],'STC 静态库':['lib']}});
}
// Only one unmodified local project file can enter this path. The confirmation
// always names the real file, even when the caller is the webview.
async function trashFile(root,m,ready,state,host=v){
  const {data,doc,before,version,raw}=state;
  const file=items.selected([m.file],[...data.files,...data.inactive])[0];
  const u=uri(root,file);
  if(!/\.(?:c|h|lib)$/i.test(file))throw Error('请选择单个工程源文件、头文件或静态库。');
  const identity=async()=>{
    await guard(root,file);
    if(fileOf(root,file)?.isDirty)throw Error('请先保存或关闭 '+file+' 的未保存修改。');
    const s=await fs.lstat(u.fsPath,{bigint:true});
    if(!s.isFile()||s.nlink!==1n)throw Error('只能删除工程中的普通文件。');
    return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/');
  };
  const initial=await identity();
  const label='从磁盘删除';
  if(await host.window.showWarningMessage('从磁盘删除 “'+path.basename(file)+'”？',{
    modal:true,detail:u.fsPath+'\n\n将移除工程引用并请求移入系统回收站。请先备份，无法保证可恢复。只想取消编译请用“从工程移除”。'},label)!==label)
    return {note:'已取消，原文件保留。'};
  const onDisk=async()=>JSON.parse((await fs.readFile(uri(root,configFile).fsPath,'utf8')).replace(/^\uFEFF/,''));
  await guard(root,configFile);
  if((await identity())!==initial||doc.isDirty||doc.version!==version||items.model(root,await read(root)).stamp!==m.stamp)
    throw Error(items.stale);
  const exclude=raw.exclude?.slice();
  tree.change(raw,'removeFile',file);
  if(exclude)raw.exclude=exclude;else delete raw.exclude;
  const old=JSON.stringify(JSON.parse(before.replace(/^\uFEFF/,'')));
  const next=JSON.stringify(raw),changed=next!==old;
  async function replace(text){
    const we=new v.WorkspaceEdit();
    we.replace(doc.uri,tree.docRange(doc,0,doc.getText().length),text);
    if(!await v.workspace.applyEdit(we)||!await doc.save())throw Error('保存工程清单失败。');
  }
  ensureReady(ready);
  if(changed)await replace(JSON.stringify(raw,null,2)+'\n');
  try{
    await guard(root,configFile);
    if(doc.isDirty||JSON.stringify(await onDisk())!==next||await identity()!==initial)throw Error(items.stale);
    ensureReady(ready);
    await host.workspace.fs.delete(u,{recursive:false,useTrash:true});
  }catch(e){
    if(changed&&await tree.exists(u.fsPath)){
      await guard(root,configFile);
      if(doc.isDirty||JSON.stringify(await onDisk())!==next||JSON.stringify(JSON.parse(doc.getText()))!==next)
        throw Error('删除未完成，工程配置已被其他操作改动，请核对 stc.json。');
      await replace(before);
    }
    throw Error('删除未完成，'+e.message);
  }
  return {note:'已从磁盘删除 '+file+'。请检查引用处。'};
}
function describe(m,{files,created,edits,rename,mkdir}){
  const {action:a,group,name,folder}=m;
  switch(a){
    case 'acceleration':return {view:['acceleration'],note:'已保存硬件加速设置，下次编译生效。'};
    case 'renameProject':return {note:'已更新工程名称，磁盘路径保持不变。'};
    case 'newGroup':case 'renameGroup':return {view:['group',name],note:'已保存分组。'};
    case 'dropGroup':return {view:['all'],note:'已删除分组，文件仍在工程中。'};
    case 'sortFile':return {selected:[m.file],note:'已保存分组。'};
    case 'sortGroup':return {note:'已保存分组。'};
    case 'assign':return {view:group?['group',group]:['ungrouped'],selected:files,note:'已更新 '+files.length+' 个文件的分组，磁盘路径保持不变。'};
    case 'remove':return {note:'已从工程移除 '+files.length+' 项，原文件仍在磁盘上。'};
    case 'newFolder':return {view:['folder',mkdir],note:'已新建 '+mkdir+'。'};
    case 'newC':case 'newH':case 'module':case 'add':case 'enroll':{
      const view=a==='enroll'?(group?['group',group]:['all']):group?undefined:a==='add'?['all']:['folder',folder];
      const copied=created.length&&a==='add'?'，其中复制 '+created.length+' 个':'';
      const tip=files.some(f=>/\.lib$/i.test(f))?'请从工程移除与库重复实现的 C 源文件，保留配套头文件。':'';
      return {view,selected:files,note:'已加入 '+files.length+' 个文件'+copied+'。'+tip};
    }
    case 'restore':return {note:'已恢复 '+m.files.length+' 项排除规则。'};
    case 'forget':return {note:'已移除失效引用。'};
    case 'renameFile':case 'renameFolder':return {...(rename.isDir?{view:['folder',rename.to]}:{selected:[rename.to]}),
      note:'已改名为 '+rename.to+'，更新 '+edits.length+' 份文件中的引用。'};
    default:return {note:'已更新头文件搜索目录。'};
  }
}
// Re-read configuration and inventory before each action, including after the native file picker.
async function apply(root,m,ready,pick=pickFiles){
  ensureReady(ready);
  let picked;
  if(m.action==='add'){
    const current=items.model(root,await read(root));
    if(current.stamp!==m.stamp||!current.folders.includes(m.folder))throw Error(items.stale);
    await guard(root,m.folder,true);
    picked=await pick(root,m.folder);
    if(!picked?.length)return {note:'已取消添加。'};
    ensureReady(ready);
  }
  await guard(root,configFile);
  const cu=uri(root,configFile),doc=await v.workspace.openTextDocument(cu);
  const before=doc.getText(),version=doc.version;
  if(doc.isDirty)throw Error('请先保存 stc.json 的修改。');
  if(m.action==='trashFile'){
    const raw=JSON.parse(before.replace(/^\uFEFF/,'')),cfg=await read(root),data=items.model(root,cfg);
    if(data.stamp!==m.stamp||JSON.stringify(raw)!==JSON.stringify(cfg.raw))throw Error(items.stale);
    return trashFile(root,m,ready,{data,doc,before,version,raw});
  }
  if(picked?.some(u=>u.scheme!=='file'))throw Error('请选择本地文件。');
  const dirty=(full,folder)=>v.workspace.textDocuments.some(d=>d.isDirty&&d.uri.scheme==='file'&&
    (eq(d.uri.fsPath,full)||folder&&p.key(d.uri.fsPath).startsWith(p.key(full)+'/')));
  const change=await service.plan(root,m,{before,picked:picked?.map(u=>u.fsPath),dirty,readText:f=>tree.buffer(root,f)});
  if(change.unchanged)return {note:'名称没有变化。'};
  if(change.deleteFolder)return {view:['all'],note:await tree.perform(root,{resourceUri:uri(root,change.deleteFolder)},m.action,ready,
    {showWarningMessage:async()=> '删除空文件夹'})};
  const {manifest:raw,changed,created,rename,mkdir}=change,result=describe(m,change),edit=new v.WorkspaceEdit();
  const plan=await tree.documents(root,change.edits);
  if((await service.inspect(root)).stamp!==m.stamp||doc.isDirty||version!==doc.version||
    plan.some(x=>x.doc.isDirty||x.doc.version!==x.version))throw Error(items.stale);
  ensureReady(ready);
  if(mkdir){await fs.mkdir(path.join(root,mkdir));return result;}
  if(changed)edit.replace(cu,tree.docRange(doc,0,before.length),JSON.stringify(raw,null,2)+'\n');
  for(const {doc:d,changes} of plan)for(const x of changes)edit.replace(d.uri,tree.docRange(d,x.at,x.end),x.name);
  for(const f of created)edit.createFile(uri(root,f.path),{overwrite:false,ignoreIfExists:false,contents:f.contents});
  if(rename)edit.renameFile(uri(root,rename.from),uri(root,rename.to),{overwrite:false,ignoreIfExists:false});
  const saves=plan.map(x=>x.saveAs);
  if(changed)saves.push(configFile);
  if(changed||created.length||rename||plan.length){
    if(!await v.workspace.applyEdit(edit))throw Error('工程更新未完成，请查看文件权限和工程清单。');
    for(const f of saves){
      const d=fileOf(root,f);
      if(d?.isDirty&&!await d.save())throw Error('请检查并保存 '+f+'。');
    }
  }
  return result;
}
function attach(ctx,dirs,ui,out,refresh,select,current=()=>null){
  const panels=new Map();
  let writing=false;
  // Tree actions and the manager share the same admission checks, file
  // guards, inventory revision, membership changes and UI invalidation.
  async function direct(root,prepare){
    const key=p.key(root);
    const ready=()=>v.workspace.isTrusted&&v.workspace.getWorkspaceFolder(uri(root))&&dirs().some(d=>eq(d,root))
      &&!ui.busy()&&!ui.state?.()?.debug&&v.debug.activeDebugSession?.type!=='stc-link1d';
    ensureReady(ready);
    if(writing)throw Error('工程正在处理其他文件，请稍后再试。');
    writing=true;
    try{
      await guard(root,configFile);
      const data=items.model(root,await read(root));
      const m=await prepare(data);
      if(!m)return;
      const result=await apply(root,{...m,stamp:data.stamp},ready);
      if(result.note)out.appendLine('工程管理  '+result.note);
      return result;
    }finally{
      writing=false;refresh();panels.get(key)?.sync();
    }
  }
  function manage(root,node){
    const key=p.key(root);
    if(panels.has(key))return panels.get(key).reveal(node);
    const win=v.window.createWebviewPanel('stcAssistant.projectManager','工程管理 · '+path.basename(root),
      v.ViewColumn.Active,{enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true,enableCommandUris:false});
    const web=win.webview;
    let closed=false,working=false,epoch=0,timer,focus=node;
    const active=()=>!closed&&v.workspace.isTrusted&&v.workspace.getWorkspaceFolder(uri(root))&&dirs().some(d=>eq(d,root));
    const ready=()=>active()&&!ui.busy()&&!ui.state?.()?.debug&&v.debug.activeDebugSession?.type!=='stc-link1d';
    const conversion=require('./stc-convert-editor').create(root,ready);
    const send=m=>{if(!closed)void web.postMessage(m).then(undefined,()=>{});};
    async function show(result={}){
      const request=++epoch;
      try{
        if(!active())throw Error('此工程未在当前可信工作区中打开。');
        await guard(root,configFile);
        const data=items.model(root,await read(root));
        const entry=current();
        if(entry&&entry.project!==require('./distribution').pinned.project)data.unsupportedCLI=entry.version;
        if(closed||epoch!==request)return;
        data.compatibility=conversion.summary(data.stamp);
        win.title='工程管理 · '+data.name;
        if(focus?.group)result.view=['group',focus.group];
        if(focus?.resourceUri){
          const n=relative(root,focus.resourceUri.fsPath);
          if(n!=='.'&&data.folders.includes(n))result.view=['folder',n];
          else if(data.files.includes(n)){result.selected=[n];result.view??=['all'];}
        }
        focus=null;send({type:'state',data,...result});
      }catch(e){if(epoch===request)send({type:'state',error:e.message});}
    }
    const later=()=>{
      if(working||closed||!win.visible)return;
      clearTimeout(timer);
      timer=setTimeout(()=>{if(!working&&!closed)void show({passive:true});},300);
    };
    const watcher=v.workspace.createFileSystemWatcher(new v.RelativePattern(root,'**/{stc.json,*.[cChH],*.[lL][iI][bB]}'));
    const subs=[conversion,watcher,watcher.onDidCreate(later),watcher.onDidDelete(later),
      watcher.onDidChange(u=>{if(path.basename(u.fsPath)==='stc.json')later();}),
      win.onDidChangeViewState(()=>{if(win.active&&active()){select(root);later();}}),
      web.onDidReceiveMessage(async m=>{
        if(!m||closed||working||typeof m.action!=='string')return;
        if(['ready','refresh'].includes(m.action))return show();
        if(!active()||!win.visible)return send({type:'state',error:'请重新打开工程管理。'});
        working=true;clearTimeout(timer);epoch++;
        let result={},lock=false;
        try{
          if(m.action==='config'){
            await guard(root,configFile);
            await open(root,configFile);
          }else if(m.action==='open'){
            const cfg=await read(root);
            items.selected([m.file],cfg.all);
            await guard(root,m.file);
            await open(root,m.file);
          }else if(m.action==='export'||m.action==='buildLib'){
            ensureReady(ready);
            let list;
            if(m.action==='buildLib')list=items.selected(m.files,(await read(root)).sources);
            await v.commands.executeCommand('stcAssistant.'+m.action,uri(root),list);
          }else{
            if(writing)throw Error('另一个工程正在处理文件，请稍后重试。');
            lock=writing=true;
            if(['compatPreview','compatDiff','compatCancel','compatApply'].includes(m.action)){
              result={note:await conversion.handle(m),view:['compatibility']};
              if(m.action==='compatApply')refresh();
            }else{
              conversion.reset();
              result=await apply(root,m,ready);
              refresh();
            }
          }
        }catch(e){
          result={error:e.message||String(e)};
          out.appendLine('工程管理  '+result.error);
        }finally{
          if(lock)writing=false;
          working=false;await show(result);
        }
      })];
    panels.set(key,{win,sync:later,reveal:n=>{focus=n;win.reveal();if(!working)void show();}});
    win.onDidDispose(()=>{closed=true;clearTimeout(timer);panels.delete(key);for(const s of subs)s.dispose();});
    web.html=require('./management-panel').html();
  }
  ctx.subscriptions.push({dispose:()=>{for(const {win} of panels.values())win.dispose();}});
  return {manage,direct,busy:()=>writing};
}
module.exports={makeModule,attach,apply,trashFile};
