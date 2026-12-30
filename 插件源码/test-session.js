'use strict';
const suite=require('./test-suite'),{fail}=require('./debug-inspect');
function tests(config,controller,isSerial,request){
  const ctx=isSerial?null:{dir:config.dir,part:config.info?.part||config.part,platform:config.info?.platform||'stm32'};
  let active,last;
  async function dispatch(o,signal){
    if(o.cmd==='test status')return last||{state:'idle'};
    if(o.cmd==='test cancel'){
      if(!active||!last||active.job!==o.job||o.job!==last.job)fail('JOB','没有匹配的运行中测试。',6);
      active.abort();return {job:o.job,cancelling:true};
    }
    if(o.cmd!=='test run')fail('ARGUMENT','无效的测试操作。');
    if(active)fail('BUSY','已有测试正在运行。',6);
    const spec=suite.plan(o.input,ctx);
    if(spec.planId!==o.plan||isSerial===!!spec.target)fail('STALE','测试计划与当前会话不匹配。',4);
    if(spec.approval!==o.approval)fail('APPROVAL','需要 --approval '+spec.approval,7);
    if(!isSerial&&(!config.artifact||o.artifact!==config.artifact))fail('STALE','固件与当前调试会话不匹配。',4);
    const cancel=new AbortController(),token=AbortSignal.any([cancel.signal,signal]);
    active=cancel;
    const rpc=(opts,sig)=>isSerial?controller.command(opts,sig):request(o.serialDir,{...opts,session:o.serial},true,sig);
    let lease;
    try{
      const initial=isSerial?null:await controller.status();
      if(!isSerial&&(!initial.stopId||initial.stopId!==o.stop||initial.targetState!=='halted'))
        fail('STALE_STOP','请获取最新的暂停标识。',6);
      if(spec.serial){
        const r=await rpc({cmd:'serial reserve',...spec.serial,tx:!!spec.transmissions});
        lease=r.lease;
        if(!lease)fail('SERIAL','未能独占串口。',6);
      }
      if(token.aborted)fail('CANCELLED','已取消。',9);
      const io=isSerial?{}:require('./workflow-session').deviceAdapter(controller);
      io.serial=async(p,sig)=>{
        const opts={cmd:p.send===undefined?'serial read':'serial exchange',lease,encoding:p.send===undefined?p.replyEncoding:p.encoding,
          input:p.send,eol:p.eol,'reply-encoding':p.replyEncoding,until:p.until,'max-bytes':'4096','duration-ms':String(p.timeoutMs)};
        return rpc(opts,sig);
      };
      last=suite.create(spec,config.artifact,initial?.stopId);
      active.job=last.job;
      return await suite.execute(spec,initial,io,token,last);
    }finally{
      if(lease){
        try{await rpc({cmd:'serial release',lease});}
        catch(e){
          if(last&&last.job===active.job){
            last.passed=false;last.state='failed';last.failure={code:'RELEASE',exit:8,message:'未能确认串口释放。'+e.message};
          }
        }
      }
      active=undefined;
    }
  }
  return {dispatch,busy:()=>!!active};
}
module.exports={tests};
