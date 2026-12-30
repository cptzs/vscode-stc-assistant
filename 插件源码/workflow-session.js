'use strict';
const {plan,createReport,execute}=require('./debug-workflow');
const {fail}=require('./debug-inspect');
function deviceAdapter(controller){
  const call=(cmd,stop,args)=>controller.command({cmd,stop,...args});
  const adapter={
    add(p,stop){
      const cmd={location:'break add',function:'call add',handler:'irq add',watch:'watch add'}[p.type];
      return call(cmd,stop,{[p.type==='watch'?'expr':p.type]:p.value,condition:p.condition,hits:p.hits,access:p.access});
    },
    remove:(point,stop)=>call('break remove',stop,{point}),
    resume:stop=>call('debug continue',stop),
    wait:ms=>call('debug wait',undefined,{'timeout-ms':ms}),
    pause:()=>call('debug pause'),
    evaluate:(expr,stop)=>call('debug eval',stop,{expr})
  };
  return adapter;
}
function jobs(config,controller){
  let report,cancel;
  const ctx={dir:config.dir,part:config.info?.part||config.part,platform:config.info?.platform||'stm32'};
  const adapter=deviceAdapter(controller);
  async function dispatch(o,signal){
    if(o.cmd==='workflow status')return report||{state:'idle'};
    if(o.cmd==='workflow cancel'){
      if(!cancel||o.job!==report?.job)fail('JOB','任务已结束或 job 不匹配。',6);
      cancel.abort();return {job:o.job,cancelling:true};
    }
    if(cancel)fail('BUSY','调试任务运行中。请查询 workflow status 或用 workflow cancel 请求停止。',6);
    if(o.cmd!=='workflow run')fail('ARGUMENT','无效的调试任务命令。');
    if(o.approval!=='RUN')fail('APPROVAL','需要明确授权运行调试任务。',7);
    if(!config.artifact||o.artifact!==config.artifact)fail('STALE','会话绑定的构建产物不一致。',4);
    const spec=plan(o.input,ctx);
    if(spec.planId!==o.plan)fail('STALE','任务与预览不匹配。',4);
    const initial=await controller.status();
    if(!initial.stopId||o.stop!==initial.stopId||initial.targetState!=='halted')fail('STALE_STOP','需要当前暂停标识。',6);
    if(signal.aborted)fail('CANCELLED','客户端已断开。',9);
    report=createReport(spec,config.artifact,o.stop);
    cancel=new AbortController();
    const abort=()=>cancel?.abort();
    signal.addEventListener('abort',abort,{once:true});
    try{return await execute(spec,initial,adapter,cancel.signal,report);}
    finally{signal.removeEventListener('abort',abort);cancel=undefined;}
  }
  return {dispatch,busy:()=>!!cancel};
}
module.exports={jobs,deviceAdapter};
