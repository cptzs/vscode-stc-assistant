'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const tx=require('./project-transaction'),source=require('./source-service'),{claim}=require('./document-guard');
async function input(name,fail){
  if(name==='-'&&process.stdin.isTTY)fail(2,'INPUT','请从管道输入 JSON。');
  const handle=name==='-'?null:await fs.open(name,'r');
  try{
    const chunks=[];let length=0;
    if(handle&&!(await handle.stat()).isFile())fail(2,'INPUT','需要普通 JSON 文件。');
    for await(const c of handle?handle.createReadStream({autoClose:false}):process.stdin){
      length+=c.length;
      if(length>1048576)fail(2,'INPUT','输入 JSON 超过 1 MiB。');
      chunks.push(c);
    }
    try{return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks)));}
    catch{fail(2,'INPUT','输入必须为 UTF-8 JSON。');}
  }finally{await handle?.close();}
}
async function execute(ctx,service){
  const {opts:o,dir,fail,info,ext}=ctx;
  if(o.cmd==='source generate'){
    if(!service.generate)fail(3,'UNSUPPORTED','该平台请使用官方代码生成器。');
    const data=await input(o.input,fail);
    try{return service.generate(info.part,o.peripheral,data,o.style||'snippet');}
    catch(e){fail(2,'GENERATOR',e.message);}
  }
  const inventory=await service.management.describe(dir,'project files',ext.tools);
  if(o.cmd==='source symbols'||o.cmd==='source references')return source.index(dir,inventory,o);
  const file=source.fileName(inventory,o.file);
  const data=o.editInput??(o.input?await input(o.input,fail):undefined);
  const release=await claim(path.join(dir,file));
  try{
    const doc=await source.read(dir,file);
    if(o.cmd==='source read')return {...source.slice(doc,Number(o.line||1),Number(o.count)),dirty:!release,snapshot:'disk'};
    if(!release)fail(6,'DIRTY','编辑器有未保存内容或文件正在编辑。');
    const plan=await source.preview(dir,inventory,doc,data,o.base);
    if(!o.apply)return plan.summary;
    if(o.apply!==plan.summary.planId)fail(4,'STALE','修改已变化，请重新预览。');
    const fresh=await service.management.describe(dir,'project files',ext.tools);
    if(fresh.stamp!==inventory.stamp||fresh.part!==inventory.part)fail(4,'STALE','工程已变化。');
    await service.invalidate?.(ctx,info);
    await tx.commit(plan);
    return {...plan.summary,applied:true,rebuildRequired:true,hash:'sha256:'+plan.summary.changes[0].after};
  }finally{release?.();}
}
module.exports={execute,input};
