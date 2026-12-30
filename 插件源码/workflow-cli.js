'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {plan}=require('./debug-workflow');
async function load(file,fail){
  const f=await fs.open(file,'r');
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>24576)fail(2,'WORKFLOW','需要 24 KiB 以内的 UTF-8 JSON 文件。');
    const bytes=Buffer.alloc(stat.size);
    if((await f.read(bytes)).bytesRead!==stat.size)fail(4,'STALE','任务文件读取不完整。');
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
    catch{fail(2,'WORKFLOW','任务不是有效的 UTF-8 JSON。');}
  }finally{await f.close();}
}
async function execute(ctx,service){
  const {dir,opts:o,fail}=ctx;
  const info=await service.info(dir).catch(e=>fail(4,'PROJECT',e.message));
  if(!service.features(info).includes('debug.open'))fail(3,'UNSUPPORTED',service.debugRestriction?.(info.part)||'此型号不支持调试任务。');
  const input=await load(o.file,fail).catch(e=>{if(e.exit)throw e;fail(4,'INPUT',e.message);});
  const preview=plan(input,{...info,dir});
  if(o.cmd==='workflow check')return preview;
  if(o.approval!=='RUN')fail(7,'APPROVAL','需要明确允许任务继续和暂停目标。');
  if(o.plan!==preview.planId)fail(4,'STALE','任务、工程或目标已改变，请重新 workflow check。');
  let out;
  if(o.out){
    out=path.resolve(o.out);
    if(path.extname(out).toLowerCase()!=='.json')fail(2,'OUTPUT','请使用新的 .json 报告文件。');
    try{await fs.lstat(out);fail(4,'OUTPUT','报告文件已存在。');}catch(e){if(e.code!=='ENOENT')throw e;}
    if(!(await fs.stat(path.dirname(out))).isDirectory())fail(4,'OUTPUT','报告目录不存在。');
  }
  await require('./session-service').validateBuild({...ctx,info},service,o);
  const {cmd,session,stop,artifact,approval}=o;
  const result=await service.hardware({...ctx,info,opts:{cmd,session,stop,artifact,approval,plan:o.plan,input}});
  if(out){
    try{await fs.writeFile(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});result.reportFile=out;}
    catch(e){result.exportError=e.message;}
  }
  if(!result.passed||result.exportError){
    const issue=result.failure||{code:'OUTPUT',message:'任务已执行，报告写入失败。请使用返回数据，勿重跑任务。',exit:4};
    throw Object.assign(Error(issue.message),{exit:issue.exit,code:issue.code,workflow:result});
  }
  return result;
}
module.exports={execute,load};
