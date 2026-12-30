'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {intel}=require('./intel-hex'),plans=require('./operation-plan');
const features=['firmware.list','firmware.backup','firmware.compare','firmware.export','firmware.restore-plan','firmware.restore'];
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function guard(value,message,code='BACKUP',exit=4){
  if(!value)throw Object.assign(Error(message),{code,exit});
}
function store(base,part){
  guard(/^STC32[A-Z0-9]+$/.test(part),'型号无效。');
  const dir=path.join(base,'program-archives',part);
  async function save(target,address,data){
    guard(Buffer.isBuffer(data)&&data.length>=4&&data.length<=262144,'程序区长度无效。');
    const meta={part,target,address,bytes:data.length,sha256:hash(data),created:new Date().toISOString(),nonce:crypto.randomUUID()};
    const raw=Buffer.concat([Buffer.from(JSON.stringify(meta)+'\n'),data]),backupId=hash(raw);
    await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(path.join(dir,backupId+'.mcurom'),raw,{flag:'wx'});
    return {...meta,backupId};
  }
  async function load(id){
    guard(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'无效备份编号。');
    const file=path.join(dir,id+'.mcurom'),s=await fs.lstat(file);
    guard(s.isFile()&&s.size<=264192,'备份文件异常。');
    const raw=await fs.readFile(file),i=raw.indexOf(10);
    guard(hash(raw)===id&&i>0&&i<=2048,'备份内容已改变。');
    const meta=JSON.parse(raw.subarray(0,i).toString()),data=raw.subarray(i+1);
    guard(meta.part===part&&hash(data)===meta.sha256&&meta.bytes===data.length,'备份型号、长度或散列不符。');
    return {meta:{...meta,backupId:id},data};
  }
  async function list(){
    const files=await fs.readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
    const backups=[];
    for(const f of files)if(f.endsWith('.mcurom')){
      try{backups.push((await load(f.slice(0,-7))).meta);}
      catch{backups.push({invalid:true,file:f});}
    }
    return backups;
  }
  return {load,save,list,dir};
}
function difference(a,b){
  guard(a.length===b.length,'程序区长度发生变化。');
  let bytes=0,first=null;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i]){bytes++;first??=i;}
  return {identical:!bytes,bytes,first};
}
async function execute({info:{part},ext,opts:o},adapter){
  const archive=store(ext.storage,part),cmd=o.cmd;
  if(cmd==='firmware list')return {part,backups:await archive.list()};
  if(cmd==='firmware export'){
    guard(o.approval==='EXPORT','导出需要 EXPORT。','APPROVAL',7);
    const {meta,data}=await archive.load(o.backup);
    const file=path.resolve(o.out),suffix=path.extname(file).toLowerCase();
    guard(['.hex','.bin'].includes(suffix),'请选择新 HEX 或 BIN 文件。');
    const bytes=suffix==='.hex'?Buffer.from(intel(adapter.relative?0:meta.address,data)):data;
    await fs.writeFile(file,bytes,{flag:'wx'});
    return {file,bytes:bytes.length,sha256:hash(bytes),address:meta.address};
  }
  const apply=cmd==='firmware restore',restore=apply||cmd==='firmware restore-plan';
  guard(restore?(!apply||o.approval==='RESTORE'):o.approval==='RESET','备份和比较需要 RESET，恢复另需 RESTORE。','APPROVAL',7);
  const req=apply?plans.unpack('program',o.plan).request:o;
  const {target,backup,baseline,after,artifact}=req;
  guard(!req.protect&&!req.range,'本接口仅允许完整的可访问程序区，不接受额外范围。','UNSUPPORTED',3);
  const device=await adapter.bind(target);
  const {address,length,identity}=device;
  const matches=m=>guard(m.target===target&&m.address===address&&m.bytes===length,'备份目标或程序区不匹配。','TARGET',6);
  const capture=async()=>{
    const data=await device.read();
    guard(Buffer.isBuffer(data)&&data.length===length,'整区读取不完整。','VERIFY',8);
    return data;
  };
  if(cmd==='firmware backup')return {...await archive.save(target,address,await capture()),identity,reset:true};
  const image=await archive.load(backup);
  matches(image.meta);
  if(cmd==='firmware compare')return {target,backup,identity,reset:true,...difference(await capture(),image.data)};
  guard(restore&&device.after.includes(after),'恢复后状态无效。');
  const prior=await archive.load(baseline);
  matches(prior.meta);
  const generation=await adapter.current(artifact);
  const changes=difference(prior.data,image.data);
  guard(!changes.identical,'备份与基线一致，无需恢复。');
  const request={target,backup,baseline,after,artifact};
  const detail={part,target,address,length,after,identity,generation,backup,baseline,changes,reset:true};
  if(!apply)return plans.preview('program',request,detail);
  await plans.consume(archive.dir,'program',o.plan,request,detail);
  guard((await capture()).equals(prior.data),'设备内容与基线不符，已停止。','STALE',4);
  guard(generation===await adapter.current(artifact),'构建已更新。','STALE',4);
  await device.restore(image.data,prior.data,after);
  return {...detail,verified:true,targetState:after==='run'?'running':'halted'};
}
module.exports={execute,features,store,difference};
