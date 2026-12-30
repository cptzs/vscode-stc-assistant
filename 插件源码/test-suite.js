'use strict';
const {randomUUID,createHash}=require('node:crypto');
const dbg=require('./debug-workflow'),codec=require('./serial-codec');
const {fail}=require('./debug-inspect');
const limits=Object.freeze({format:'mcu/suite-1',maxCases:32,maxWaitMs:30000,maxSteps:64,maxReplyBytes:4095});
function check(ok,message){if(!ok)fail('SUITE',message);}
function object(v,keys){
  check(v&&typeof v==='object'&&!Array.isArray(v),'测试配置须为对象。');
  for(const k of Object.keys(v))check(keys.includes(k),'未知测试字段 '+k);
}
function range(v,max){return Number.isInteger(v)&&v>0&&v<=max;}
function title(s){check(typeof s==='string'&&s.trim()&&s.length<=80&&!/[\x00-\x1f]/.test(s),'需要 1～80 字符的用例名称。');return s;}
function serialCase(s){
  object(s,['send','encoding','replyEncoding','eol','timeoutMs','until','expect']);
  const {encoding='utf8',replyEncoding=encoding,eol='none',send,timeoutMs,until,expect}=s;
  check(range(timeoutMs,10000),'串口 timeoutMs 范围为 1～10000。');
  check(['utf8','gbk','hex'].includes(encoding)&&['utf8','gbk','hex'].includes(replyEncoding),'编码须为 utf8、gbk 或 hex。');
  if(send!==undefined){
    check(typeof send==='string'&&send.length<=2048&&typeof eol==='string','单次发送最多 2048 个字符。');
    codec.packet({encoding,input:send,eol});
  }else check(s.eol===undefined,'接收用例无需设置发送行尾。');
  codec.reader({encoding:replyEncoding,until,duration:timeoutMs,max:4096});
  object(expect,['equals','contains','prefix','suffix','bytes']);
  check(Object.keys(expect).length,'至少需要一个串口断言。');
  const tests=Object.entries(expect).map(([op,value])=>{
    if(op==='bytes')check(range(value,limits.maxReplyBytes),'字节数范围为 1～4095。');
    else{
      check(typeof value==='string'&&value.length&&value.length<=2048,'期望值应为非空文本或 HEX。');
      if(replyEncoding==='hex'){
        codec.packet({encoding:'hex',input:value});
        value=value.replace(/0x|[\s,]/gi,'').toUpperCase();
      }
    }
    return {op,value};
  });
  return {send,encoding,replyEncoding,eol,timeoutMs,until,tests};
}
function needsDebug(data){return Array.isArray(data?.cases)&&data.cases.some(c=>c?.runMs!==undefined||c?.steps!==undefined);}
function plan(data,ctx){
  object(data,['version','name','cases','serial','failFast']);
  const {version,name='固件测试',cases,serial,failFast=true}=data;
  check(version===1&&Array.isArray(cases)&&range(cases.length,limits.maxCases),'需要 version 1 和 1～32 个测试用例。');
  check(typeof failFast==='boolean','failFast 须为布尔值。');
  const debug=needsDebug(data),useSerial=cases.some(c=>c?.serial!==undefined);
  if(debug&&ctx?.platform==='stc'&&!ctx.part?.startsWith('STC32'))fail('UNSUPPORTED','此目标不支持运行控制。',3);
  if(debug&&!ctx?.part)fail('PROJECT','固件测试需要当前工程。',4);
  if(useSerial){
    object(serial,['port','baud','framing']);
    codec.frame(serial.framing);
    check(typeof serial.port==='string'&&/^(?:LOOP|COM[1-9]\d{0,3})$/.test(serial.port)&&require('./baud-rates').rates.includes(serial.baud),'请核对 serial.port 和 serial.baud。');
  }else check(serial===undefined,'未使用串口，无需串口配置。');
  let waitMs=0,transmissions=0,steps=0;
  const batch=[];
  for(const item of cases){
    object(item,['name','repeat','steps','runMs','capture','assert','changed','serial']);
    const {name,repeat=1,runMs,changed=[],capture=[],assert=[]}=item;
    title(name);
    check(range(repeat,limits.maxCases)&&repeat+batch.length<=limits.maxCases,'重复展开后最多 32 个用例。');
    const port=item.serial!==undefined?serialCase(item.serial):undefined;
    let workflow,kind,budget;
    if(item.steps!==undefined){
      check(!port&&runMs===undefined&&item.capture===undefined&&item.assert===undefined&&item.changed===undefined,'断点用例只允许 steps、name 和 repeat。');
      workflow=dbg.plan({version:1,steps:item.steps},ctx);
      kind='debug';budget=workflow.waitMs;
    }else if(runMs!==undefined){
      check(range(runMs,10000)&&runMs>=20,'runMs 范围为 20～10000。');
      check(!port||port.timeoutMs<runMs,'串口等待须短于固件运行窗口。');
      check(Array.isArray(changed)&&Array.isArray(capture)&&Array.isArray(assert),'采集和断言应为数组。');
      check(changed.length<=16&&capture.length<=16&&new Set(changed).size===changed.length,'变化变量不得重复，变化和采集列表各限制 16 项。');
      check(changed.length||assert.length||port,'固件测试需断言变量变化、目标值或串口响应。');
      if(changed.length||capture.length||assert.length)
        workflow=dbg.plan({version:1,steps:[{name,capture:[...new Set([...capture,...changed])],assert}]},ctx);

      kind='firmware';budget=runMs;
    }else{
      check(port&&!debug&&item.changed===undefined&&item.capture===undefined&&item.assert===undefined,
        '纯串口用例需提供 serial，调试套件中的串口用例还需 runMs。');
      kind='serial';budget=port.timeoutMs;
    }
    for(let iteration=1;iteration<=repeat;iteration++){
      waitMs+=budget;
      if(port?.send!==undefined)transmissions++;
      steps+=workflow?.steps.length||1;
      batch.push({name,iteration,kind,runMs,changed,serial:port,steps:workflow?.steps});
    }
  }
  check(waitMs<=limits.maxWaitMs&&steps<=limits.maxSteps,'累计运行与等待上限 30000 ms，最多 64 个检查点。');
  const target=debug?ctx.part:undefined;
  const approval=debug?(transmissions?'RUN_TX':'RUN'):(transmissions?'TX':'READ');
  const planId=createHash('sha256').update(JSON.stringify([debug?ctx.dir.toLowerCase():null,target,data])).digest('hex');
  return {name:title(name),planId,approval,serial,target,failFast,cases:batch,waitMs,transmissions};
}
function create(spec,artifact,stopId){
  return {format:limits.format,name:spec.name,planId:spec.planId,job:randomUUID(),started:new Date().toISOString(),
    state:'running',part:spec.target,artifact,serial:spec.serial,stopId,targetState:spec.target?'halted':'external',
    cases:spec.cases.map(({name,kind,iteration})=>({name,kind,iteration,state:'skipped'})),
    totals:{total:spec.cases.length,passed:0,failed:0,skipped:spec.cases.length}};
}
function serialResult(plan,rx){
  const raw=Buffer.from(rx.base64,'base64'),hex=plan.replyEncoding==='hex';
  const data=hex?raw.toString('hex').toUpperCase():new TextDecoder(plan.replyEncoding,{fatal:true,ignoreBOM:true}).decode(raw);
  const assertions=plan.tests.map(({op,value})=>{
    const input=hex?raw:data,expected=hex&&op!=='bytes'?Buffer.from(value,'hex'):value;
    const passed=op==='bytes'?raw.length===value:op==='equals'?data===value:
      op==='contains'?input.includes(expected):op==='prefix'?data.startsWith(value):data.endsWith(value);
    return {op,value,passed};
  });
  return {data,bytes:raw.length,sentBytes:rx.sentBytes||0,encoding:plan.replyEncoding,reason:rx.reason,dropped:rx.dropped,assertions};
}
async function transfer(plan,row,serial,signal){
  const rx=await serial(plan,signal);
  try{row.serial=serialResult(plan,rx);}
  catch{
    row.serial={data:Buffer.from(rx.base64,'base64').toString('hex').toUpperCase(),encoding:'hex',bytes:rx.bytes,
      reason:rx.reason,sentBytes:rx.sentBytes||0,dropped:rx.dropped};
    fail('ENCODING','接收数据无法按指定编码解码，已记录原始 HEX。',8);
  }
  if(rx.dropped||rx.reason==='limit'||row.serial.bytes>limits.maxReplyBytes)fail('INCOMPLETE','串口数据已丢失或超过接收上限。',8);
  if(plan.until!==undefined&&!rx.matched)fail('TIMEOUT','未收到指定结束标记。',9);
  if(row.serial.assertions.some(a=>!a.passed))fail('ASSERTION','串口响应不符合预期。',11);
}
function guard(signal){if(signal.aborted)fail('CANCELLED','已请求停止测试。',9);}
async function firmware(item,row,io,signal,report){
  const prior=report.stopId,before=new Map();
  for(const expr of item.changed){
    guard(signal);
    const r=await io.evaluate(expr,prior);
    if(r.stopId!==prior||dbg.scalar(r.value)===undefined)fail('VALUE','变化检测需要同一次暂停的整数。',8);
    before.set(expr,r.value);
  }
  guard(signal);
  const cancel=new AbortController(),token=AbortSignal.any([cancel.signal,signal]);
  let pending,serialError,stopped,start,expired;
  report.targetState='unknown';delete report.stopId;
  try{
    const running=await io.resume(prior);
    if(running.targetState!=='running'){
      if(running.targetState==='halted')stopped=running;
      fail('UNEXPECTED_STOP','固件未进入运行状态。',11);
    }
    report.targetState='running';start=performance.now();
    guard(signal);
    if(item.serial)pending=transfer(item.serial,row,io.serial,token).catch(e=>{serialError=e;});
    for(;;){
      guard(signal);
      if(serialError&&serialError.code!=='ASSERTION')throw serialError;
      const ms=Math.ceil(item.runMs-(performance.now()-start));
      if(ms<=0)break;
      try{stopped=await io.wait(Math.min(ms,100));}
      catch(e){if(e.code==='TIMEOUT')continue;throw e;}
      fail('UNEXPECTED_STOP','固件在运行窗口内提前暂停。',11);
    }
  }finally{
    expired=pending&&!row.serial&&!serialError;
    cancel.abort();
    try{
      stopped??=await io.pause();
      if(stopped.targetState!=='halted'||!stopped.stopId||stopped.stopId===prior)fail('STATE','无法确认新的暂停现场。',8);
      report.stopId=stopped.stopId;report.targetState='halted';
      row.reason=stopped.reason;
      if(start)row.observedMs=Math.round(performance.now()-start);
    }catch(e){report.targetState='unknown';throw e;}
    finally{await pending;}
  }
  guard(signal);
  if(stopped.pointId||['breakpoint-hit','watchpoint-trigger','halted'].includes(stopped.reason)||stopped.signal&&!['SIGINT','SIGTRAP'].includes(stopped.signal))
    fail('UNEXPECTED_STOP','暂停时检测到断点或非预期信号。',11);
  if(expired)fail('TIMEOUT','固件运行窗口结束，串口请求尚未完成。',9);
  if(serialError)throw serialError;
  for(const [expr,previous] of before){
    const r=await io.evaluate(expr,report.stopId),v=dbg.scalar(r.value);
    if(r.stopId!==report.stopId||v===undefined)fail('VALUE','变量变化采集失败。',8);
    (row.changes??=[]).push({expr,previous,actual:r.value,passed:dbg.scalar(previous)!==v});
  }
  return stopped;
}
async function execute(spec,initial,io,signal,report){
  const start=performance.now();
  let current=initial;
  for(const [index,item] of spec.cases.entries()){
    const row=report.cases[index],t=performance.now();
    report.totals.skipped--;row.state='running';
    try{
      guard(signal);
      if(t-start>60000)fail('TIMEOUT','套件执行超时。',9);
      if(item.kind==='serial')await transfer(item.serial,row,io.serial,signal);
      if(item.kind==='firmware'){
        row.runMs=item.runMs;
        current=await firmware(item,row,io,signal,report);
      }
      if(item.steps){
        const stepReport=dbg.createReport(item,report.artifact,current.stopId);
        row.steps=stepReport.steps;
        // Reuse the value captured at this halt for both change and value assertions.
        const values=new Map(row.changes?.map(r=>[r.expr,r.actual]));
        const device=values.size?{...io,evaluate:(expr,stopId)=>values.has(expr)&&stopId===current.stopId?
          {stopId,value:values.get(expr)}:io.evaluate(expr,stopId)}:io;
        await dbg.execute(item,current,device,signal,stepReport);
        report.stopId=stepReport.stopId;report.targetState=stepReport.targetState;
        current={targetState:report.targetState,stopId:report.stopId};
        row.cleanup=stepReport.cleanup;
        if(stepReport.failure)throw Object.assign(Error(stepReport.failure.message),stepReport.failure);
      }
      guard(signal);
      if(row.changes?.some(v=>!v.passed))fail('ASSERTION','运行前后的变量值相同。',11);
      row.state='passed';report.totals.passed++;
    }catch(e){
      const issue=signal.aborted?{exit:9,code:'CANCELLED',message:'已请求取消。'}:dbg.problem(e);
      row.state='failed';report.totals.failed++;row.failure=issue;
      report.failure=issue;
      current={targetState:report.targetState,stopId:report.stopId};
      if(spec.failFast||issue.code!=='ASSERTION'||row.cleanup?.length||report.targetState==='unknown')break;
    }finally{row.elapsedMs=Math.round(performance.now()-t);}
  }
  report.passed=!report.failure;
  report.state=report.passed?'passed':report.failure.code==='CANCELLED'?'cancelled':'failed';
  report.elapsedMs=Math.round(performance.now()-start);
  return report;
}
module.exports={limits,plan,create,execute,needsDebug,serialResult};
