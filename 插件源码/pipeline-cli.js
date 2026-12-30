'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const flow=require('./pipeline'),op=require('./operation-plan'),{input}=require('./source-cli');
const {destination}=require('./test-cli'),renderer=require('./test-report');
async function execute(ctx,service){
  const {opts:o,dir,info,invoke,step,fail,operations}=ctx;
  const config=await input(o.file,fail);
  service.checkTarget?.(info.part,config?.target);
  if(config?.suite&&require('./test-suite').needsDebug(config.suite)){
    const reason=service.debugRestriction?.(info.part);
    if(reason)fail(3,'UNSUPPORTED',reason);
  }
  const plan=flow.design(config,{...info,dir,features:service.features(info)});
  const {artifact,target,edit,flash}=config;
  const request={target:target||'local',dir:dir.toLowerCase(),input:flow.digest(config)};
  const detail={name:plan.name,part:info.part,steps:plan.steps,approval:plan.approval,target,artifact,suite:plan.tests};
  const change=edit?{file:edit.file,base:edit.base,editInput:{edits:edit.edits}}:null;
  if(edit){
    detail.edit=await invoke('source diff',change);
    plan.approval.edit=detail.edit.planId;
  }
  const current=()=>service.current({...ctx,opts:{cmd:'pipeline run',artifact}},artifact);
  if(artifact){
    const state=await current();
    request.generation=state.generation;
  }
  if(flash){
    plan.flash=await invoke('flash plan',{target,artifact,after:flash.after,protect:flash.protect,previewOnly:true});
    detail.flash=plan.flash;
  }
  if(o.cmd==='pipeline check')return op.preview('pipeline',request,detail);
  flow.authorize(plan.approval,o);
  const json=await destination(o.out,'.json',fail),html=await destination(o.html,'.html',fail);
  const folder=path.join(operations,'pipeline-use');
  await fs.mkdir(folder,{recursive:true});
  await op.consume(folder,'pipeline',o.plan,request,detail);
  const {report,recovery}=await flow.run(config,plan,{step,call:invoke,current,memory:()=>invoke('memory report',{artifact}),edit:()=>invoke('source edit',{...change,apply:plan.approval.edit})});
  for(const [f,render] of [[json,()=>JSON.stringify(report,null,2)+'\n'],[html,()=>renderer.render(report)]]){
    if(!f)continue;
    try{await fs.writeFile(f,render(),{flag:'wx'});}
    catch(e){(report.exportErrors??=[]).push(e.message);}
  }
  if(!report.passed||report.exportErrors){
    const issue=report.failure||{code:'OUTPUT',message:'流程结束但报告写入失败，请从响应恢复结果。',exit:4};
    throw Object.assign(Error(issue.message),{code:issue.code,exit:issue.exit,pipeline:report,recovery});
  }
  return {...report,reportFile:json,htmlFile:html};
}
module.exports={execute};
