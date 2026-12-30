'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const suite=require('./test-suite'),report=require('./test-report'),io=require('./cli-host');
async function destination(name,ext,fail){
  if(!name)return;
  const file=path.resolve(name);
  if(path.extname(file).toLowerCase()!==ext)fail(2,'OUTPUT','请指定新的 '+ext+' 文件。');
  try{await fs.lstat(file);fail(4,'OUTPUT','文件已存在。请换一个输出路径。');}catch(e){if(e.code!=='ENOENT')throw e;}
  if(!(await fs.stat(path.dirname(file))).isDirectory())fail(4,'OUTPUT','没有找到输出目录。');
  return file;
}
async function execute(o,{registry,version,fail,loadProject,lock}){
  if(o.cmd==='test report'){
    const file=await destination(o.out,'.html',fail);
    const stat=await fs.stat(o.file);
    if(!stat.isFile()||stat.size>4194304)fail(4,'REPORT','请选择不超过 4 MiB 的测试 JSON 文件。');
    const html=report.render(JSON.parse(await fs.readFile(o.file,'utf8')));
    await fs.writeFile(file,html,{flag:'wx'});
    return {file,bytes:Buffer.byteLength(html)};
  }
  const serialDir=path.resolve(registry)+'#'+version;
  const run=o.cmd==='test run';
  if(!run&&o.cmd!=='test check'){
    if(!!o.serial===!!o.session)fail(2,'ARGUMENT','仅指定 --serial 或 --session 之一。');
    if(o.serial)return io.request(serialDir,{cmd:o.cmd,session:o.serial,job:o.job},true);
    const {service,...ctx}=await loadProject();
    return service.hardware({...ctx,opts:o});
  }
  const input=o.suiteInput??await require('./workflow-cli').load(o.file,fail);
  const project=suite.needsDebug(input)?await loadProject():null;
  if(project){
    project.info=await project.service.info(project.dir);
    if(!project.service.features(project.info).includes('debug.open'))
      fail(3,'UNSUPPORTED',project.service.debugRestriction?.(project.info.part)||'此目标不支持在线调试，请使用纯串口套件。');
  }
  const spec=suite.plan(input,project&&{...project.info,dir:project.dir});
  if(!run)return spec;
  if(o.plan!==spec.planId)fail(4,'STALE','套件、目标或工程变化，请重新 test check。');
  if(o.approval!==spec.approval)fail(7,'APPROVAL','请核对测试操作，需要 --approval '+spec.approval);
  if(!!spec.serial!==!!o.serial)fail(2,'ARGUMENT','需要按套件内容指定串口会话 --serial。');
  if(project?!(o.session&&o.stop&&o.artifact):o.session||o.stop||o.artifact)
    fail(2,'ARGUMENT','只有固件测试需要同时提供 --session、--stop 和 --artifact。');
  const json=await destination(o.out,'.json',fail),html=await destination(o.html,'.html',fail);
  const opts={cmd:o.cmd,approval:o.approval,plan:o.plan,input,session:o.session||o.serial,serial:o.serial,serialDir,artifact:o.artifact,stop:o.stop};
  let result;
  if(project){
    const {service,...ctx}=project;
    const release=await lock(ctx.dir);
    try{
      await require('./session-service').validateBuild({...ctx,opts},service,o);
      result=await service.hardware({...ctx,opts});
    }finally{release();}
  }else result=await io.request(serialDir,opts,true);
  for(const [file,key,render] of [[json,'reportFile',()=>JSON.stringify(result,null,2)+'\n'],[html,'htmlFile',()=>report.render(result)]]){
    if(!file)continue;
    try{await fs.writeFile(file,render(),{flag:'wx'});result[key]=file;}
    catch(e){(result.exportErrors??=[]).push(e.message);}
  }
  if(!result.passed||result.exportErrors){
    const issue=result.failure||{code:'OUTPUT',message:'测试已执行，报告写入失败。请从响应恢复数据，不要重跑。',exit:4};
    throw Object.assign(Error(issue.message),{exit:issue.exit,code:issue.code,suite:result});
  }
  return result;
}
module.exports={execute,destination};
