'use strict';
// A single visible operation owns its subprocesses and any pending UI prompts.
// Commit is synchronous. Nothing can interrupt the first erase after the grant.
function createTask(report,tokenSource){
  const ctrl=new AbortController();
  let protectedWrite=false,completedWrite=false,stop=false,last='',percent;
  function check(){
    if(stop&&!protectedWrite)throw ctrl.signal.reason;
  }
  function step(text,value){
    check();last=text;
    if(Number.isFinite(value))percent=Math.min(100,Math.max(0,value));
    report(last,percent,stop,protectedWrite);
  }
  step.check=check;
  step.token=tokenSource?.token;
  step.signal=ctrl.signal;
  step.stop=()=>{
    if(stop)return;
    stop=true;
    tokenSource?.cancel();
    ctrl.abort(Object.assign(Error('用户已停止任务'),{code:'STC_STOP'}));
    report(last,percent,true,protectedWrite);
  };
  step.protect=()=>{check();protectedWrite=true;};
  step.written=()=>{completedWrite=true;protectedWrite=false;};
  step.didWrite=()=>completedWrite;
  step.stopping=()=>stop;
  return step;
}
module.exports={createTask};
