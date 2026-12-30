'use strict';
// Fixed stages only. No shell commands, implicit writes, retries or untrusted grants.
const suite=require('./test-suite'),crypto=require('node:crypto');
function check(ok,message,code='PIPELINE',exit=2){
  if(!ok)throw Object.assign(Error(message),{code,exit});
}
function fields(v,allowed){
  check(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>allowed.includes(k)),'无效的流程字段。');
}
function design(config,ctx){
  fields(config,['version','name','part','edit','artifact','target','flash','mode','suite']);
  const {version,name='工程回归',part,edit,artifact,target,flash,mode}=config;
  check(version===1&&typeof name==='string'&&name.trim()&&name.length<=80&&part===ctx.part,'检查 version、name 和当前工程的准确型号。');
  const tests=config.suite===undefined?null:suite.plan(config.suite,ctx);
  const debug=!!tests?.target;
  const hardware=debug||flash!==undefined;
  const approval={},steps=[];
  if(hardware){
    check(typeof target==='string'&&target.length<=170&&target.length&&typeof artifact==='string'&&/^sha256:[a-f0-9]{64}$/.test(artifact),
      '操作实物目标时须明确绑定已有产物 artifact 和目标 target。');
    check(!edit,'不能在已绑定产物的设备流程中修改源码。');
    if(ctx.platform==='stm32')check(/^[\w.-]{1,120}@[A-F0-9]{24}$/.test(target),'请提供串号@UID。');
    check(['stc','stm32'].includes(ctx.platform),'不支持的目标平台。');
    if(ctx.platform==='stc'&&debug)check(target.startsWith('link1d@'),'调试须绑定 Link1D 目标。');
    steps.push('校验构建快照');
  }else{
    check(target===undefined&&artifact===undefined,'本地构建流程不接受设备或已有产物。');
    if(edit!==undefined){
      fields(edit,['file','base','edits']);
      check(typeof edit.file==='string'&&typeof edit.base==='string','请指定源码路径和文件散列。');
      steps.push('应用源码修改');
    }
    steps.push('检查工程','编译工程');
  }
  if(flash!==undefined){
    fields(flash,['after','protect','restore']);
    check(['run','halt'].includes(flash.after)&&(!flash.restore||['run','halt'].includes(flash.restore)),'下载后或恢复后的状态无效。');
    check(flash.protect===undefined||typeof flash.protect==='string'&&flash.protect.length>0,'无效保护区。');
    check(ctx.platform==='stm32'||flash.protect===undefined&&flash.restore===undefined,'仅 STM32 支持保护区与恢复。');
    check(flash.restore===undefined||['run','halt'].includes(flash.restore),'无效恢复设置。');
    check(!tests||debug||flash.after==='run','串口测试要求下载后运行。');
    approval.write='WRITE';
    steps.push('重新规划下载','写入并核验');
    if(flash.restore)approval.restore='RESTORE';
  }
  if(debug){
    check(ctx.features.includes('debug.open')&&(ctx.platform!=='stm32'||ctx.profile==='Debug'),'当前工程不可调试。');
    check(mode==='reset-halt'||mode==='halt'&&ctx.platform==='stm32','需要明确指定受支持的调试模式。');
    approval.debug='DEBUG';steps.push('附加调试');
  }else check(mode===undefined,'没有调试用例时不接受 mode。');
  if(tests?.serial){
    approval['serial-access']=tests.transmissions?'TX':'READ';
    steps.push('打开串口');
  }
  if(tests){approval.approval=tests.approval;steps.push('执行测试');}
  if(tests?.serial)steps.push('释放串口');
  if(debug)steps.push('结束调试并保持暂停');
  if(flash?.restore)steps.push('备份当前固件','比较原始备份','恢复原始固件');
  return {name,part,steps,approval,tests,hardware,debug};
}
function digest(data){return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');}
function authorize(required,opts){
  for(const key of ['approval','serial-access','write','debug','restore','edit'])
    check(opts[key]===required[key],'请按预览单独确认 --'+key,'APPROVAL',7);
}
async function run(config,plan,io){
  const {name,part,tests,debug,hardware}=plan,{target,artifact,flash,mode}=config;
  const report={format:'mcu/pipeline-1',name,part,started:new Date().toISOString(),stages:[],artifactId:artifact,
    state:'running',passed:false,summary:{},targetState:hardware?'unknown':'external'};
  const started=performance.now();
  let session,serial,stop,backup,recovery;
  async function stage(title,fn,cleanup=false){
    const row={name:title,state:'running'},t=performance.now();
    report.stages.push(row);
    try{
      if(!cleanup)io.step?.(title,Math.min(99,Math.floor((report.stages.length-1)*100/plan.steps.length)));
      const value=await fn();
      row.state='passed';return value;
    }catch(e){
      row.state='failed';row.code=e.code||'FAILED';
      throw e;
    }finally{row.elapsedMs=Math.round(performance.now()-t);}
  }
  const call=(title,cmd,args)=>stage(title,()=>io.call(cmd,args));
  function failure(e){
    const stopped=e.code==='MCU_STOP'||e.code==='CANCELLED';
    const issue={code:stopped?'CANCELLED':e.code||'PIPELINE',message:e.message,exit:stopped?9:e.exit||4};
    if(e.diagnostics)report.diagnostics=e.diagnostics.slice(0,100);
    if(report.failure)(report.cleanup??=[]).push(issue);
    else report.failure=issue;
  }
  try{
    if(hardware)await stage('校验构建快照',io.current);
    else{
      if(config.edit)await stage('应用源码修改',io.edit);
      await call('检查工程','check',{scope:'project'});
      const build=await call('编译工程','build',{});
      report.summary.bytes=build.bytes;report.memory=build.memory;report.artifactId=build.artifactId;
      report.summary.diagnostics=build.diagnostics?.length;
      report.diagnostics=build.diagnostics?.slice(0,100);
    }
    if(hardware&&io.memory){
      const memory=await io.memory();
      report.memory=memory.regions;
      report.summary.bytes=plan.flash?.bytes;
    }
    if(flash){
      const p=await call('重新规划下载','flash plan',{target,artifact,after:flash.after,protect:flash.protect});
      const {planId,expires,...detail}=p;
      check(planId&&digest(detail)===digest(plan.flash),'下载计划发生变化。','STALE',4);
      const written=await call('写入并核验','flash apply',{plan:planId,approval:'WRITE'});
      backup=written.backupId;
      report.summary.backupId=backup;report.summary.verified=written.verified;
      report.targetState=written.targetState||'unknown';
      check(written.verified===true||written.programmed===true&&!debug,'写入后无法确认结果。','VERIFY',8);
      if(flash.restore)check(backup,'未取得原始备份。','BACKUP',8);
    }
    if(debug){
      const r=await call('附加调试','debug open',{target,artifact,mode,approval:'DEBUG'});
      session=r.session;stop=r.stopId;report.targetState=r.targetState;
      check(session&&stop&&r.targetState==='halted'&&r.verified,'无法确认已校验的调试暂停现场。','DEBUG',8);
    }
    if(tests?.serial){
      const {port,baud,framing}=tests.serial;
      serial=(await call('打开串口','serial open',{port,baud:String(baud),...(framing?{framing}:{}),approval:plan.approval['serial-access']})).session;
      check(serial,'串口会话未建立。','SERIAL',8);
    }
    if(tests){
      try{
        report.suite=await call('执行测试','test run',{suiteInput:config.suite,plan:tests.planId,approval:tests.approval,serial,session,artifact:debug?artifact:undefined,stop});
      }catch(e){report.suite=e.suite;throw e;}
      finally{
        if(debug&&report.suite){stop=report.suite.stopId;report.targetState=report.suite.targetState;}
      }
    }
  }catch(e){failure(e);}
  finally{
    if(serial)try{await stage('释放串口',()=>io.call('serial close',{session:serial}),true);}
    catch(e){failure(e);recovery={serial};}
    if(session){
      if(!report.failure)try{
        await stage('结束调试并保持暂停',()=>io.call('debug close',{session,stop,leave:'halt'}),true);
        session=undefined;
      }catch(e){failure(e);}
      if(session)recovery={...recovery,session,stop};
    }
  }
  if(!report.failure&&flash?.restore)try{
    const after=flash.restore;
    const current=await call('备份当前固件','firmware backup',{target});
    check(current.backupId&&current.target===target,'无法确认恢复基线。','TARGET',8);
    const comparison=await call('比较原始备份','firmware compare',{target,backup});
    if(comparison.identical===true)report.summary.restore='unchanged';
    else{
      check(comparison.identical===false,'无法确认差异。','VERIFY',8);
      await stage('恢复原始固件',async()=>{
        const p=await io.call('firmware restore-plan',{target,artifact,baseline:current.backupId,backup,after,protect:flash.protect});
        io.step?.check?.();
        const r=await io.call('firmware restore',{plan:p.planId,approval:'RESTORE'});
        check(r.verified===true,'恢复读回未确认。','VERIFY',8);
        report.targetState=r.targetState;report.summary.restore='verified';
      });
    }
  }catch(e){report.targetState='unknown';failure(e);}
  report.elapsedMs=Math.round(performance.now()-started);
  report.passed=!report.failure;
  report.state=report.passed?'passed':report.failure.code==='CANCELLED'?'cancelled':'failed';
  return {report,recovery};
}
module.exports={design,authorize,digest,run};
