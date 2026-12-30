'use strict';
// Link1D exposes a halted PC, one hardware breakpoint and stopped memory reads.
// Never emulate extra breakpoints by patching user Flash.
const {setTimeout:delay}=require('node:timers/promises');
const {random,reject}=require('./session-service');
const inspect=require('./debug-inspect');
const features=['debug.offer','debug.accept','debug.revoke','debug.resources','workflow.check','workflow.run','workflow.status','workflow.cancel','debug.registers','debug.memory','debug.open','debug.status','debug.wait','debug.pause','debug.continue','debug.step','debug.stack',
  'debug.eval','debug.symbols','debug.close','break.add','break.list','break.remove','watch.monitor','watch.list','watch.remove','watch.until'];
async function controller(config,id,dev,shutdown){
  let pc,stopId,reason='reset',running=false,point,next=1;
  const monitors=new Map();
  // Waits may overlap pause. Serialize only the physical transactions, not idle time.
  let tail=Promise.resolve();
  function exclusive(fn){const r=tail.then(fn);tail=r.catch(()=>{});return r;}
  function stopped(address,why){
    if(!Number.isSafeInteger(address))reject('STATE','后端未返回有效 PC。');
    pc=address;stopId=random();running=false;reason=why;
  }
  async function refresh(){
    if(!running)return;
    const r=await dev.state();
    if(!r.running)stopped(r.pc,point?.address===r.pc?'breakpoint-hit':'halted');
  }
  async function read(expr){
    if(typeof expr!=='string'||expr.length>160||/[\r\n]/.test(expr))reject('EXPRESSION','无效的变量表达式。',2);
    return dev.read(expr,pc);
  }
  async function status(){
    await refresh();
    if(running)return {session:id,targetState:'running'};
    const values=[];
    for(const [pointId,expr] of monitors){
      try{values.push({pointId,expr,...await read(expr)});}catch(e){values.push({pointId,expr,error:e.message});}
    }
    return {session:id,targetState:'halted',reason,stopId,frame:dev.frame(pc),values,
      pointId:reason==='breakpoint-hit'?point?.pointId:undefined};
  }
  async function one(){
    const r=await dev.step();
    if(r.running){running=true;stopId=undefined;reject('STATE','单步后目标仍在运行。');}
    stopped(r.pc,point?.address===r.pc?'breakpoint-hit':'step');
  }
  async function dispatch(o){
    const cmd=o.cmd;
    if(cmd.startsWith('workflow ')||!features.includes(cmd.replace(' ','.'))&&!(cmd==='call add'&&dev.calls))reject('UNSUPPORTED','此调试目标不支持该命令。',3);
    if(cmd==='debug status')return status();
    if(cmd==='debug pause'){
      await refresh();
      if(running){
        const r=await dev.pause();
        if(r.running)reject('STATE','未能暂停目标。');
        stopped(r.pc,'pause');
      }
      return status();
    }
    if(cmd==='debug symbols')return dev.symbols();
    if(cmd==='break list')return {points:point?[point]:[],limit:1};
    if(cmd==='watch list')return {monitors:[...monitors].map(([pointId,expr])=>({pointId,expr}))};
    if(!stopId||running||o.stop!==stopId)reject('STALE_STOP','请获取最新的暂停标识。');
    if(['break add','call add'].includes(cmd)&&[o.condition,o.once,o.hits].some(v=>v!==undefined))
      reject('UNSUPPORTED','此目标不支持条件、命中次数或一次性断点。',3);
    if(cmd==='debug registers')return {stopId,...await inspect.registers(o.fields,dev.registerNames,keys=>dev.registers(keys,pc))};
    if(cmd==='debug memory')return {stopId,...await inspect.memory(o,dev.regions())};
    if(cmd==='debug close'){
      if(!['halt','run'].includes(o.leave))reject('ARGUMENT','--leave halt 或 run。',2);
      await dev.clear();
      if(o.leave==='run'){
        const r=await dev.go();
        if(!r.running)reject('STATE','退出时未确认运行状态。');
      }
      await shutdown();
      return {closed:true,lastRequested:o.leave};
    }
    if(cmd==='debug stack')return {stopId,frames:[dev.frame(pc)],partial:true};
    if(cmd==='debug eval')return {stopId,expr:o.expr,...await read(o.expr)};
    if(cmd==='watch monitor'){
      if(monitors.size>=16)reject('LIMIT','最多监视 16 个变量。');
      const value=await read(o.expr),pointId='m'+next++;
      monitors.set(pointId,o.expr);
      return {pointId,expr:o.expr,...value,mode:'on-stop'};
    }
    if(cmd==='watch remove'){
      if(!monitors.delete(o.point))reject('POINT','没有该监视项。');
      return {removed:o.point};
    }
    if(cmd==='break remove'){
      if(!point||point.pointId!==o.point)reject('POINT','没有该断点。');
      await dev.clear();point=undefined;
      return {removed:o.point};
    }
    await dev.fresh();
    if(cmd==='break add'||cmd==='call add'){
      if(point)reject('NO_SLOT','请先移除现有硬件断点。');
      const location=cmd==='call add'?o.function:o.location;
      const address=dev.resolve(location,cmd==='call add');
      if(!Number.isSafeInteger(address))reject('LOCATION','没有唯一的可执行地址，请核对相对路径、行号或函数。',4);
      point={pointId:String(next++),location,address,resolved:dev.frame(address),armedOnContinue:true};
      return point;
    }
    if(cmd==='debug continue'){
      await dev.clear();
      if(point?.address===pc)await one();
      if(point)await dev.arm(point.address);
      const r=await dev.go();
      running=r.running;
      if(running)stopId=undefined;
      else stopped(r.pc,point?.address===r.pc?'breakpoint-hit':'halted');
      return status();
    }
    const until=cmd==='watch until',limit=until?Number(o.steps):512;
    if(until&&(!Number.isInteger(limit)||limit<1||limit>512))reject('ARGUMENT','--steps 需要 1 至 512。',2);
    if(!until&&!['into','over','instruction'].includes(o.kind))reject('ARGUMENT','支持 into、over、instruction。',2);
    const from=dev.frame(pc),start=pc,prior=until?await read(o.expr):null;
    let resume,done=0,changed=false,hit=false;
    const end=Date.now()+5000;
    await dev.clear();
    while(done<limit&&Date.now()<end){
      if(o.kind==='over'&&resume===undefined)resume=dev.returnPc(pc);
      await one();done++;
      if(until)changed=(await read(o.expr)).value!==prior.value;
      if(reason==='breakpoint-hit'){hit=true;break;}
      if(until){if(changed){reason='value-changed';hit=true;break;}continue;}
      if(o.kind==='instruction'){hit=true;break;}
      if(resume!==undefined&&pc!==resume)continue;
      resume=undefined;
      const now=dev.frame(pc);
      if(now.line&&(now.file!==from.file||now.line!==from.line||pc===start)){hit=true;break;}
    }
    if(!hit)reason='step-limit';
    return {...await status(),steps:done,...(until?{mode:'single-step',changed,before:prior.value,after:(await read(o.expr)).value}:{})};
  }
  const initial=await dev.state();
  if(initial.running)reject('STATE','调试入口未暂停。');
  stopped(initial.pc,'reset');
  return {status,rotate(next){id=next;stopId=random();return stopId;},async command(o){
    if(o.cmd!=='debug wait')return exclusive(()=>dispatch(o));
    const ms=Number(o['timeout-ms']);
    if(!Number.isInteger(ms)||ms<1||ms>60000)reject('ARGUMENT','等待时间应为 1 至 60000 ms。',2);
    const end=Date.now()+ms;
    do{
      const r=await exclusive(status);
      if(r.targetState==='halted')return r;
      await delay(Math.min(80,Math.max(1,end-Date.now())));
    }while(Date.now()<end);
    reject('TIMEOUT','等待超时，目标可能仍在运行。',9);
  }};
}
module.exports={features,controller};
