'use strict';
const path=require('node:path');
const tx=require('./project-transaction');
const syntax=require('./cli-spec').syntax('project');
function destination(opts,fail){
  if(opts.cmd!=='project init'&&opts.cmd!=='project import')return;
  const importing=opts.cmd==='project import';
  let kind=opts.kind;
  if(importing){
    opts.source=path.resolve(opts.source);
    if(!kind)kind=/\.ioc$/i.test(opts.source)?'cubemx':/\.aic$/i.test(opts.source)?'aicube':
      /\.stcproj\.json$/i.test(opts.source)?'stc-ide':'native';
    if(kind==='native'){
      if(opts.apply||opts.part||opts.project)fail(2,'ARGUMENT','已有工程直接使用 project import --source 根目录或清单，不接受目标目录或写入参数。');
      return {native:true};
    }
    if(!['cubemx','aicube','stc-ide'].includes(kind))fail(2,'ARGUMENT','--kind 可选 native、stc-ide、aicube、cubemx。');
    opts.kind=kind;
  }
  if(!opts.project)fail(2,'ARGUMENT','创建或复制工程需要明确指定 --project 目标目录。');
  const key=importing?(kind==='cubemx'?'stm':'stc'):/^STC/i.test(opts.part)?'stc':/^STM/i.test(opts.part)?'stm':null;
  if(!key)fail(2,'ARGUMENT','请指定受支持的 --part。');
  return {key,dir:path.resolve(opts.project),fresh:true};
}
async function execute(ctx,service,fresh){
  const {opts,dir,fail,ext}=ctx,ops=service.management;
  if(!ops)fail(3,'UNSUPPORTED','该组件不支持工程管理。');
  if(syntax[opts.cmd]==='')return ops.describe(dir,opts.cmd,ext.tools);
  if(opts.apply&&!/^sha256:[\da-f]{64}$/.test(opts.apply))fail(2,'ARGUMENT','请用预览返回的完整 planId 作为 --apply 参数。');
  if(opts.cmd==='project compat'){
    if(!ops.compatibility)fail(3,'UNSUPPORTED','兼容宏转换仅适用于 STC 工程。');
    const capture=async()=>{
      const data=await ops.compatibility(dir);
      if(!data.details.preview.length||data.details.issues.some(i=>i.blocking)){
        if(opts.apply)fail(4,'STALE','没有可应用的转换，请重新预览。');
        return {summary:{dir,part:data.part,platform:data.platform,applied:false,changes:[],...data.details}};
      }
      const plan=await tx.preview(dir,data,opts,false);
      return {...plan,inputs:data.inputs,summary:{...plan.summary,...data.details}};
    };
    const plan=await capture();
    if(!plan.summary.planId)return plan.summary;
    const releases=[];
    try{
      for(const file of new Set([...plan.inputs,...plan.operations.map(x=>x.name)])){
        const done=await require('./document-guard').claim(path.join(dir,tx.relative(file)));
        if(!done)fail(6,'DIRTY','请先保存 '+file+' 并重新预览。');
        releases.push(done);
      }
      if(!opts.apply)return plan.summary;
      if(opts.apply!==plan.summary.planId||(await capture()).summary.planId!==opts.apply)
        fail(4,'STALE','工程、源码或兼容头已变化，请重新预览转换。');
      await service.invalidate?.(ctx,{platform:plan.summary.platform});
      await tx.commit(plan);
      return {...plan.summary,applied:true,rebuildRequired:true};
    }finally{for(const release of releases)release();}
  }
  const create=async()=>{
    const target=fresh?await tx.destination(dir):dir;
    const plan=await (fresh?ops.prepare(target,opts,ext.tools):ops.plan(target,opts,ext.tools));
    return tx.preview(target,plan,opts,fresh);
  };
  const plan=await create();
  if(!opts.apply)return plan.summary;
  if(opts.apply!==plan.summary.planId)fail(4,'STALE','工程、输入或参数已变化，请重新预览。');
  if(!fresh)await service.invalidate?.(ctx,{platform:plan.summary.platform});
  await tx.commit(plan);
  return {...plan.summary,applied:true,rebuildRequired:true};
}
module.exports={syntax,destination,execute};
