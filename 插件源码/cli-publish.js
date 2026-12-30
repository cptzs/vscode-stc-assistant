'use strict';
// Store only descriptors and fingerprints outside the project.
const fs=require('node:fs/promises'),{join}=require('node:path'),{hash,random,reject}=require('./cli-host');
const root=({dir,ext})=>join(ext.storage,'cli-builds',hash(dir.toLowerCase()));
async function invalidate(ctx){
  await fs.mkdir(root(ctx),{recursive:true});
  await fs.writeFile(join(root(ctx),'last.json'),'null');
}
async function record(ctx,info,result,digest){
  const state={generation:random(),id:result.artifactId,part:info.part,files:result.files,digest};
  await fs.writeFile(join(root(ctx),'last.json'),JSON.stringify(state));
  result.downloadable=true;
  return state;
}
async function current(ctx,artifact,signature){
  const state=await fs.readFile(join(root(ctx),'last.json'),'utf8').then(JSON.parse).catch(()=>null);
  if(!state||state.id!==artifact||state.part!==ctx.info.part||state.digest!==await signature(ctx.dir))
    reject('STALE','构建标识或源码已变化，请重新 build。',4);
  const h=require('node:crypto').createHash('sha256').update(state.part);
  const data={};
  for(const [key,file] of Object.entries(state.files)){
    data[key]=await fs.readFile(file);
    h.update(key).update(data[key]);
  }
  if('sha256:'+h.digest('hex')!==artifact)reject('STALE','编译产物与记录不符。',4);
  return {...state,data};
}
function authorize(opts){
  if(opts.cmd==='debug open'&&(opts.approval!=='DEBUG'||opts.mode!=='reset-halt'||(opts.live&&opts.live!=='off')))
    reject('APPROVAL','该接口只支持复位暂停和停机监视，请使用 --mode reset-halt --approval DEBUG。',7);
  if(['target inspect','flash verify'].includes(opts.cmd)&&opts.approval!=='RESET')
    reject('APPROVAL','此操作会复位并暂停目标，需要 --approval RESET。',7);
  if(opts.protect)reject('PROTECTED','该接口不支持额外自定义保护区，已停止。',7);
}
async function loadPlan(ctx){
  const {opts}=ctx;
  authorize(opts);
  if(opts.cmd!=='flash apply')return opts;
  if(!/^[a-f0-9]{40}$/.test(opts.plan)||opts.approval!=='WRITE')reject('APPROVAL','需要有效计划与 --approval WRITE。',7);
  const file=join(root(ctx),opts.plan+'.json');
  const saved=await fs.readFile(file,'utf8').then(JSON.parse).catch(()=>null);
  if(!saved||!Number.isSafeInteger(saved.expires)||Date.now()>=saved.expires)reject('PLAN','计划已使用、已过期或不存在。',7);
  return {...saved,file};
}
async function prepare(ctx,request,state,detail){
  const digest=hash(JSON.stringify(detail));
  if(ctx.opts.cmd==='flash plan'){
    if(ctx.opts.previewOnly)return detail;
    const planId=random(),expires=Date.now()+600000;
    const {target,after,artifact}=request;
    const plan={target,after,artifact,generation:state.generation,digest,expires};
    await fs.writeFile(join(root(ctx),planId+'.json'),JSON.stringify(plan),{flag:'wx'});
    return {...detail,planId,expires:new Date(expires).toISOString()};
  }
  if(ctx.opts.cmd!=='flash apply'||request.digest!==digest||request.generation!==state.generation)
    reject('PLAN','构建或下载设置已更改，请重新规划。',7);
  await fs.rename(request.file,request.file+'.used');
}
module.exports={root,invalidate,record,current,authorize,loadPlan,prepare};
