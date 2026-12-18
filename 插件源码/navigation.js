'use strict';
const v=require('vscode'),p=require('./project'),path=require('node:path'),fs=require('node:fs/promises');
const uri=(dir,rel='.')=>v.Uri.file(path.join(dir,rel));
const exists=async(file,folder=false)=>{
  try{const st=await fs.lstat(file);return folder?st.isDirectory():st.isFile();}catch{return false;}
};
// File nodes follow the actual, case-insensitive project layout. Stable IDs preserve expansion on build.
function structure(dir,cfg,extra){
  const root={rel:'',children:new Map()};
  function add(rel,folder=false){
    if(!rel||rel==='.')return;
    const parts=p.slash(rel).split('/');
    let at=root;
    for(const [i,name] of parts.entries()){
      const key=name.toLowerCase();
      if(!at.children.has(key)){
        const child={name,rel:at.rel?at.rel+'/'+name:name};
        if(folder||i<parts.length-1)child.children=new Map();
        at.children.set(key,child);
      }
      at=at.children.get(key);
    }
  }
  const active=new Map([...cfg.sources,...cfg.headers,...cfg.libraries].map(s=>[p.key(s),s]));
  const groups=(cfg.raw?.groups||[]).map(g=>{
    const item=new v.TreeItem(g.name,v.TreeItemCollapsibleState.Expanded);
    item.id='group:'+p.key(dir)+':'+g.name;
    item.group=g.name;item.projectDir=dir;item.resourceUri=uri(dir);
    item.contextValue='stcGroup';item.iconPath=new v.ThemeIcon('library');
    item.tooltip='拖入工程文件调整分组，右键新建、添加或管理分组。';
    item.children=[];
    for(const name of g.files){
      const k=p.key(p.safe(name)),file=active.get(k);
      if(!file)continue;
      active.delete(k);
      const child=source(file,path.posix.basename(file));
      child.description=path.posix.dirname(file)==='.'?'':path.posix.dirname(file);
      child.group=g.name;item.children.push(child);
    }
    return item;
  });
  function source(rel,name){
    const u=uri(dir,rel),item=new v.TreeItem(name,v.TreeItemCollapsibleState.None);
    item.id='file:'+p.key(u.fsPath);item.resourceUri=u;item.projectDir=dir;
    item.tooltip=u.fsPath;item.iconPath=v.ThemeIcon.File;
    item.contextValue=/\.lib$/i.test(rel)?'stcLibrary':'stcSource';
    item.command={title:'打开文件',command:'vscode.open',arguments:[u]};
    return item;
  }
  // Once grouping is in use, create only the directory branches needed by
  // ungrouped entries. The manager still shows the full physical layout.
  if(!groups.some(g=>g.children.length)){
    for(const d of cfg.directories||[])add(d,true);
    for(const inc of cfg.includePaths)add(inc,true);
  }
  for(const file of [...active.values(),'stc.json',...extra])add(file);
  const sort=(a,b)=>Number(!!b.children)-Number(!!a.children)||
    (Number(b.name==='src')-Number(a.name==='src'))||
    (Number(a.name==='build')-Number(b.name==='build'))||
    a.name.localeCompare(b.name,'zh-CN',{numeric:true});
  const library=new Set(cfg.libraries.map(p.key)),incs=cfg.includePaths.map(p.key);
  function rows(parent){
    return [...parent.children.values()].sort(sort).map(n=>{
      const folder=!!n.children,rel=n.rel;
      const state=folder?(rel==='build'||rel.includes('/')?v.TreeItemCollapsibleState.Collapsed:v.TreeItemCollapsibleState.Expanded):v.TreeItemCollapsibleState.None;
      const u=uri(dir,rel),item=new v.TreeItem(n.name,state);
      item.id='file:'+p.key(u.fsPath);
      item.resourceUri=u;item.projectDir=dir;
      item.contextValue=/^build(?:\/|$)/i.test(rel)?'stcOutput':folder?'stcFolder':/\.[ch]$/i.test(rel)?'stcSource':'stcFile';
      item.tooltip=u.fsPath;
      if(folder){
        item.children=rows(n);item.iconPath=v.ThemeIcon.Folder;
        const i=incs.indexOf(p.key(rel));if(i>=0)item.tooltip+='\n头文件搜索顺序 '+(i+1);
      }else{
        item.iconPath=v.ThemeIcon.File;
        item.command={title:'打开文件',command:'vscode.open',arguments:[u]};
        if(library.has(p.key(rel))){item.contextValue='stcLibrary';item.tooltip+='\n参与链接的静态库';}
      }
      return item;
    });
  }
  return [...groups,...rows(root)];
}
async function projectRow(dir){
  const name=path.basename(dir)||dir;
  const row=new v.TreeItem(name,v.TreeItemCollapsibleState.Expanded);
  row.id='project:'+p.key(dir);row.projectDir=dir;row.resourceUri=uri(dir);
  row.iconPath=new v.ThemeIcon('circuit-board');row.contextValue='stcProject';row.tooltip=dir;
  const extra=[];
  if(await exists(path.join(dir,'stc.download.json')))extra.push('stc.download.json');
  let cfg;
  try{
    cfg=await p.config(dir,{allowEmpty:true});
    if(cfg.raw.name)row.label=cfg.raw.name;
    if(p.key(row.label)!==p.key(cfg.target))row.description=cfg.target;
    const build=path.join(dir,'build');
    if(await exists(build,true)){
      const files=await fs.readdir(build,{withFileTypes:true});
      for(const f of files)if(f.isFile()&&(/\.lib$/i.test(f.name)||f.name===cfg.target+'.hex'||cfg.chip.edata&&f.name==='stc.debug.json'))extra.push('build/'+f.name);
    }
  }catch(e){
    cfg={sources:[],headers:[],libraries:[],includePaths:[]};
    row.description='配置异常';row.tooltip+='\n'+e.message;row.iconPath=new v.ThemeIcon('warning');
  }
  row.children=structure(dir,cfg,extra);
  return row;
}
function tree(ctx,dirs,select,dragAndDropController){
  const change=new v.EventEmitter();
  const provider={
    getTreeItem:item=>item,
    getChildren:node=>node?(node.children||[]):Promise.all(dirs().map(projectRow)),
    onDidChangeTreeData:change.event
  };
  const view=v.window.createTreeView('stcAssistant.files',{treeDataProvider:provider,showCollapseAll:true,canSelectMany:true,dragAndDropController});
  ctx.subscriptions.push(view,change,view.onDidChangeSelection(e=>{
    const dir=e.selection[0]?.projectDir;
    if(dir)select(dir);
  }));
  return ()=>change.fire(undefined);
}
module.exports={tree,structure,projectRow};
