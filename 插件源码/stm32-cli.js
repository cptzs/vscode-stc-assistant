'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {join,resolve,dirname}=path;
const swd=require('./stm32-swd'),firmware=require('./stm32-firmware'),arm=require('./stm32-build');
const session=require('./stm32-session');
const recovery=require('./stm32-recovery'),plans=require('./operation-plan');
const features=['target.reset','params.read','firmware.list','firmware.export','firmware.compare','firmware.restore-plan','firmware.restore','probe.list','firmware.backup','flash.plan','flash.apply','flash.verify','debug.open',...session.features];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const folder=({dir,ext})=>join(ext.storage,'cli-builds',hash(dir.toLowerCase()));
async function invalidate(ctx,info){
  if(info.platform!=='stm32')return;
  await fs.mkdir(folder(ctx),{recursive:true});
  await fs.writeFile(join(folder(ctx),'last.json'),'null');
}
const {inputs,dependencies}=require('./arm-inputs');
async function record(ctx,info,r,result){
  if(info.platform!=='stm32')return;
  try{
    if(!r.script||!r.flashLimit)throw Error('链接脚本的 Flash 范围未知');
    const files=await dependencies(ctx.dir,r);
    const state={generation:crypto.randomUUID(),part:info.part,profile:info.profile,id:result.artifactId,limit:r.flashLimit,files:result.files,
      inputs:[...files],digest:await inputs(files)};
    await fs.writeFile(join(folder(ctx),'last.json'),JSON.stringify(state));
    result.downloadable=true;
    return state;
  }catch(e){
    result.downloadable=false;
    result.downloadIssue=e.message;
  }
}
async function current(ctx,id){
  const {fail,info}=ctx;
  const state=await fs.readFile(join(folder(ctx),'last.json'),'utf8').then(JSON.parse).catch(()=>null);
  if(!state||state.id!==id||state.part!==info.part||state.profile!==info.profile||
    await inputs(state.inputs).catch(()=>null)!==state.digest)fail(4,'STALE','工程输入或构建标识已变化，请重新 build。');
  const h=crypto.createHash('sha256').update(state.part);
  for(const [key,file] of Object.entries(state.files)){
    const data=await fs.readFile(file);
    h.update(key).update(data);
    if(key==='elf')state.elfHash=hash(data);
    if(key==='bin')state.image=data;
  }
  if('sha256:'+h.digest('hex')!==id)fail(4,'STALE','构建产物发生变化。');
  swd.validate(state.image,state.part);
  return state;
}
function pages(fw,size,limit,protect){
  const start=fw.BASE,end=start+Math.ceil(size/fw.PAGE)*fw.PAGE-1;
  if(!Number.isInteger(limit)||limit<=0||limit>fw.SIZE||end>=start+limit)throw Error('擦除范围超出链接脚本允许区域。');
  if(protect){
    const m=/^(0x[\da-f]+)\.\.(0x[\da-f]+)$/i.exec(protect);
    if(!m||+m[1]<start||+m[1]>+m[2]||+m[2]>=start+fw.SIZE)throw Error('保护范围应为 0x起始..0x结束，包含两端。');
    if(+m[1]<=end)throw Error('擦除页与保护区重叠。');
  }
  return {start:fw.hex(start),end:fw.hex(end),pages:(end-start+1)/fw.PAGE,pageSize:fw.PAGE,
    applicationBytes:limit,reservedBytes:fw.SIZE-limit,protected:protect};
}
async function hardware(ctx){
  const {dir,info,opts,ext,log,fail}=ctx;
  if(opts.session)return session.request(dir,opts);
  const cmd=opts.cmd,part=info.part,fw=firmware.forPart(part);
  if(cmd==='probe list')return {probes:await swd.enumerate()};
  const archive=fw.store(join(ext.storage,'firmware',part));
  const options={part,archive,log,openocd:ext.tools.openocd};
  if(cmd==='firmware list')return {part,backups:await archive.list()};
  if(cmd==='firmware export'){
    if(opts.approval!=='EXPORT')fail(7,'APPROVAL','导出备份须 --approval EXPORT。');
    return recovery.exportFile(fw,await archive.load(opts.backup),opts.out);
  }
  if(cmd==='firmware restore'||cmd==='firmware restore-plan')return restore(ctx,options,fw);
  let plan,planFile;
  if(cmd==='flash apply'){
    if(!/^[a-f0-9]{32}$/.test(opts.plan)||opts.approval!=='WRITE')fail(7,'APPROVAL','需要 --plan 和 --approval WRITE。');
    planFile=join(folder(ctx),opts.plan+'.json');
    plan=await fs.readFile(planFile,'utf8').then(JSON.parse).catch(()=>null);
    if(!plan||!Number.isSafeInteger(plan.expires)||plan.expires<=Date.now())fail(7,'PLAN','下载计划不存在、已使用或已过期。');
  }
  const {target,artifact,after,protect}=plan||opts;
  const [serial,uid,...other]=target.split('@');
  if(!/^[\w.-]{1,120}$/.test(serial)||other.length||(uid!==undefined&&!fw.validUid(uid)))
    fail(2,'TARGET','请使用 probe list 的 target，或已绑定 UID 的 target。');
  if(cmd==='target reset'){
    if(opts.approval!=='RESET'||!uid||!['run','halt'].includes(after))fail(7,'APPROVAL','复位需要 序列号@UID、--after run 或 halt 和 --approval RESET。');
    const {hardware}=await swd.operate('reset',{serial},{...options,expectedUid:uid,mode:after});
    if(hardware.uid!==uid)fail(8,'TARGET','未能确认目标 UID，请核实设备状态。');
    return {target,uid,targetState:after==='run'?'running':'halted',evidence:'openocd-command'};
  }
  if(cmd==='params read'){
    const {snapshot,hardware:h}=await swd.operate('capture',{serial},{...options,length:8});
    if(uid&&uid!==snapshot.uid)fail(6,'TARGET','目标 UID 不符。');
    return {part,target:serial+'@'+snapshot.uid,fields:plans.fields(swd.identity(serial).type+' SWD',{
      uid:[snapshot.uid,'id'],flashKiB:[h.kb,'KiB'],dp:[h.dp,'id'],chipId:[h.id,'id'],cpuId:[h.cpu,'id'],
      probeFirmware:[h.fw,'version'],adapterClock:[h.clock,'text']}),
      unsupported:['cpuHz','resetPin','eepromKiB'],impact:'未请求复位。型号来自工程，硬件核验内核、器件 ID 和容量。'};
  }
  if(cmd==='firmware backup'){
    const range=recovery.parseRange(fw,opts.range);
    const {snapshot}=await swd.operate('capture',{serial},{...options,...range});
    if(uid&&uid!==snapshot.uid)fail(6,'TARGET','目标 UID 不符。');
    const meta=await archive.save('manual',snapshot);
    return {target:serial+'@'+meta.uid,backupId:meta.id,address:fw.hex(meta.address),bytes:meta.length,sha256:meta.sha256,file:archive.file(meta.id)};
  }
  if(!uid)fail(6,'TARGET','请先运行 firmware backup，使用返回的 序列号@UID。');
  if(cmd==='firmware compare'){
    const image=await archive.load(opts.backup);
    if(image.meta.uid!==uid)fail(6,'TARGET','备份与目标 UID 不符。');
    const {snapshot}=await swd.operate('capture',{serial},options);
    return {target,...recovery.compare(fw,part,snapshot,image,uid).details};
  }
  const state=await current(ctx,artifact);
  if(plan&&plan.generation!==state.generation)fail(7,'PLAN','工程已重新编译，请重新规划下载。');
  const image=state.image;
  let range;
  try{range=pages(fw,image.length,state.limit,protect);}catch(e){fail(7,'PROTECTED',e.message);}
  const detail={part,target,artifact,bytes:image.length,sha256:fw.sha(image),range};
  if(cmd==='flash plan'||cmd==='flash apply'){
    if(!['halt','run'].includes(after))fail(2,'ARGUMENT','下载后状态只能选择 halt 或 run。');
    if(!plan){
      if(opts.previewOnly)return {...detail,after,backup:'full',verify:'readback'};
      const planId=crypto.randomBytes(16).toString('hex'),expires=Date.now()+600000;
      await fs.writeFile(join(folder(ctx),planId+'.json'),JSON.stringify({target,artifact,after,protect,expires,generation:state.generation}),{flag:'wx'});
      return {...detail,after,planId,expires:new Date(expires).toISOString(),backup:'full',verify:'readback'};
    }
    await fs.rename(planFile,planFile+'.used');
    const r=await swd.operate('flash',{serial,autoBackup:true,run:after==='run'},
      {...options,image,flashLimit:state.limit,expectedUid:uid});
    return {...detail,backupId:r.backup.id,verified:true,targetState:after==='run'?'running':'halted'};
  }
  if(cmd==='flash verify'){
    const {snapshot}=await swd.operate('capture',{serial},{...options,length:image.length});
    if(uid!==snapshot.uid||!snapshot.data.equals(image))fail(8,'VERIFY','设备或程序读回不匹配。');
    return {...detail,verified:true};
  }
  if(cmd!=='debug open'||info.profile!=='Debug'||!['halt','reset-halt'].includes(opts.mode)||opts.approval!=='DEBUG')
    fail(7,'DEBUG','需要 Debug 构建、--mode halt 或 reset-halt 及 --approval DEBUG。');
  if(opts.live&&!['on','off'].includes(opts.live))fail(2,'ARGUMENT','--live on 或 off');
  const {gcc}=await arm.tools(ext.tools);
  const gdb=join(dirname(gcc),'arm-none-eabi-gdb.exe');
  await fs.access(gdb);
  return session.open({operations:ctx.operations,dir,gdb,elf:state.files.elf,elfHash:state.elfHash,
    inputs:state.inputs,digest:state.digest,live:opts.live==='on',serial,uid,part,artifact,bin:state.files.bin,sha256:detail.sha256,mode:opts.mode,openocd:options.openocd});
}
async function restore(ctx,options,fw){
  const {opts:o,info:{part},fail}=ctx;
  const apply=o.cmd==='firmware restore';
  if(apply&&o.approval!=='RESTORE')fail(7,'APPROVAL','恢复需要 --approval RESTORE。');
  const {target,backup,baseline,after,protect,range,artifact}=apply?plans.unpack('restore',o.plan).request:o;
  const request={target,backup,baseline,after,protect,range,artifact};
  const [serial,uid,...other]=target.split('@');
  if(!/^[\w.-]{1,120}$/.test(serial)||other.length||!fw.validUid(uid))fail(2,'TARGET','请指定 序列号@UID。');
  const state=await current(ctx,artifact);
  const prior=await options.archive.load(baseline),image=await options.archive.load(backup);
  const prepare=()=>{
    try{return recovery.prepare(fw,part,prior,image,uid,request,state);}
    catch(e){fail(7,'RESTORE_GUARD',e.message);}
  };
  const {details,spans}=prepare();
  if(!apply)return plans.preview('restore',request,details);
  await plans.consume(folder(ctx),'restore',o.plan,request,details);
  const {snapshot}=await swd.operate('capture',{serial},options);
  recovery.verify(fw,part,snapshot,uid);
  if(!snapshot.data.equals(prior.data))fail(7,'STALE','设备内容已改变，未擦写。请重新备份并比较。');
  if((await current(ctx,artifact)).generation!==state.generation)fail(7,'STALE','已重新编译。');
  const r=await swd.operate('restore',{serial},{...options,spans,snapshot,expectedUid:uid,after});
  return {...details,backupId:r.backup.id,verified:true,targetState:after==='run'?'running':'halted'};
}
module.exports={current,features,record,invalidate,hardware,pages};
