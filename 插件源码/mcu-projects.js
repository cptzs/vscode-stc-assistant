'use strict';
const path=require('node:path'),fs=require('node:fs/promises'),catalog=require('./platforms.json');
function invalid(projectCode,message){throw Object.assign(Error(message),{projectCode});}
// A deliberate GUI selection is exact. CLI invocation from a source subdirectory can walk up.
async function identify(from,{parents=false}={}){
  let dir=await fs.realpath(from);
  const names=Object.values(catalog).map(p=>p.manifest);
  if(!(await fs.stat(dir)).isDirectory()){
    if(!names.includes(path.basename(from).toLowerCase())||!(await fs.lstat(from)).isFile())
      invalid('PROJECT','请选择工程文件夹，或选择 '+names.join(' / ')+'。');
    dir=path.dirname(dir);
  }
  for(;;){
    const entries=await fs.readdir(dir,{withFileTypes:true});
    const matches=entries.filter(e=>names.includes(e.name.toLowerCase()));
    if(matches.length>1)invalid('CONFLICT','同一目录有多个工程描述文件，请仅保留一个工程清单。');
    if(matches.length){
      if(!matches[0].isFile())invalid('PROJECT','工程清单必须为普通文件。');
      return {dir,key:Object.keys(catalog).find(k=>catalog[k].manifest===matches[0].name.toLowerCase())};
    }
    if(!parents||path.dirname(dir)===dir)invalid('NO_PROJECT','未找到 '+names.join(' 或 ')+'，请选择助手工程根目录。');
    dir=path.dirname(dir);
  }
}
const key=dir=>path.resolve(dir).toLowerCase();
// Publish a complete scan at once. A conflict blocks even an enclosing project.
function index(providers){
  const claims=new Map();
  for(const provider of providers)for(const dir of provider.dirs()){
    const k=key(dir),prev=claims.get(k);
    if(!prev)claims.set(k,{dir,provider});
    else if(prev.provider!==provider)prev.provider=undefined;
  }
  const roots=[...claims.values()].sort((a,b)=>b.dir.length-a.dir.length);
  return {
    dirs:()=>roots.filter(row=>row.provider).map(row=>row.dir),
    owner:dir=>dir?claims.get(key(dir))?.provider:undefined,
    conflicts:roots.filter(row=>!row.provider).map(row=>row.dir),
    locate(file){
      let dir=key(file);
      for(;;){
        const row=claims.get(dir);
        if(row)return row.provider?row.dir:undefined;
        const parent=path.dirname(dir);
        if(parent===dir)return;
        dir=parent;
      }
    }
  };
}
module.exports={index,identify};
