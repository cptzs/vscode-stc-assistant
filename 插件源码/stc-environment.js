'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const dist=require('./distribution'),offline=require('./offline'),resources=require('./resources');
const zlib=require('node:zlib'),{promisify}=require('node:util');
function create(home,tools,changed){
  const entry=dist.pinned,dir=dist.location(home,entry);
  async function encode(){
    const {items}=await offline.inspect(home);
    const files=[...await Promise.all(['build_project.mjs','build_lib.mjs'].map(f=>fs.readFile(path.join(dir,f)))),...items.map(x=>x.data)];
    const bytes=await promisify(zlib.gzip)(JSON.stringify(files.map(x=>x?.toString('base64'))));
    await decode(bytes);
    return bytes;
  }
  async function decode(bytes){
    const list=JSON.parse((await promisify(zlib.gunzip)(bytes,{maxOutputLength:32*1024*1024})).toString('utf8'));
    const {items,files}=await offline.inspect(home);
    const hashes=[entry.project,entry.library,...items.map(i=>files[i.name])];
    if(!Array.isArray(list)||list.length!==hashes.length)throw Error('STC 离线资源数量不符。');
    const [main,lib,...headers]=list.map((s,i)=>{
      const data=typeof s==='string'&&Buffer.from(s,'base64');
      if(!data||dist.sha(data)!==hashes[i])throw Error('STC 编译器或芯片头文件库校验失败。');
      return data;
    });
    return {main,lib,entry,headers:new Map(items.map((x,i)=>[x.name,headers[i]]))};
  }
  async function sync(){
    const {rows}=await resources.check(home,tools);
    changed(rows);
  }
  return {items:[{id:'stc',group:'stc',version:entry.version,title:'STC251-CLI '+entry.version,detail:'STC8 / STC32 编译器与 STC 芯片头文件库',consent:true,
    encode,decode,
    async online(step){
      await resources.deploy(home,tools,true,step);
      await sync();
    },
    async install(pack,step){
      const record=await dist.deploy(home,pack,step);
      step.check();await offline.headers(home,pack.headers);
      await tools.activate(record);await sync();
    }}],
    async inspect(){
      const {rows,headers}=await resources.check(home,tools);
      return [{id:'stc',detected:dir,version:rows[0].state==='ready'?rows[0].name.split(' ').at(-1):null,rows,path:rows.every(r=>r.state==='ready')?rows[0].name+' · '+headers.version:'',
        cached:headers.items.every(x=>x.data)&&await dist.verified({...entry,dir},true)}];
    }};
}
function standalone(home){
  const pinned={...dist.pinned,dir:dist.location(home,dist.pinned)};
  return create(home,{
    async running(){if(await dist.verified(pinned,true))return pinned;},
    async setup({data,step}){
      const bytes=data||await fs.readFile(path.join(offline.root,dist.nameFor(pinned.version)));
      if(dist.sha(bytes)!==pinned.sha256)throw Error('官方编译器原包校验失败。');
      return dist.deploy(home,dist.readArchive(bytes,pinned.version),step);
    },
    async activate(){if(!await dist.verified(pinned,true))throw Error('编译器校验失败。');}
  },()=>{});
}
module.exports={create,standalone};
