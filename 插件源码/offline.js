'use strict';
// Resolve verified private cache entries first, then optional local build assets.
const path=require('node:path'),fs=require('node:fs/promises');
const {sha}=require('./distribution');
const root=path.join(__dirname,'offline');
async function manifest(){
  const bytes=await fs.readFile(path.join(root,'include-manifest.json'));
  if(sha(bytes)!=='127b828098e3080a1bf7a73f7331b5edfab22354cdaf110b9c184630a8372575')
    throw Error('头文件校验清单异常，请重新安装 VSIX。');
  return JSON.parse(bytes);
}
async function ordinary(dir){
  const st=await fs.lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(st&&!st.isDirectory())throw Error('资源缓存需要普通目录。');
  return !!st;
}
async function verified(dir,name,digest){
  if(!digest||!(/^(?:[A-Z0-9]+\.H|version\.txt)$/.test(name)))throw Error('无效的资源名。');
  if(!await ordinary(dir))return;
  const file=path.join(dir,name);
  const st=await fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!st)return;
  if(!st.isFile()||st.nlink!==1)throw Error('头文件缓存需要普通文件。');
  if(st.size>512*1024)return;
  const bytes=await fs.readFile(file);
  if(sha(bytes)===digest)return bytes;
}
async function readHeader(base,name){
  const {files}=await manifest();
  const data=(base&&await verified(path.join(base,'include'),name,files[name]))||
    await verified(path.join(root,'include'),name,files[name]);
  return data?.toString('utf8');
}
async function inspect(base){
  const {version,files}=await manifest(),items=[];
  for(const [name,digest] of Object.entries(files)){
    if(name==='version.txt')continue;
    const cached=await verified(path.join(base,'include'),name,digest);
    const data=cached||await verified(path.join(root,'include'),name,digest);
    items.push({name,data,cached:!!cached});
  }
  return {version,files,items};
}
async function headers(base,supplied=new Map()){
  const {version,files,items}=await inspect(base);
  const dest=path.join(base,'include');
  items.push({name:'version.txt',data:Buffer.from(version)});
  for(const item of items){
    item.data??=supplied.get(item.name);
    if(!item.data||sha(item.data)!==files[item.name])
      throw Error('缺少或无法校验 '+item.name+'，请运行“STC助手：检查并部署官方资源”。');
  }
  await fs.mkdir(dest,{recursive:true});
  for(const {name,data} of items){
    if(await verified(dest,name,files[name]))continue;
    await fs.writeFile(path.join(dest,name),data);
  }
  return version;
}
module.exports={headers,root,readHeader,inspect,manifest};
