'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path'),templates=require('./templates');
const p=require('./project');
const kinds={newC:'C 源文件',newH:'头文件',newFolder:'文件夹',deleteFolder:'删除空文件夹',renameFile:'重命名文件',removeFile:'从工程移除'};
const equals=(a,b)=>p.key(a)===p.key(b);
const matches=(a,b)=>p.pattern(p.safe(a,true)).test(b);
const uri=(root,name)=>v.Uri.file(path.join(root,name));
const reason='请在当前工程内选择普通目录或源文件。';
const exists=async f=>fs.lstat(f).catch(e=>{if(e.code!=='ENOENT')throw e;});
function leaf(text,ext=''){
  if(typeof text!=='string'||!text||text!==text.trim()||/[<>:"/\\|?*\x00-\x1f]/.test(text)||
    text.startsWith('.')||text.endsWith('.')||text.length>120||/^(?:prn|aux|nul|con|conin\$|conout\$|lpt[1-9¹²³]|com[1-9¹²³])(?:\.|$)/i.test(text))throw Error('请输入有效的单个文件或文件夹名，不含路径。');
  if(!ext){if(p.skip.has(p.key(text)))throw Error('这是保留目录名。');return text;}
  if(!path.extname(text))return text+ext;
  if(!equals(path.extname(text),ext))throw Error('请保留 '+ext+' 扩展名。');
  return text;
}
function enlisted(raw,name){
  if(raw.exclude?.some(s=>matches(s,name)||matches(s,name+'/')))throw Error('该路径在排除范围中，请先在工程管理中恢复排除项。');
}
function addFile(raw,name){
  enlisted(raw,name);
  if(/\.c$/i.test(name)){
    if(raw.sources&&!raw.sources.some(g=>matches(g,name)))raw.sources.push(name);
  }else{
    const dir=path.posix.dirname(name);
    if(dir!=='.'&&!raw.includePaths?.some(x=>equals(p.safe(x),dir)))(raw.includePaths??=[]).push(dir);
  }
}
function change(raw,action,before,after){
  const explicit=g=>!/[?*]/.test(g)&&equals(p.safe(g),before);
  if(action==='newFolder')return enlisted(raw,after);
  if(raw.groups&&['removeFile','renameFile'].includes(action)){
    for(const g of raw.groups)g.files=action==='removeFile'?g.files.filter(n=>!explicit(n)):g.files.map(n=>explicit(n)?after:n);
  }
  if(action==='deleteFolder'){
    if(raw.includePaths)raw.includePaths=raw.includePaths.filter(s=>!equals(p.safe(s),before));
  }else if(action==='removeFile'){
    if(raw.sources)raw.sources=raw.sources.filter(g=>!explicit(g));
    if(/\.lib$/i.test(before)){
      if(raw.libraries)raw.libraries=raw.libraries.filter(n=>!explicit(n));
    }else (raw.exclude??=[]).push(before);
  }else if(action==='renameFile'){
    enlisted(raw,after);
    if(/\.lib$/i.test(before))raw.libraries=raw.libraries.map(n=>explicit(n)?after:n);
    if(/\.c$/i.test(before)){
      if(raw.sources)raw.sources=raw.sources.map(g=>explicit(g)?after:g);
      addFile(raw,after);
    }
  }else addFile(raw,after);
}
async function guard(root,absolute,folder){
  const rel=p.safe(p.slash(path.relative(root,absolute))||'.');
  let at=root;
  if(!(await fs.lstat(root)).isDirectory()||!equals(await fs.realpath(root),root))throw Error(reason);
  if(rel!=='.')for(const part of rel.split('/')){
    if(part.startsWith('.')||p.skip.has(p.key(part)))throw Error(reason);
    at=path.join(at,part);
    const s=await fs.lstat(at);
    if(s.isSymbolicLink()||((folder||!equals(at,absolute))?!s.isDirectory():!s.isFile()||s.nlink!==1))throw Error(reason);
    if(s.isDirectory()&&await exists(path.join(at,'stc.json')))throw Error('不能跨越嵌套工程。');
  }
  if(!equals(await fs.realpath(at),absolute))throw Error(reason);
  return rel;
}
function changesIn(text,cfg,source,oldName,newName,move){
  const rename=move?.map||((s)=>s===oldName?newName:s),dest=rename(source);
  const edits=[],pattern=/^([ \t]*#[ \t]*include[ \t]*)(["<])([^">\r\n]+)[">]/gm;
  const next=move?.next||{...cfg,headers:cfg.headers.map(rename)};
  // Mask comments while keeping every UTF-16 offset stable for WorkspaceEdit.
  const code=text.replace(/"(?:\\[^\r\n]|[^"\\\r\n])*"|'(?:\\[^\r\n]|[^'\\\r\n])*'|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    token=>token.startsWith('/')?token.replace(/[^\r\n]/g,' '):token);
  for(const m of code.matchAll(pattern)){
    if(m[0].at(-1)!==(m[2]==='"'?'"':'>'))continue;
    const from=p.lookup(cfg,source,m[3],m[2]==='"');
    const target=from&&rename(from),quoted=m[2]==='"';
    const lookup=s=>p.lookup(next,dest,s,quoted);
    if(lookup(m[3])===target)continue;
    if(!target)throw Error(source+' 的 '+m[3]+' 将被同名头文件遮挡，请先调整引用。');
    const options=[m[3].replace(/[^/\\]+$/,()=>path.posix.basename(target)),
      target,...(quoted?[path.posix.relative(path.posix.dirname(dest),target)]:[]),
      ...next.includePaths.map(base=>path.posix.relative(base,target))];
    const name=options.find(x=>lookup(x)===target);
    if(!name)throw Error(source+' 的头文件查找顺序有歧义，请先调整引用。');
    const at=m.index+m[1].length+1;
    edits.push({at,end:at+m[3].length,name});
  }
  return edits;
}
async function rewrite(root,cfg,from,to,move){
  const plan=[];
  if(!move&&!/\.h$/i.test(from))return plan;
  for(const file of [...cfg.sources,...cfg.headers]){
    const u=uri(root,file);
    const open=v.workspace.textDocuments.find(d=>equals(d.uri.fsPath,u.fsPath));
    const text=open?open.getText():(await fs.readFile(u.fsPath,'utf8')).replace(/^\uFEFF/,'');
    const changes=changesIn(text,cfg,file,from,to,move);
    if(!changes.length)continue;
    const doc=open||await v.workspace.openTextDocument(u);
    if(doc.isDirty||text!==doc.getText()||text.includes('\uFFFD'))throw Error('请先检查编码并保存 '+file+'。');
    await guard(root,u.fsPath,false);
    plan.push({doc,changes,version:doc.version});
  }
  return plan;
}
const docRange=(doc,a,b)=>new v.Range(doc.positionAt(a),doc.positionAt(b));
async function perform(root,item,action,ready=()=>true,prompt=v.window){
  const creating=['newC','newH','newFolder'].includes(action),folder=creating||action==='deleteFolder';
  const file=item?.resourceUri;
  if(!Object.hasOwn(kinds,action)||file?.scheme!=='file'||!ready()||!v.workspace.isTrusted||!v.workspace.getWorkspaceFolder(file))throw Error(reason);
  const from=await guard(root,file.fsPath,folder);
  if(!creating&&from==='.')throw Error('不能修改工程根目录。');
  const cu=uri(root,'stc.json');
  await guard(root,cu.fsPath,false);
  const configDoc=await v.workspace.openTextDocument(cu);
  const before=configDoc.getText(),version=configDoc.version;
  if(configDoc.isDirty)throw Error('请先保存 stc.json。');
  const cfg=await p.config(root,{allowEmpty:true});
  if(folder?from!=='.'&&!cfg.directories.includes(from):![...cfg.sources,...cfg.headers].includes(from))throw Error(reason);
  const raw=JSON.parse(before.replace(/^\uFEFF/,''));
  if(JSON.stringify(raw)!==JSON.stringify(cfg.raw))throw Error('配置已更改，请刷新后重试。');
  const name=path.posix.basename(from),parent=creating?from:path.posix.dirname(from);
  let to,plan=[];
  if(creating||action==='renameFile'){
    const ext=action==='newC'?'.c':action==='newH'?'.h':creating?'':path.extname(name);
    const value=creating?'':name;
    const input=await prompt.showInputBox({title:creating?'新建'+kinds[action]:'重命名 '+name,
      prompt:parent==='.'?'当前工程根目录':parent,placeHolder:ext?'输入名称，自动补全 '+ext:'文件夹名称',
      value,valueSelection:[0,Math.max(0,value.length-ext.length)],validateInput:text=>{
        try{leaf(text,ext);}catch(e){return e.message;}
      }});
    if(input===undefined)return;
    to=path.posix.join(parent,leaf(input,ext));
    if(!creating&&to===from)return;
    if(!creating&&equals(from,to))throw Error('仅更改字母大小写时，请先使用一个不同的名称。');
    if(await exists(path.join(root,to)))throw Error('同名文件或目录已存在，不会覆盖。');
    if(!creating)plan=await rewrite(root,cfg,from,to);
  }else if(folder){
    if((await fs.readdir(file.fsPath)).length)throw Error('此文件夹不为空，未删除任何内容。');
    if(await prompt.showWarningMessage('删除空文件夹 “'+from+'”？',{modal:true,detail:'同时移除对应的头文件搜索目录。不会递归删除。'},'删除空文件夹')!=='删除空文件夹')return;
  }else{
    if(await prompt.showWarningMessage('从工程移除 “'+from+'”？',{modal:true,detail:'磁盘文件会保留。可从“工程管理 → 已排除”重新加入。请检查仍在使用它的代码。'},'从工程移除')!=='从工程移除')return;
  }
  if(!ready()||!v.workspace.isTrusted||!v.workspace.getWorkspaceFolder(file)||configDoc.isDirty||version!==configDoc.version||
    plan.some(x=>x.doc.isDirty||x.version!==x.doc.version))throw Error('工作区或文件已变动，请重试。');
  if(!creating&&v.workspace.textDocuments.some(d=>d.isDirty&&equals(d.uri.fsPath,file.fsPath)))throw Error('请先保存或关闭待操作文件。');
  await guard(root,file.fsPath,folder);
  await guard(root,cu.fsPath,false);
  if(to&&await exists(path.join(root,to)))throw Error('目标已存在。');
  change(raw,action,from,to);
  const changed=JSON.stringify(cfg.raw)!==JSON.stringify(raw);
  const edit=new v.WorkspaceEdit();
  if(changed)edit.replace(cu,docRange(configDoc,0,before.length),JSON.stringify(raw,null,2)+'\n');
  for(const {doc,changes} of plan)for(const x of changes)edit.replace(doc.uri,docRange(doc,x.at,x.end),x.name);
  if(action==='newFolder'){
    await fs.mkdir(path.join(root,to));
    return '已新建 '+to;
  }
  if(creating){
    const content=templates.fileText(to,action);
    edit.createFile(uri(root,to),{overwrite:false,ignoreIfExists:false,contents:Buffer.from(content)});
  }else if(action==='renameFile')edit.renameFile(file,uri(root,to),{overwrite:false,ignoreIfExists:false});
  if(creating||changed||plan.length||action==='renameFile'){
    if(!await v.workspace.applyEdit(edit))throw Error('更改未完成，请核对文件权限和工程清单。');
    for(const doc of [...plan.map(x=>x.doc),...(changed?[configDoc]:[])]){
      if(doc.isDirty&&!await doc.save())throw Error('请保存并核对 '+doc.fileName);
    }
  }
  if(action==='deleteFolder'){
    try{await fs.rmdir(file.fsPath);}
    catch(e){
      if(changed&&!configDoc.isDirty&&JSON.stringify(JSON.parse(configDoc.getText()))===JSON.stringify(raw)){
        const rollback=new v.WorkspaceEdit();
        rollback.replace(cu,docRange(configDoc,0,configDoc.getText().length),before);
        if(await v.workspace.applyEdit(rollback))await configDoc.save();
      }
      throw Error('目录已改变或不可删除，请刷新后重试。');
    }
  }
  if(to)await v.window.showTextDocument(uri(root,to),{preview:false});
  return creating?'已加入 '+to:action==='renameFile'?'已改名 '+to+'，更新 '+plan.length+' 份文件中的引用。':
    folder?'已删除空文件夹 '+from:'已从工程移除 '+from+'，磁盘文件已保留。';
}
function attach(ctx,dirs,ui,out,refresh){
  let working=false;
  for(const action of Object.keys(kinds))ctx.subscriptions.push(v.commands.registerCommand('stcAssistant.tree.'+action,async node=>{
    const root=dirs().find(d=>d===node?.projectDir);
    const ready=()=>!!root&&dirs().includes(root)&&!ui.busy();
    if(!ready()||working){v.window.showWarningMessage('请在空闲时从项目文件树选择操作。');return;}
    working=true;
    try{const msg=await perform(root,node,action,ready);if(msg)out.info(msg);return msg;}
    catch(e){v.window.showErrorMessage('STC助手 · '+e.message);}
    finally{working=false;refresh();}
  }));
}
module.exports={attach,perform,leaf,change,changesIn,guard,exists,addFile,enlisted,rewrite,docRange};
