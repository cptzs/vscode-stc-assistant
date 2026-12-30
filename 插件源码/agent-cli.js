'use strict';
const path=require('node:path'),fs=require('node:fs/promises');
const spec=require('./cli-spec'),env=require('./environment-cli'),projects=require('./mcu-projects');
const history=require('./artifact-history');
const paths={
  params:['params list','probe list','params read','params plan','params apply'],
  backup:['probe list','firmware backup','firmware list','firmware compare','firmware export'],
  restore:['firmware list','firmware backup','firmware compare','firmware restore-plan','firmware restore'],
  analyze:['artifact list','artifact info','memory report','stack get','artifact compare'],
  edit:['project info','project files','project config','source symbols','source references','source read','source diff','source edit','check'],
  create:['project init','project info','check'],check:['project info','check'],build:['project info','check','build'],
  flash:['project info','check','build','probe list','firmware backup','target inspect','flash plan','flash apply','flash verify'],
  pipeline:['project info','capabilities','pipeline check','pipeline run','job status','report export'],
  test:['test check','test run','test status','test report'],
  workflow:['project info','workflow check','build','debug open','workflow run','workflow status','debug close'],
  debug:['project info','build','probe list','firmware backup','target inspect','debug open','break add','debug continue','debug wait','irq list','irq add','debug registers','debug eval','debug memory','debug disassemble','debug fault','debug close'],
  serial:['serial list','serial open','serial read','serial status','serial close'],trace:['project info','check','build','debug open','trace start','debug continue','trace read','trace stop','debug pause','debug close','trace report']
};
const limits={
  stc:'STC8 仅串口 ISP，STC32 调试需 Link1D。普通 ISP 写入可能退出仿真。单文件检查使用整工程快照。',
  stm32:'CMSIS-DAP 或 ST-LINK/V2 · SWD。用 probe list 返回的 target 选择探针。调试需要 Debug 产物和匹配的板上映像。硬件观察点不保证捕获同值写入。'
};
const common=Object.keys(spec.commands).filter(n=>['project','serial','env','test','jobs','pipeline'].includes(spec.commands[n].group));
const normal=key=>key.replace(' ','.');
const exists=f=>fs.stat(f).then(s=>s.isFile(),()=>false);
function required(platform,goal){
  if(['test','serial','edit','analyze'].includes(goal))return [];
  if(goal==='backup'||goal==='restore')return platform==='stc'?[]:['openocd'];
  if(goal==='params')return platform==='stm32'?['openocd']:[];
  if(goal==='create')return platform==='stm32'?['firmware']:[];
  const ids=platform==='stm32'?['gcc','cmake','ninja']:['stc'];
  if(platform!=='stc'&&['flash','debug','trace','workflow'].includes(goal))ids.push('openocd');
  return ids;
}
async function inspect(ctx){
  const {opts:o,summary,components,fail}=ctx;
  const goal=o.goal||'build',checks=[],next=[];
  const guide=o.cmd==='agent guide',caps=o.cmd==='capabilities';
  let info,dir,component,problem;
  if(o.project||(!caps&&!o.part&&!['serial','test'].includes(goal))){
    try{
      const found=await projects.identify(o.project||process.cwd(),{parents:true});
      dir=found.dir;
      component=components.find(c=>c.id===found.key);
      if(!component?.service)problem={code:'COMPONENT',message:'请安装并激活同版 '+found.key.toUpperCase()+' Assistant。'};
      else info=await component.service.info(dir);
    }catch(e){
      if(o.project||e.projectCode!=='NO_PROJECT')problem={code:e.projectCode||'PROJECT',message:e.message};
    }
  }
  if(o.part&&!problem){
    let identified;
    try{identified=ctx.identify(o.part);}
    catch(e){
      if(e.code!=='COMPONENT'||caps)throw e;
      problem={code:e.code,message:e.message};
    }
    if(identified){
      if(info&&info.part.toLowerCase()!==identified.part.toLowerCase())fail(4,'CONFLICT','--part 与工程型号不匹配。');
      info??=identified;
      component=components.find(c=>c.id===(info.platform==='stc'?'stc':'stm'));
    }
  }
  if(problem&&caps)fail(problem.code==='COMPONENT'?3:4,problem.code,problem.message);
  const platform=info?.platform,service=component?.service;
  const restriction=info&&service.debugRestriction?.(info.part);
  const unsupported=goal==='trace'&&info&&platform!=='stm32'||['backup','restore'].includes(goal)&&info&&!service.features(info).includes('firmware.backup')||['debug','workflow'].includes(goal)&&info&&!service.features(info).includes('debug.open');
  const source=spec.names.filter(n=>spec.commands[n].group==='source'&&(n!=='source generate'||platform==='stc'));
  const analysis=spec.names.filter(n=>spec.commands[n].group==='analysis'&&(n!=='stack set'||platform==='stm32'));
  const features=info?[...service.features(info),...common.filter(n=>n!=='project compat'||platform==='stc').map(normal),...source.map(normal),...analysis.map(normal)]:[];
  const items=goal==='serial'||goal==='analyze'||unsupported||!info?[]:await env.manager(ctx).list(platform,false);
  const available=Object.fromEntries(items.map(r=>[r.id,r.ready]));
  const interfaces=info?service.parameters(info.part).interfaces:undefined;
  const abilities={};
  for(const name of spec.names){
    const definition=spec.commands[name],hw=definition.group==='hardware';
    const supported=(hw||name==='source generate'||name==='project compat'||name==='stack set'||name==='configure')?(info?features.includes(normal(name)):null):true;
    const needsProject=definition.project==='required-or-cwd';
    const task=name==='stack set'?'build':name==='build'||name==='check'?name:name==='debug open'?'debug':name==='flash apply'?'flash':null;
    const needs=task&&info?required(platform,task):platform!=='stc'&&['firmware backup','firmware compare','firmware restore','params read','flash verify'].includes(name)?['openocd']:[];
    const missing=supported===true?needs.filter(id=>!available[id]):[];
    let reason=null;
    if(supported===false)reason='UNSUPPORTED';
    else if(needsProject&&!dir)reason='PROJECT_REQUIRED';
    else if(missing.length)reason='MISSING_TOOLS';
    else if(name==='debug open'&&platform==='stm32'&&info?.profile==='Release')reason='DEBUG_PROFILE_REQUIRED';
    else if(definition.group==='analysis'&&!['stack set','artifact list'].includes(name))reason='ARTIFACT_UNCHECKED';
    else if(['flash plan','params plan','firmware restore-plan'].includes(name))reason='ARTIFACT_UNCHECKED';
    else if(name==='firmware export')reason='BACKUP_UNCHECKED';
    else if(hw&&!['probe list','params list','firmware list','workflow check'].includes(name))reason='DEVICE_OR_SESSION_UNCHECKED';
    else if(['test run','test status','test cancel'].includes(name))reason='DEVICE_OR_SESSION_UNCHECKED';
    else if(definition.group==='serial'&&name!=='serial list')reason='PORT_OR_SESSION_UNCHECKED';
    else if(['project init','project import'].includes(name)&&!summary.some(c=>c.compatible))reason='COMPONENT_REQUIRED';
    else if(['env plan','env export','env import','env apply'].includes(name)&&!summary.some(c=>c.compatible))reason='COMPONENT_REQUIRED';
    abilities[name]={supported,available:reason?(reason.endsWith('UNCHECKED')?null:false):true,reason,
      ...(missing.length?{missing,next:{command:'env plan',args:{components:missing.join(',')}}}:{}),
      evidence:info?'project-or-part-and-local-files':'installed-components',...spec.deviceImpact(definition,platform,interfaces),
      ...(definition.effectNote?{effectNote:definition.effectNote}:{})};
  }
  const commands=spec.names.filter(name=>abilities[name].supported!==false);
  const inspection=features.includes('debug.registers')?{...service.inspection(info),requiresCurrentStop:true}:undefined;
  const workflow=features.includes('workflow.check')?require('./debug-workflow').limits(platform):undefined;
  const testing={...require('./test-suite').limits,serial:true,firmware:info?features.includes('debug.open'):null,exports:['json','html']};
  const base={...info,dir,inspection,workflow,testing,commands,features,components:summary,limits:restriction||limits[platform],deviceVerified:false};
  if(caps)return {...base,abilities,evidence:'local-files-only'};
  if(goal==='test'&&!problem){
    checks.push({id:'suite',ready:true,scope:'offline-validation'});
  }else if(goal==='serial'){
    const shell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    checks.push({id:'powershell',ready:await exists(shell),path:shell});
  }else if(problem){
    checks.push({id:problem.code==='COMPONENT'?'component':'project',ready:false,...problem});
    if(problem.code==='COMPONENT')next.push({action:'install-extension',message:problem.message});
  }else if(unsupported){
    checks.push({id:goal,ready:false,code:'UNSUPPORTED',message:restriction||'该型号尚不支持此 CLI 操作。'});
    if(goal==='debug')next.push({command:'agent guide',args:{goal:'serial'}});
  }else if(!info||goal==='analyze'&&!dir){
    checks.push({id:'project',ready:false,code:'PROJECT_REQUIRED',message:goal==='analyze'?'查询构建历史需指定工程目录。':'请选择助手工程或用 --part 指定型号检查依赖。'});
    next.push({command:'project import',requires:['source']});
  }else if(goal==='analyze'){
    try{
      const entries=await history.load(history.location(component.ext.storage,dir));
      const count=entries.length;
      checks.push({id:'history',ready:count>0,count,...(!count?{code:'NO_HISTORY'}:{})});
      if(!count)next.push({command:'agent guide',args:{goal:'build',project:dir}});
    }catch(e){checks.push({id:'history',ready:false,code:'HISTORY',message:e.message});}
  }else{
    if(dir){
      checks.push({id:'project',ready:true,path:dir});
      if(info.main)checks.push({id:'main',path:info.main,ready:await exists(path.join(dir,info.main))});
      if(platform==='stm32')checks.push({id:'CMakeLists.txt',ready:await exists(path.join(dir,'CMakeLists.txt'))});
    }
    if(['debug','trace','workflow'].includes(goal)&&platform==='stm32'&&info.profile==='Release'){
      checks.push({id:'profile',ready:false,code:'DEBUG_PROFILE_REQUIRED'});
      next.push({command:'project set',args:{key:'profile',value:'Debug'}});
    }
    const missing=[];
    for(const id of required(platform,goal)){
      const item=items.find(r=>r.id===id);
      checks.push(item||{id,ready:false,code:'MISSING_COMPONENT'});
      if(!item?.ready)missing.push(id);
    }
    if(missing.length)next.push({command:'env plan',args:{components:missing.join(',')}});
  }
  const ready=checks.every(r=>r.ready);
  const result={...base,goal,ready,scope:dir?'project':info?'part':'installation',checks,missing:checks.filter(r=>!r.ready).map(r=>r.id),
    next,verification:'仅检查已注册组件、工程和本地文件。未运行编译器、连接设备或检查在线更新。'};
  if(!guide)return result;
  const count=checks.find(c=>c.id==='history')?.count||0;
  const steps=paths[goal].filter(name=>commands.includes(name)&&(name!=='artifact compare'||count>1))
    .map(name=>spec.guideStep(spec.commands[name],abilities[name]));
  return {...result,steps:unsupported||!info&&!['serial','test'].includes(goal)||goal==='analyze'&&!ready?[]:steps,
    prerequisites:['schema','capabilities','doctor'],schemaExample:'schema --command "serial open" --format json',
    guidance:[...(goal==='pipeline'?['先核对 pipeline check 预览及所需权限。批准后使用新计划，失败时不要重放。']:[]),...(goal==='test'?['test check 预览，按需绑定已授权会话。纯串口用 --serial，固件用 --session --stop --artifact。仅在获取操作授权后执行 test run。可用 --out 保存 JSON，--html 导出离线报告。']:[]),
      ...(goal==='workflow'?['先 workflow check 预览。只在已授权且固件匹配的暂停会话中执行 workflow run。任务会继续和暂停目标。失败或失联先 workflow status，取消须提供当前 job。']:[]),
      ...(goal==='trace'&&platform==='stm32'?['先 check --events on 核对资源占用。build --events on 需要重新生成固件。写板需另行授权。确认固件匹配后 debug open --live on，暂停时 trace start --source events。trace read --duration-ms 0 可读一次。']:[]),
      ...(goal==='debug'&&inspection?['按需查询 inspection 中支持的寄存器、存储区和条件断点。不要将不支持的条件降级为普通断点。仅暂停后可 debug offer。接收 GUI 移交用 debug accept --ticket - --approval HANDOFF，改用新 session 和 stopId。确认 owner 为 cli 后可关闭原窗口，宿主空闲 10 分钟后释放，目标可能仍暂停。应主动关闭并确认运行状态。']:[]),
      ...(restriction?[restriction]:[]),
      ...(goal==='params'&&platform==='stc'?['先用 params list 核对型号和档位。不要写入 readOnly 接口。写入必须有当前 build 的 artifactId 并覆盖程序。模式切换单独通过串口进行。']:[]),
      ...(!unsupported&&info?steps.filter(s=>s.effectsByInterface||s.effectNote).map(s=>s.name+' · '+spec.describeEffects(s)):[]),
      ...(!unsupported&&['backup','restore'].includes(goal)&&platform!=='stm32'?['STC32 仅支持 Link1D。备份或比较会复位并需 RESET。']:[]),
      ...(!unsupported&&goal==='restore'?['需要当前 build 的 artifactId、历史 backup 和恢复前新建的完整程序区 baseline。恢复单独授权 RESTORE。']:[]),
      ...(goal==='analyze'?['比较时 --artifact 指定基线，--other 指定新构建。优先使用 buildId。历史记录不授予下载权限，栈预留和编译估算不能作为实测峰值。']:[]),
      '先处理 checks 中的缺项。仅对可信工程执行编译脚本，CLI 只读取已保存的文件。',
      '工程写入先预览再用 --apply 确认。STC 条款须由本人确认。',
      '仅在用户授权后打开串口、发送、连接、复位或写板。先核实型号和备份要求，不得在失败后自动重试写入。',
      ...(restriction?[]:['debug open 不下载程序，需先核实板上固件。每次暂停取最新 stopId。完成后关闭会话，报告未核实的状态。'])]};
}
module.exports={inspect};
