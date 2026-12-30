'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path'),templates=require('./templates');
const p=require('./project');
const kinds={newC:'C 源文件',newH:'头文件',newFolder:'文件夹',deleteFolder:'删除空文件夹',renameFile:'重命名文件',removeFile:'从工程移除'};
const uri=(root,name)=>v.Uri.file(path.join(root,name));
const rules=require('./project-rules');
const {equals,reason,leaf,change,changesIn,guard,exists,addFile,enlisted}=rules;
const buffer=(root,file)=>v.workspace.textDocuments.find(d=>d.uri.scheme==='file'&&equals(d.uri.fsPath,path.join(root,file)))?.getText();
async function documents(root,edits){
  const result=[];
  for(const {file,text,changes,saveAs} of edits){
    const doc=await v.workspace.openTextDocument(uri(root,file));
    if(doc.isDirty||text!==doc.getText())throw Error('请先检查编码并保存 '+file+'。');
    result.push({doc,changes,saveAs,version:doc.version});
  }
  return result;
}
async function rewrite(root,cfg,from,to,move){
  return documents(root,await rules.references(root,cfg,from,to,move,f=>buffer(root,f)));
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
module.exports={attach,perform,leaf,change,changesIn,guard,exists,addFile,enlisted,rewrite,docRange,documents,buffer};
