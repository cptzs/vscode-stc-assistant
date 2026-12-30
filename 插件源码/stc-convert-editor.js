'use strict';
// The panel receives short-lived IDs and summaries only. Source texts, target
// paths and edits are always taken from the local, revalidated project.
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const p=require('./project'),service=require('./stc-project-service'),rules=require('./project-rules');
const conversion=require('./stc-convert'),compat=require('./stc-compat');
const stale='工程或预览已变化，请重新预览转换。';
const stripBom=s=>s.replace(/^\uFEFF/,'');
const normalized=s=>stripBom(s).replace(/\r\n/g,'\n');

function create(root,ready,confirm=(...args)=>v.window.showWarningMessage(...args)){
  const scheme='stc-conversion-'+randomUUID(),buffers=new Map();
  let preview,provider;
  const uri=name=>v.Uri.file(path.join(root,name));
  const open=name=>v.workspace.textDocuments.find(d=>!d.isClosed&&d.uri.scheme==='file'&&p.key(d.uri.fsPath)===p.key(path.join(root,name)));
  function reset(){
    preview=undefined;buffers.clear();
  }
  function ensure(){
    if(!ready()||!v.workspace.isTrusted)throw Error('请在可信工程中结束编译、下载或调试，再预览转换。');
  }
  function revisions(names,versions=new Map()){
    for(const name of names){
      const doc=open(name),last=versions.get(name);
      if(doc?.isDirty)throw Error('请先保存 '+name+' 的修改，再预览转换。');
      if(last&&(last.doc!==doc||last.version!==doc.version))throw Error(stale);
      if(doc)versions.set(name,{doc,version:doc.version});
    }
    return versions;
  }
  async function capture(stamp){
    ensure();
    const data=await service.inspect(root);
    if(stamp!==data.stamp)throw Error(stale);
    const names=[service.configFile,...data.files];
    const versions=revisions(names);
    const hash=createHash('sha256').update(await fs.readFile(uri(service.configFile).fsPath));
    const snap=await p.snapshot(root);
    for(const file of snap.files){
      if(!file.synthetic)hash.update(JSON.stringify([file.path,file.content]));
    }
    const plan=conversion.plan(snap,{ensureHeader:true});
    const seen=new Set();
    for(const f of plan.files){
      const name=p.safe(f.path);
      if(name!==f.path||seen.has(p.key(name))||!/\.[ch]$/i.test(name))throw Error(stale);
      seen.add(p.key(name));
      if(f.before===null){
        if(name!==compat.file||open(name)||await rules.exists(uri(name).fsPath))throw Error('兼容头文件已存在或正在编辑，请重新预览。');
        rules.enlisted(snap.config.raw,name);
      }else{
        if(!names.includes(name))throw Error(stale);
        await service.guard(root,name);
        const raw=await fs.readFile(uri(name).fsPath);
        if(!raw.equals(Buffer.from(f.before)))throw Error('请确认 '+name+' 已按 UTF-8 保存，并重新预览。');
      }
    }
    revisions(names,versions);
    ensure();
    return {plan,stamp,names,versions,digest:hash.update(JSON.stringify(plan)).digest('hex')};
  }
  function summary(stamp){
    if(!preview||stamp!==preview.stamp){reset();return;}
    const {token,plan:{files,issues,count}}=preview;
    return {token,issues,count,files:files.map(f=>({path:f.path,create:f.before===null,changes:f.changes}))};
  }
  async function diff(entry,index){
    if(!Number.isInteger(index)||!entry.plan.files[index])throw Error(stale);
    const f=entry.plan.files[index];
    provider??=v.workspace.registerTextDocumentContentProvider(scheme,{
      provideTextDocumentContent:u=>buffers.get(u.toString())
    });
    function side(name,text){
      const u=v.Uri.from({scheme,path:'/'+entry.token+'/'+name+'/'+f.path});
      buffers.set(u.toString(),stripBom(text));return u;
    }
    await v.commands.executeCommand('vscode.diff',side('before',f.before??''),side('after',f.after),
      f.path+' · 兼容宏转换预览',{viewColumn:v.ViewColumn.Beside,preview:true,preserveFocus:true});
  }
  async function apply(entry){
    const {files,issues}=entry.plan;
    if(!files.length||issues.some(i=>i.blocking))throw Error('当前预览没有可应用的转换。');
    const label='应用转换';
    const detail=[root,...files.map(f=>(f.before===null?'新增  ':'修改  ')+f.path),
      ...(issues.length?['保留 '+issues.length+' 条未转换的声明。']:[]),
      '将作为一次工作区编辑应用并保存。可在编辑器中撤销。'].join('\n');
    if(await confirm('应用兼容宏转换到 '+files.length+' 个文件？',{modal:true,detail},label)!==label)
      return '已取消转换，未修改文件。';
    ensure();
    revisions(entry.names,entry.versions);
    const docs=[];
    for(const f of files)if(f.before!==null){
      await service.guard(root,f.path);
      const doc=await v.workspace.openTextDocument(uri(f.path));
      if(doc.isDirty||normalized(doc.getText())!==normalized(f.before))throw Error(stale);
      docs.push({f,doc,version:doc.version});
    }
    const again=await capture(entry.stamp);
    if(entry.digest!==again.digest)throw Error(stale);
    revisions(entry.names,entry.versions);
    const edit=new v.WorkspaceEdit();
    // Create first, without overwriting. A concurrent creation must stop the
    // workspace edit before any source file references that new header.
    for(const f of files)if(f.before===null)
      edit.createFile(uri(f.path),{overwrite:false,ignoreIfExists:false,contents:Buffer.from(f.after)});
    for(const {f,doc,version} of docs){
      if(doc.isDirty||doc.isClosed||doc.version!==version)throw Error(stale);
      edit.replace(doc.uri,new v.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),stripBom(f.after));
    }
    ensure();
    if(!await v.workspace.applyEdit(edit))throw Error('工作区未完成转换，请检查文件权限与磁盘内容。');
    for(const {f} of docs){
      const doc=open(f.path);
      if(!doc||normalized(doc.getText())!==normalized(f.after)||doc.isDirty&&!await doc.save())
        throw Error('转换编辑已提交，请核对并保存 '+f.path+' 及其他未保存文件。');
    }
    return '已转换并保存 '+files.length+' 个文件。请用 F7 检查编译结果。';
  }
  async function handle(m){
    ensure();
    if(m.action==='compatPreview'){
      reset();preview={...await capture(m.stamp),token:randomUUID()};
      return '预览未修改文件。';
    }
    if(!preview||m.token!==preview.token||m.stamp!==preview.stamp)throw Error(stale);
    const entry=preview;
    if(m.action==='compatDiff'){
      await diff(entry,m.index);
      return '已打开只读差异。';
    }
    reset();
    if(m.action==='compatCancel')return '已取消预览，未修改文件。';
    if(m.action==='compatApply')return apply(entry);
    throw Error('无法识别的转换操作。');
  }
  return {handle,summary,reset,dispose(){reset();provider?.dispose();}};
}
module.exports={create};
