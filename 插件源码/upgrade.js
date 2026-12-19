'use strict';
// The old extension ID is used only to locate the previous installation and
// recognize its C/C++ provider. Never execute code out of the old directory.
const path=require('node:path'),fs=require('node:fs/promises');
const dist=require('./distribution'),offline=require('./offline');
const legacyId='mcu-classroom.stc-classroom';
const currentId='lidranger.stc-assistant';

function options(workspace,uri){
  const config=workspace.getConfiguration('stcAssistant',uri);
  return {get(name,fallback){
    const keys=['autoDeploy','autoHeaders','systemPortsOnly'].includes(name)
      ?['globalValue']:['workspaceFolderValue','workspaceValue','globalValue'];
    const current=config.inspect?.(name);
    if(current&&!keys.some(k=>current[k]!==undefined)){
      const old=workspace.getConfiguration('stcClass',uri).inspect?.(name);
      for(const key of keys)if(old?.[key]!==undefined)return old[key];
    }
    return config.get(name,fallback);
  }};
}

function aliases(ctx,commands){
  for(const {command} of ctx.extension.packageJSON.contributes.commands){
    if(!command.startsWith('stcAssistant.'))continue;
    const old=command.replace(/^stcAssistant\./,'stcClass.');
    ctx.subscriptions.push(commands.registerCommand(old,(...args)=>commands.executeCommand(command,...args)));
  }
}

async function stat(file){
  try{return await fs.lstat(file);}
  catch(e){if(e.code!=='ENOENT')throw e;}
}
async function directory(base,segments,create=false){
  let dir=base;
  for(const part of segments){
    dir=path.join(dir,part);
    if(create)await fs.mkdir(dir).catch(e=>{if(e.code!=='EEXIST')throw e;});
    if(!(await stat(dir))?.isDirectory())return;
  }
  return dir;
}
async function read(dir,name,hash,max){
  if(!dir)return;
  const file=path.join(dir,name),s=await stat(file);
  if(!s?.isFile()||s.nlink!==1||s.size>max)return;
  const data=await fs.readFile(file);
  if(dist.sha(data)===hash)return data;
}
async function copyGroup(parent,from,to,items,limit){
  const source=await directory(parent,[legacyId,...from]);
  if(!source)return 0;
  const pending=[];
  for(const [name,digest] of Object.entries(items)){
    const dest=path.join(parent,currentId,...to,name);
    if(await stat(dest))continue;
    const data=await read(source,name,digest,limit);
    if(data)pending.push([name,data]);
    else if(name.endsWith('.mjs'))return 0;
  }
  if(!pending.length)return 0;
  const dest=await directory(parent,[currentId,...to],true);
  if(!dest)return 0;
  let count=0;
  for(const [name,data] of pending){
    try{await fs.writeFile(path.join(dest,name),data,{flag:'wx'});count++;}
    catch(e){if(e.code!=='EEXIST')throw e;}
  }
  return count;
}
async function migrate(uri){
  // Desktop VS Code exposes a local profile via vscode-userdata, while
  // other extension hosts can use a regular file URI.
  if(!['file','vscode-userdata'].includes(uri?.scheme))return 0;
  const home=uri.fsPath;
  if(!path.isAbsolute(home)||path.basename(home)!==currentId)return 0;
  const parent=path.dirname(home);
  if(!await directory(parent,[legacyId]))return 0;
  const p=dist.pinned,tool=['toolchains',path.basename(dist.location(home,p))];
  const scripts={'build_project.mjs':p.project,'build_lib.mjs':p.library};
  const {files}=await offline.manifest();
  const count=await copyGroup(parent,tool,tool,scripts,16*1024*1024);
  return count+await copyGroup(parent,['include'],['include'],files,512*1024);
}
module.exports={legacyId,currentId,options,aliases,migrate};
