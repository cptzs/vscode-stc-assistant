'use strict';
// Profile-local tool selections. Do not rewrite user settings or PATH.
const path=require('node:path'),fs=require('node:fs'),{randomUUID}=require('node:crypto');
const env=require('./stm-environment');
const file=home=>path.join(home,'managed-tools.json');
function load(home){
  try{return JSON.parse(fs.readFileSync(file(home),'utf8'));}
  catch(e){if(e.code==='ENOENT')return {};throw e;}
}
function resolve(home,tools){
  const result={...tools};
  if(!home)return result;
  const map=load(home);
  for(const {id,relative,files} of env.entries(home)){
    const item=map[id];
    if(!item||item.base!==(tools[id]||'')||typeof item.root!=='string'||!path.isAbsolute(item.root))continue;
    if(!path.basename(item.root).startsWith(id+'-'+files[0].sha.slice(0,8)+'-'))continue;
    try{
      if(fs.readFileSync(path.join(item.root,'.ready'),'utf8')!==files.map(f=>f.sha).join('\n'))continue;
    }catch{continue;}
    result[id]=path.join(item.root,relative);
  }
  return result;
}
async function save(home,tools,updates){
  const map=load(home);
  for(const {id,relative} of env.entries(home)){
    if(!Object.hasOwn(updates,id))continue;
    const exe=updates[id];
    let root=exe;
    for(const part of relative.split('/').filter(Boolean))root=path.dirname(root);
    map[id]={root,base:tools[id]||''};
  }
  const filename=file(home),tmp=filename+'.'+randomUUID()+'.tmp';
  await fs.promises.mkdir(home,{recursive:true});
  await fs.promises.writeFile(tmp,JSON.stringify(map,null,2)+'\n',{flag:'wx'});
  await fs.promises.rename(tmp,filename);
}
function provider(ext,root){
  const updates={},items=env.entries(root,(id,exe)=>{updates[id]=exe;});
  return {items,commit:()=>save(ext.storage,ext.tools,updates),
    async inspect(arch){
      const tools=resolve(ext.storage,ext.tools);
      const rows=await env.inspect(tools,arch);
      return rows.map(r=>r.path&&tools[r.id]!==ext.tools[r.id]?{...r,version:items.find(i=>i.id===r.id).version}:r);
    }};
}
module.exports={resolve,save,provider};
