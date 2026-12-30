'use strict';
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const uri=(dir,rel='.')=>v.Uri.file(path.join(dir,rel));
async function projectRow(dir,metadata){
  const item=new v.TreeItem(path.basename(dir),v.TreeItemCollapsibleState.Expanded);
  const m=await metadata(dir).catch(()=>null);
  item.description=m?.part||'配置异常';
  if(m)try{
    const settings=require('./stm-settings');
    settings.validateGroups(m);
    item.groups=m.groups||[];
    item.hidden=new Set([...settings.settings(m).excluded,...item.groups.flatMap(g=>g.files)]);
  }catch{item.description='分组或编译配置异常';}
  item.iconPath=new v.ThemeIcon('circuit-board');
  item.contextValue='mcuProject';item.projectDir=dir;item.stmFolder=dir;item.resourceUri=uri(dir);
  return item;
}
async function items(node){
  if(node.members)return node.members.map(file=>{
    const item=new v.TreeItem(path.basename(file),v.TreeItemCollapsibleState.None);
    item.projectDir=node.projectDir;item.resourceUri=uri(node.projectDir,file);item.description=path.dirname(file);
    item.command={command:'vscode.open',arguments:[item.resourceUri],title:'打开文件'};
    return item;
  });
  const groups=(node.groups||[]).map(g=>{
    const item=new v.TreeItem(g.name,v.TreeItemCollapsibleState.Expanded);
    item.members=g.files;item.stmFolder=node.stmFolder;item.projectDir=node.projectDir;item.iconPath=new v.ThemeIcon('folder-library');
    return item;
  });
  const files=(await fs.readdir(node.stmFolder,{withFileTypes:true})).filter(f=>
    !node.hidden?.has(path.relative(node.projectDir,path.join(node.stmFolder,f.name)).split(path.sep).join('/')));
  return groups.concat(files.filter(f=>!f.name.startsWith('.')&&(f.isDirectory()||f.isFile()&&
    /\.(?:c|h|s|cpp|hpp|cc|inc|cmake|txt|ld|ioc|json|hex|elf|bin|map|ihx|rel)$/i.test(f.name)))
    .sort((a,b)=>Number(b.isDirectory())-Number(a.isDirectory())||a.name.localeCompare(b.name))
    .map(f=>{
      const resource=uri(node.stmFolder,f.name);
      const item=new v.TreeItem(resource,f.isDirectory()?v.TreeItemCollapsibleState.Collapsed:v.TreeItemCollapsibleState.None);
      item.projectDir=node.projectDir;
      if(f.isDirectory()){item.stmFolder=resource.fsPath;item.hidden=node.hidden;}
      else item.command={command:'vscode.open',arguments:[resource],title:'打开文件'};
      return item;
    }));
}
module.exports={root:projectRow,children:items};
