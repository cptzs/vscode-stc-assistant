'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {sha}=require('./distribution'),{base,unit}=require('./layout'),{key}=require('./project');
const normalized=text=>text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const digest=hex=>sha(normalized(hex).trim().toUpperCase());
function memory(hex){
  const bytes=new Map();
  let bank=0;
  for(const line of hex.trim().split(/\r?\n/)){
    const r=Buffer.from(line.slice(1),'hex');
    if([2,4].includes(r[3]))bank=r.readUInt16BE(4)*(r[3]===2?16:65536);
    if(r[3]!==0)continue;
    const start=(bank||base)+r.readUInt16BE(1);
    for(let i=0;i<r[0];i++){
      if(bytes.has(start+i))throw Error('HEX 地址重叠。');
      bytes.set(start+i,r[4+i]);
    }
  }
  return bytes;
}
async function readInfo(folder,token,hex){
  const file=path.join(folder,'stc-compile-info.json');
  const st=await fs.lstat(file).catch(()=>null);
  if(!st?.isFile()||st.nlink!==1||st.size>32*1024*1024)throw Error('未读到当次编译的调试信息，请使用兼容的 VS Code 和 CLI 0.93。');
  const raw=JSON.parse(await fs.readFile(file,'utf8'));
  if(raw.token!==token||raw.hex!==digest(hex))throw Error('编译批次或 HEX 摘要不匹配。');
  return raw;
}
function capture(snap,entry,raw,hex){
  if(!Array.isArray(raw.rows)||!Array.isArray(raw.globals))throw Error('未读到本次编译的源码映射。');
  const inputs=snap.files.filter(f=>!f.synthetic);
  const aliases=new Map(inputs.map(f=>[key(f.alias),f]));
  const files=inputs.map(f=>({path:f.path,sha256:sha(normalized(f.content)),lineCount:normalized(f.content).split('\n').length}));
  const lengths=new Map(files.map(f=>[f.path,f.lineCount]));
  const code=memory(hex),ops=[],groups=new Map(),seen=new Set();
  for(const [pc,b,name,line,mnemonic] of raw.rows){
    if(!Number.isSafeInteger(pc)||pc<0||!code.has(pc)||seen.has(pc))continue;
    const str=String(b||'').trim().replace(/\s/g,'');
    if(!/^(?:[0-9a-f]{2}){1,16}$/i.test(str))continue;
    const machine=Buffer.from(str,'hex');
    if(machine.some((v,i)=>code.get(pc+i)!==v))throw Error('指令与 HEX 不一致，地址 0x'+pc.toString(16));
    seen.add(pc);
    ops.push([pc,machine.length,String(mnemonic).toUpperCase()]);
    const src=typeof name==='string'?aliases.get(key(name)):undefined;
    if(!src||!Number.isSafeInteger(line)||line<1||line>lengths.get(src.path))continue;
    const id=src.path+'\n'+line;
    if(!groups.has(id))groups.set(id,{file:src.path,line,pcs:[]});
    groups.get(id).pcs.push(pc);
  }
  const symbols=[];
  for(const v of raw.globals){
    if(typeof v?.name!=='string'||!v.name||!Number.isSafeInteger(v.mem?.addr)||v.mem.addr<0||!Number.isSafeInteger(v.size)||v.size<=0)continue;
    if(v.used===false&&v.mem.kind!=='flash')continue;
    const i=v.name.lastIndexOf('@');
    const src=i>0?aliases.get(key(v.name.slice(i+1))):null;
    const name=src?v.name.slice(0,i):v.name;
    symbols.push({name,...(src?{file:src.path}:{}),type:v.type,bytes:v.size,kind:v.mem.kind,address:v.mem.addr,origin:v.origin});
  }
  return {format:2,target:snap.config.target,compiler:entry.version,compilerSHA256:entry.project,
    hexSHA256:raw.hex,configSHA256:sha(JSON.stringify(snap.config.raw)),files,
    libraries:snap.libs.map(f=>({path:f.path,sha256:sha(f.data)})),lines:[...groups.values()],symbols,ops};
}
async function verify(dir,meta){
  const fail=name=>{throw Error(name+' 已变化，请保存后重新启动调试。');};
  const cfg=await require('./project').config(dir);
  if(sha(JSON.stringify(cfg.raw))!==meta.configSHA256)fail('stc.json');
  if(JSON.stringify([...cfg.sources,...cfg.headers])!==JSON.stringify(meta.files.map(f=>f.path)))fail('源文件清单');
  for(const list of [meta.files,meta.libraries]){
    await Promise.all(list.map(async f=>{
      const data=await fs.readFile(path.join(dir,f.path)).catch(()=>null);
      if(!data||sha(list===meta.files?normalized(data.toString('utf8')):data)!==f.sha256)fail(f.path);
    }));
  }
}
async function bind(dir,im,meta){
  if(meta.format!==2||meta.target!==im.target||meta.hexSHA256!==im.digest)throw Error('调试信息不属于本次固件。');
  await verify(dir,meta);
  const files=new Map(),byPc=new Map(),ops=new Map(),pages=new Map(im.pages);
  for(const f of meta.files){
    const full=path.join(dir,f.path);
    files.set(key(full),{source:{name:path.basename(f.path),path:full},relative:f.path,lines:new Map()});
  }
  for(const [pc,len,op] of meta.ops)ops.set(pc,{op,len});
  for(const row of meta.lines){
    const f=files.get(key(path.join(dir,row.file)));
    if(!f)throw Error('源码文件映射错误。');
    for(const pc of row.pcs){
      if(!ops.has(pc)||!pages.get(pc-pc%unit)?.has(pc%unit)||byPc.has(pc))throw Error('调试地址与程序数据不符。');
      byPc.set(pc,{file:f.relative,source:f.source,line:row.line});
    }
    f.lines.set(row.line,row.pcs[0]);
  }
  return {dir,meta,files,byPc,ops,symbols:meta.symbols,pages};
}
module.exports={readInfo,capture,bind,verify,memory};
