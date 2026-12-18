'use strict';
// Verify the bundled register headers before publishing them to the editor.
const path=require('node:path'),fs=require('node:fs/promises');
const {sha}=require('./distribution');
const root=path.join(__dirname,'offline');
async function verifiedHeaders(){
  const hash='127b828098e3080a1bf7a73f7331b5edfab22354cdaf110b9c184630a8372575';
  const manifest=await fs.readFile(path.join(root,'include-manifest.json'));
  if(sha(manifest)!==hash)throw Error('离线资源目录校验失败，请重装本版 VSIX。');
  const {version,files:entries}=JSON.parse(manifest);
  const data=new Map();
  for(const [name,expected] of Object.entries(entries)){
    if(!/^[a-zA-Z0-9_.-]+$/.test(name)||name.includes('..'))throw Error('离线资源名异常。');
    const file=path.join(root,'include',name);
    if(!(await fs.lstat(file)).isFile())throw Error('请检查离线资源 '+name);
    const buf=await fs.readFile(file);
    if(sha(buf)!==expected)throw Error('离线资源内容异常 '+name);
    data.set(name,buf);
  }
  return {version,data};
}
async function headers(base){
  const {version,data}=await verifiedHeaders();
  const dest=path.join(base,'include');
  await fs.mkdir(dest,{recursive:true});
  if(!(await fs.lstat(dest)).isDirectory())throw Error('头文件缓存目录异常。');
  for(const [name,bytes] of data){
    const file=path.join(dest,name);
    const st=await fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
    if(st&&(!st.isFile()||st.nlink!==1))throw Error('头文件缓存需为普通文件。');
    if(st&&sha(await fs.readFile(file))===sha(bytes))continue;
    await fs.writeFile(file,bytes);
  }
  return version;
}
module.exports={headers,root};
