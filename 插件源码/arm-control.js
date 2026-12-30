'use strict';
// A detached worker owns exactly one GDB/OpenOCD pair. No shared TCP control port.
const path=require('node:path'),fs=require('node:fs/promises');
const {EventEmitter}=require('node:events');
const swd=require('./stm32-swd'),mi=require('./stm32-mi');
const {inspector,breakpointOptions}=require('./stm32-inspect');
const features=['debug.offer','debug.accept','debug.revoke','debug.resources','workflow.check','workflow.run','workflow.status','workflow.cancel','irq.list','irq.add','trace.start','trace.read','trace.stop','debug.registers','debug.memory','debug.disassemble','debug.fault','debug.status','debug.wait','debug.pause','debug.continue','debug.step','debug.stack','debug.locals',
  'debug.eval','debug.close','break.add','break.list','break.remove','call.add','watch.monitor','watch.stream','watch.add','watch.list','watch.remove'];
const {random,reject}=require('./session-service');
function expression(expr){
  if(typeof expr!=='string'||expr.length>200||!/^[_a-z]\w*(?:\.[_a-z]\w*|\[\d{1,6}\])*$/i.test(expr))
    reject('EXPRESSION','仅支持变量名、结构体字段和固定数组下标。',2);
  return expr;
}
async function controller(config,id,server,shutdown){
  const {elf,gdb}=config;
  const live=config.live?require('./stm32-trace').channel(server.tracePort,server.samples):null;
  const locations=new Map();
  let sampling=false,stream;
  let state='starting',stopId,last,sequence=0;
  const events=new EventEmitter(),points=new Map(),monitors=new Map();
  const g=mi.connect(gdb,path.dirname(elf),msg=>{
    if(msg.kind==='running'){state='running';stopId=undefined;last=undefined;}
    if(msg.kind==='stopped'){
      state='halted';stopId=random();
      const d=msg.data;
      const point=d.bkptno||d.wpt?.number||d['hw-rwpt']?.number||d['hw-awpt']?.number;
      const pointKey=point?.split('.')[0];
      if(points.get(pointKey)?.once)points.delete(pointKey);
      last={reason:d.reason||'attached',pointId:point,frame:d.frame,gdbReported:d.value,signal:d['signal-name']};
      events.emit('stop');
    }
  },()=>{state='closed';events.emit('stop');shutdown();});
  const send=g.send;
  const inspect=inspector(send,require('./stm32-devices').get(config.part));
  const read=async expr=>(await send('-data-evaluate-expression '+JSON.stringify(expression(expr)))).value;
  const status=async()=>{
    const values=[];
    if(state==='halted')for(const [pointId,expr] of monitors){
      try{values.push({pointId,expr,value:await read(expr)});}catch(e){values.push({pointId,expr,error:e.message});}
    }
    return {session:id,targetState:state,stopId,...last,values};
  };
  async function wait(ms){
    if(state!=='halted')await new Promise((ok,deny)=>{
      const done=()=>{clearTimeout(timer);ok();};
      const timer=setTimeout(()=>{events.off('stop',done);deny(Object.assign(Error('等待暂停超时，目标可能仍在运行。'),{exit:9,code:'TIMEOUT'}));},ms);
      events.once('stop',done);
    });
    if(state!=='halted')reject('STATE','目标未暂停。');
    return status();
  }
  try{
    await send('-gdb-set mi-async on');
    await send('-gdb-set may-call-functions off');
    await send('-gdb-set pagination off');
    await send('-gdb-set print elements 32');
    await send('-file-exec-and-symbols '+JSON.stringify(path.basename(elf)));
    await send('-target-select extended-remote 127.0.0.1:'+server.port);
    await wait(5000);
  }catch(e){live?.close();g.kill();throw e;}
  async function rollback(number){
    try{await send('-break-delete '+number);}
    catch{await shutdown();reject('POINT','断点回滚失败，已终止会话。',8);}
  }
  async function command(o){
    const cmd=o.cmd;
    if(cmd.startsWith('workflow ')||!features.includes(cmd.replace(' ','.')))reject('ARGUMENT','未知会话命令。',2);
    if(cmd==='debug status')return status();
    if(cmd==='trace read'||cmd==='trace stop'){
      if(!stream||o.stream!==stream.info.streamId)reject('STREAM','事件流不存在、已停止或标识不匹配。');
      if(cmd==='trace stop'){
        const result=await stream.stop();stream=undefined;return result;
      }
      if(sampling)reject('BUSY','已有实时采样任务。');
      sampling=true;
      try{return await stream.collect(o['duration-ms']);}
      finally{sampling=false;}
    }
    if(cmd==='watch stream'){
      const loc=locations.get(o.expr),period=Number(o['period-ms']),duration=Number(o['duration-ms']);
      if(!live||!loc)reject('LIVE','先以 --live on 打开调试并在暂停时 watch monitor 该静态 SRAM 对象。',3);
      if(!Number.isInteger(period)||period<20||!Number.isInteger(duration)||duration<period||duration>30000)
        reject('ARGUMENT','采样周期至少 20 ms，时长应介于周期与 30000 ms 之间。',2);
      if(sampling||state!=='running')reject('STATE','需运行中且没有其他采样任务。');
      sampling=true;
      try{
        const samples=[],start=performance.now();
        for(let t=0;t<duration&&state==='running';t+=period){
          const delay=t-(performance.now()-start);
          if(delay>0)await new Promise(ok=>setTimeout(ok,Math.min(delay,100)));
          if(delay>100){t-=period;continue;}
          if(state!=='running'||performance.now()-start>=duration)break;
          const [word]=await live.read([loc.address-loc.address%4,1]);
          const raw=(word>>>(8*(loc.address%4)))%(2**(8*loc.size));
          samples.push({ms:Math.round(performance.now()-start),raw});
          t=Math.max(t,Math.floor((performance.now()-start)/period)*period);
        }
        return {expr:o.expr,periodMs:period,bytes:loc.size,targetState:state,samples};
      }finally{sampling=false;}
    }
    if(cmd==='debug wait'){
      const ms=Number(o['timeout-ms']);
      if(!Number.isInteger(ms)||ms<1||ms>60000)reject('ARGUMENT','等待时间应为 1 至 60000 ms。',2);
      return wait(ms);
    }
    if(cmd==='debug pause'){
      if(state==='running')await send('-exec-interrupt --all');
      return wait(6000);
    }
    if(cmd==='break list')return {points:[...points.values()]};
    if(cmd==='watch list')return {monitors:[...monitors].map(([pointId,expr])=>({pointId,expr})),points:[...points.values()].filter(p=>p.access)};
    if(!stopId||state!=='halted'||stopId!==o.stop)reject('STALE_STOP','目标在运行或暂停标识已过期，请重新查询 debug status。');
    if(cmd==='trace start'){
      if(!live||!['events','swo'].includes(o.source))reject('UNSUPPORTED','请使用 debug open --live on。',3);
      if(stream||sampling)reject('BUSY','请先停止当前采集。');
      if(o.source==='swo'){
        if(o.approval!=='TRACE')reject('APPROVAL','SWO 需要 TRACE。',7);
        stream=await require('./stm32-swo').open(config.part,server.hardware,live,{traceMHz:Number(o['trace-mhz']),swoKHz:Number(o['swo-khz'])});
        return stream.info;
      }
      const symbol=await send('-data-evaluate-expression "&EventRecorderInfo"').catch(()=>null);
      const address=Number(/\b0x[\da-f]{1,8}\b/i.exec(symbol?.value)?.[0]);
      if(!address)reject('TRACE_SYMBOL','缺少 EventRecorderInfo，请通过 build --events on 构建并核对板上程序。',3);
      if(stopId!==o.stop)reject('STALE_STOP','暂停现场已改变。');
      stream=require('./stm32-event-stream').create(config.part,server.image,address,live.read);
      return stream.info;
    }
    if(cmd==='irq list'){
      const result=await inspect.interrupts();
      if(stopId!==o.stop)reject('STALE_STOP','暂停现场已改变。');
      return {stopId,...result};
    }
    const op=cmd.slice(6);
    if(['registers','memory','disassemble','fault'].includes(op)&&cmd.startsWith('debug ')){
      const result=await inspect[op](o);
      if(state!=='halted'||stopId!==o.stop)reject('STALE_STOP','暂停现场已改变。');
      return {stopId,...result};
    }
    if(cmd==='debug eval')return {stopId,expr:o.expr,value:await read(o.expr)};
    if(cmd==='debug stack')return {stopId,frames:(await send('-stack-list-frames 0 31')).stack};
    if(cmd==='debug locals')return {stopId,variables:(await send('-stack-list-variables --simple-values')).variables};
    if(cmd==='debug continue'){
      await send('-exec-continue');
      return status();
    }
    if(cmd==='debug step'){
      const steps={into:'step',over:'next',out:'finish',instruction:'step-instruction'};
      if(!Object.hasOwn(steps,o.kind))reject('ARGUMENT','请选择 into / over / out / instruction。',2);
      await send('-exec-'+steps[o.kind]);return wait(12000);
    }
    if(cmd==='debug close'){
      if(!['halt','run'].includes(o.leave))reject('ARGUMENT','离开状态必须为 halt 或 run。',2);
      await stream?.stop();stream=undefined;
      if(points.size)await send('-break-delete '+[...points.keys()].join(' '));
      points.clear();
      if(o.leave==='run')await send('-exec-continue');
      await send('-target-disconnect');
      await shutdown();
      return {closed:true,lastRequested:o.leave};
    }
    if(cmd==='watch monitor'){
      if(monitors.size>=16)reject('LIMIT','最多同时监视 16 个表达式。');
      const value=await read(o.expr),pointId='m'+(++sequence);
      if(live)locations.set(o.expr,await locate(o.expr));
      monitors.set(pointId,o.expr);return {pointId,expr:o.expr,value,mode:live?'on-stop+stream':'on-stop'};
    }
    if(cmd==='break remove'||cmd==='watch remove'){
      const expr=monitors.get(o.point);
      if(!monitors.delete(o.point)){
        if(!points.has(o.point))reject('POINT','找不到该点。');
        await send('-break-delete '+o.point);points.delete(o.point);
      }
      if(expr&&![...monitors.values()].includes(expr))locations.delete(expr);
      return {removed:o.point};
    }
    const options=breakpointOptions(o);
    const {condition,hits,once}=options;
    let point;
    if(cmd==='watch add'){
      if(o.once!==undefined||o.hits!==undefined)reject('ARGUMENT','观察点不支持 hits 或 once。',2);
      const mode={change:'',read:'-r ',access:'-a '};
      if(!Object.hasOwn(mode,o.access))reject('ARGUMENT','观察方式为 change / read / access。',2);
      const expr=expression(o.expr),{address,size}=await locate(expr);
      const typed='*(unsigned '+({1:'char',2:'short',4:'int'})[size]+' *)0x'+address.toString(16);
      if([...points.values()].filter(p=>p.access).length>=server.hardware.comparators)
        reject('NO_SLOT','没有剩余的 DWT 观察点。');
      const result=await send('-break-watch '+mode[o.access]+JSON.stringify(typed));
      const w=result.wpt||result['hw-rwpt']||result['hw-awpt'];
      if(!w?.number)reject('WATCH','GDB 未确认硬件观察点。');
      if(!/^[1-9]\d*$/.test(w.number))reject('WATCH','观察点编号无效。');
      try{
        const type=(await send('-break-info '+w.number)).BreakpointTable?.body?.[0]?.type||'';
        if(!/hw watchpoint|read watchpoint|acc watchpoint|access watchpoint/.test(type))
          reject('WATCH','无法确认硬件观察点类型 '+type);
        if(condition){
          await send('-break-condition '+w.number+' '+JSON.stringify(condition));
          const check=(await send('-break-info '+w.number)).BreakpointTable?.body?.[0];
          if(check?.cond!==condition)reject('WATCH','GDB 未确认观察点条件。',8);
        }
        point={type,pointId:w.number,expr,address:'0x'+address.toString(16),size,access:o.access,condition};
      }catch(e){
        await rollback(w.number);
        throw e;
      }
    }else{
      const location=cmd==='irq add'?o.handler:cmd==='call add'?o.function:o.location;
      if(typeof location!=='string'||location.length>512)reject('ARGUMENT','无效的断点位置。',2);
      if(cmd!=='break add'?!/^[A-Za-z_]\w*$/.test(location):!/^[-\w./ ]+\.[ch]:[1-9]\d*$/i.test(location))
        reject('ARGUMENT','断点需要相对文件路径:行号，函数断点使用 C 函数名。',2);
      if(location.trimStart().startsWith('-'))reject('ARGUMENT','无效的断点路径。',2);
      const irq=cmd==='irq add'?await inspect.interrupt(location):undefined;
      if(stopId!==o.stop)reject('STALE_STOP','暂停现场已改变。');
      const args=['-break-insert','-h'];
      if(once)args.push('-t');
      if(hits>1)args.push('-i',String(hits-1));
      if(condition)args.push('-c',JSON.stringify(condition));
      const b=(await send([...args,JSON.stringify(irq?'*'+irq.address:location)].join(' '))).bkpt;
      if(!/^[1-9]\d*$/.test(b?.number))reject('POINT','GDB 未确认断点。',8);
      if(irq&&Number(b.addr)!==Number(irq.address)||condition&&b.cond!==condition||once&&b.disp!=='del'||hits>1&&Number(b.ignore)!==hits-1){
        await rollback(b.number);
        reject('POINT','GDB 未确认完整断点条件。',8);
      }
      point={pointId:b.number,location,resolved:b,...options,irq};
    }
    points.set(point.pointId,point);return point;
  }
  async function locate(expr){
    const size=Number((await send('-data-evaluate-expression "sizeof('+expr+')"')).value);
    const device=require('./stm32-devices').get(config.part);
    const text=(await send('-data-evaluate-expression "&('+expr+')"')).value;
    const m=/\b0x[\da-f]+/i.exec(text);
    if(!m)reject('ADDRESS','变量地址不可用。');
    const address=Number(m[0]);
    if(![1,2,4].includes(size)||address%size||address<device.ramBase||address+size>device.ramEnd)
      reject('UNSUPPORTED','需要自然对齐的 1、2 或 4 字节 SRAM 对象。',3);
    return {address,size};
  }
  return {command,status,busy:()=>!!stream||sampling,rotate(next){
    if(state!=='halted'||stream||sampling)reject('BUSY','请先暂停并停止实时采集。');
    id=next;stopId=random();return stopId;
  },kill(){if(stream?.dispose)stream.dispose();else stream?.stop();live?.close();g.kill();}};
}

module.exports={controller,expression,features};
