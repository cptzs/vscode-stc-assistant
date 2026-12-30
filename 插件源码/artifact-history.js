'use strict';
// A bounded per-project archive. No lookup here may authorize a device operation.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const zlib=require('node:zlib'),{promisify}=require('node:util');
const gzip=promisify(zlib.gzip),gunzip=promisify(zlib.gunzip);
const memory=require('./memory-analysis');
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const maxEntries=20,maxBytes=24*1024*1024;
function error(code,message){throw Object.assign(Error(message),{code,exit:4});}
function location(storage,dir){
  return path.join(storage,'cli-builds',sha(path.resolve(dir).toLowerCase()),'history-v1.gz');
}
async function load(file){
  let bytes;
  try{
    const stat=await fs.lstat(file);
    if(!stat.isFile()||stat.size>maxBytes+65536)throw Error('invalid file');
    bytes=await fs.readFile(file);
  }catch(e){if(e.code==='ENOENT')return [];error('HISTORY','无法读取构建历史，请检查 '+file);}
  try{
    const data=await gunzip(bytes,{maxOutputLength:maxBytes});
    const entries=JSON.parse(data.toString('utf8'));
    if(!Array.isArray(entries)||entries.length>maxEntries||entries.some(e=>
      !e.meta?.buildId||!e.meta.artifactId||!e.meta.memory?.regions||!e.images||
      sha(JSON.stringify([e.meta,e.images]))!==e.checksum))throw Error('invalid history');
    return entries;
  }catch{error('HISTORY','构建历史损坏，已保留原文件。请检查 '+file);}
}
async function append(file,entry){
  const entries=await load(file);
  entries.unshift(entry);
  let raw;
  do{
    if(!entries.length)error('HISTORY','单次记录超出历史容量。');
    if(entries.length>maxEntries)entries.length=maxEntries;
    raw=Buffer.from(JSON.stringify(entries));
    if(raw.length<=maxBytes)break;
    entries.pop();
  }while(true);
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(tmp,await gzip(raw,{level:1}),{flag:'wx'});
  try{await fs.rename(tmp,file);}catch(e){await fs.unlink(tmp).catch(()=>{});throw e;}
}
function snapshot(info,result,state,outputs,layout,version){
  const files={},images={};
  const hash=crypto.createHash('sha256').update(info.part);
  for(const [key,buf] of Object.entries(outputs)){
    files[key]={name:path.basename(result.files[key]),bytes:buf.length,sha256:sha(buf)};
    hash.update(key).update(buf);
    if(key==='hex'||key==='bin')images[key]=buf.toString('base64');
  }
  if(result.artifactId!=='sha256:'+hash.digest('hex'))error('HISTORY','产物摘要不一致。');
  const meta={buildId:crypto.randomUUID(),artifactId:result.artifactId,createdAt:new Date().toISOString(),version,
    part:info.part,platform:info.platform,profile:info.profile??null,bytes:result.bytes,
    inputsSha256:state?.digest??null,generation:state?.generation??null,files,formats:Object.keys(images),
    memory:memory.analyze(info.platform,result.memory,layout)};
  return {meta,images,checksum:sha(JSON.stringify([meta,images]))};
}
function select(entries,id='latest'){
  if(!entries.length)error('NO_HISTORY','尚无 CLI 构建记录，请先 build。');
  const entry=id==='latest'?entries[0]:id==='previous'?entries[1]:
    entries.find(e=>e.meta.buildId===id||e.meta.artifactId===id);
  if(!entry)error('NO_ARTIFACT','本工程历史中没有该记录，请用 artifact list 查询。');
  return entry;
}
function summary({buildId,artifactId,part,platform,profile,createdAt,bytes,formats}){
  return {buildId,artifactId,part,platform,profile,createdAt,bytes,formats};
}
function list(entries,limit=maxEntries){
  if(!Number.isInteger(limit)||limit<1||limit>maxEntries)error('LIMIT','无效的记录数量。');
  return {total:entries.length,items:entries.slice(0,limit).map(e=>summary(e.meta)),retention:{maxEntries,maxBytes}};
}
function compare(a,b){
  if(a.part!==b.part||a.platform!==b.platform)error('CONFLICT','不能比较不同型号的存储占用。');
  const files={};
  for(const key of new Set([...Object.keys(a.files),...Object.keys(b.files)])){
    const x=a.files[key],y=b.files[key];
    files[key]={changed:x?.sha256!==y?.sha256,before:x??null,after:y??null,delta:memory.delta(x?.bytes,y?.bytes)};
  }
  const image=files.bin??files.hex;
  return {before:summary(a),after:summary(b),bytes:memory.delta(a.bytes,b.bytes),
    profileChanged:a.profile!==b.profile,inputsChanged:a.inputsSha256&&b.inputsSha256?a.inputsSha256!==b.inputsSha256:null,
    firmwareChanged:image?.changed??null,files,...memory.compare(a.memory,b.memory)};
}
async function exportImage(entry,out){
  const file=path.resolve(out),format=path.extname(file).slice(1).toLowerCase();
  if(!['bin','hex'].includes(format)||!Object.hasOwn(entry.images,format))
    error('FORMAT','请选择该记录提供的格式 '+entry.meta.formats.join(' / ')+'。');
  if(process.platform==='win32'&&(/[:]/.test(file.slice(2))||!(/^[a-z]:\\/i.test(file))))
    error('PATH','请指定本机普通文件路径。');
  const bytes=Buffer.from(entry.images[format],'base64'),sha256=sha(bytes);
  if(sha256!==entry.meta.files[format].sha256)error('HISTORY','归档映像校验不通过。');
  try{await fs.writeFile(file,bytes,{flag:'wx'});}
  catch(e){if(e.code==='EEXIST')error('EXISTS','文件已存在，未覆盖。');throw e;}
  return {buildId:entry.meta.buildId,artifactId:entry.meta.artifactId,file,bytes:bytes.length,sha256};
}
module.exports={location,load,append,snapshot,select,list,compare,exportImage};
