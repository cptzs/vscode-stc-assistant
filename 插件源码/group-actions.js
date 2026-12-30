'use strict';
// Private tree transfer. File contents and paths never come from an external drop.
const v=require('vscode'),p=require('./project'),path=require('node:path'),crypto=require('node:crypto');
const tree=require('./tree-actions'),it=require('./project-items');
const mime='application/vnd.mcuassistant.project-files';
const allowed=n=>['stcSource','stcLibrary'].includes(n?.contextValue)&&n.resourceUri?.scheme==='file';
const relative=n=>p.safe(p.slash(path.relative(n.projectDir,n.resourceUri.fsPath)));
const same=(a,b)=>!!a&&!!b&&p.key(a)===p.key(b);
function dragDrop(move,report){
  let pending;
  return {
    dragMimeTypes:[mime],dropMimeTypes:[mime],
    handleDrag(nodes,transfer,token){
      pending=undefined;
      if(token?.isCancellationRequested||!nodes.length||!nodes.every(allowed))return;
      const root=nodes[0].projectDir;
      if(!nodes.every(n=>same(n.projectDir,root)))return;
      pending={id:crypto.randomUUID(),root,entries:nodes.map(n=>({file:relative(n),from:n.group||''}))};
      transfer.set(mime,new v.DataTransferItem(pending.id));
    },
    async handleDrop(target,transfer,token){
      const drag=pending;pending=undefined;
      if(!drag||!target||token?.isCancellationRequested)return;
      try{
        const item=transfer.get(mime);
        if(!item||await item.asString()!==drag.id||token?.isCancellationRequested)return;
        if(!same(target.projectDir,drag.root))throw Error('只能在同一个工程内调整分组。');
        const group=target.contextValue==='stcProject'?'':target.contextValue==='stcGroup'||allowed(target)?target.group:undefined;
        if(group===undefined)throw Error('请拖到文件分组，或拖到工程名取消分组。');
        const changed=drag.entries.filter(x=>x.from!==group);
        if(!changed.length)return;
        return await move(drag.root,data=>{
          if(token?.isCancellationRequested)return;
          const owners=new Map(data.groups.flatMap(g=>g.files.map(f=>[p.key(f),g.name])));
          if(changed.some(x=>(owners.get(p.key(x.file))||'')!==x.from))throw Error(it.stale);
          return {action:'assign',files:changed.map(x=>x.file),group};
        });
      }catch(e){report(e);}
    }
  };
}
const actions=['newGroup','renameGroup','dropGroup','groupC','groupH','groupModule','groupAdd','trashFile'];
function memberPath(data,g,kind){
  const ext=kind==='groupH'?'.h':'.c';
  const preferred=g.files.filter(f=>f.toLowerCase().endsWith(ext));
  const use=preferred.length?preferred:g.files;
  const counts=new Map();
  for(const f of use){
    const dir=path.posix.dirname(f);
    counts.set(dir,(counts.get(dir)||0)+1);
  }
  return [...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a))[0]||
    (kind==='groupH'?['include','Sources/inc','drivers','src']:['drivers','src','Sources']).find(d=>data.folders.includes(d))||'.';
}
function newItem(data,kind,text){
  const n=p.safe(text),folder=path.posix.dirname(n),name=path.posix.basename(n);
  if(!data.folders.includes(folder)||n!==p.slash(text))throw Error('请填写工程内现有目录及文件名。');
  if(kind==='groupModule')it.moduleFiles(folder,name,'module');
  else tree.leaf(name,kind==='groupH'?'.h':'.c');
  return {name,folder};
}
function check(fn){return text=>{try{fn(text);}catch(e){return e.message;}};}
async function prepare(data,node,action,prompt=v.window){
  const group=node.group;
  if(action==='trashFile'){
    if(!allowed(node))throw Error('请选择一个工程文件。');
    return {action,file:relative(node)};
  }
  if(action==='newGroup'){
    if(node.contextValue!=='stcProject')throw Error('请从工程根节点创建分组。');
  }else if(node.contextValue!=='stcGroup'||!data.groups.some(g=>g.name===group))throw Error(it.stale);
  if(action==='newGroup'||action==='renameGroup'){
    const value=action==='newGroup'?'':group;
    const name=await prompt.showInputBox({title:value?'重命名分组':'新建文件分组',value,valueSelection:[0,value.length],
      prompt:'文件分组不改变磁盘目录和编译顺序。',validateInput:check(n=>{
        p.label(n);if(data.groups.some(g=>g.name!==value&&g.name.toLowerCase()===n.toLowerCase()))throw Error('已有同名分组。');
      })});
    return name&&name!==value?{action,group,name}:undefined;
  }
  if(action==='dropGroup'){
    const label='删除分组';
    if(await prompt.showWarningMessage('删除分组“'+group+'”？',{modal:true,detail:'文件会回到原目录显示，仍参与编译。磁盘文件不会被删除。'},label)===label)
      return {action,group};
    return;
  }
  const g=data.groups.find(g=>g.name===group),folder=memberPath(data,g,action);
  if(action==='groupAdd')return {action:'add',folder,group};
  const value=folder==='.'?'':folder+'/';
  const kind={groupC:'newC',groupH:'newH',groupModule:'module'}[action];
  const type={newC:'C 源文件',newH:'头文件',module:'成对模块'}[kind];
  if(!type)throw Error('无效的分组操作。');
  const text=await prompt.showInputBox({title:group+' · 新建'+type,value,valueSelection:[value.length,value.length],
    prompt:'输入文件名或修改现有目录前缀，扩展名自动补全。例如 drivers/uart。',validateInput:check(n=>newItem(data,action,n))});
  if(text)return {action:kind,group,...newItem(data,action,text)};
}
function attach(ctx,manager){
  const report=e=>v.window.showErrorMessage('STC助手 · '+e.message);
  for(const action of actions)ctx.subscriptions.push(v.commands.registerCommand('stcAssistant.tree.'+action,async(node,selection)=>{
    if(!node?.projectDir||!v.workspace.isTrusted)return;
    try{
      if(action==='trashFile'&&Array.isArray(selection)&&selection.length>1)throw Error('磁盘删除每次仅限一个文件，请先取消多选。');
      return await manager.direct(node.projectDir,data=>prepare(data,node,action));
    }catch(e){report(e);}
  }));
  return dragDrop(manager.direct,report);
}
module.exports={attach,dragDrop,prepare,newItem,memberPath,mime,actions};
