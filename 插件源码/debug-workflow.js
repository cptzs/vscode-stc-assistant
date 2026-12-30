'use strict';
// Bounded, declarative debug checkpoints. Never interpret command lines or execute user code.
const {createHash,randomUUID}=require('node:crypto');
const {breakpointOptions,fail}=require('./debug-inspect');
const commands={location:'break add',function:'call add',handler:'irq add',watch:'watch add'};
const compare={'==':(a,b)=>a===b,'!=':(a,b)=>a!==b,'<':(a,b)=>a<b,'<=':(a,b)=>a<=b,'>':(a,b)=>a>b,'>=':(a,b)=>a>=b};
function limits(platform){
  return {version:1,steps:16,points:platform==='stm32'?4:1,expressions:16,waitMs:30000,
    operators:Object.keys(compare),example:{version:1,steps:[{points:[{id:'check',location:'main.c:12'}],timeoutMs:3000,
      assert:[{expr:'ticks',op:'>=',value:1}]}]},
    types:platform==='stm32'?Object.keys(commands):['location']};
}
function check(ok,message){if(!ok)fail('WORKFLOW',message);}
function object(v,fields){
  check(v&&typeof v==='object'&&!Array.isArray(v),'步骤、断点和断言必须是对象。');
  for(const k of Object.keys(v))check(fields.includes(k),'未知任务字段 '+k);
}
function expr(v,platform){
  const simple=/^[a-z_]\w*$/i;
  const pattern=platform==='stm32'?/^[a-z_]\w*(?:\.[a-z_]\w*|\[\d{1,6}\])*$/i:
    platform==='stc'?/^[a-z_]\w*(?:\[\d{1,6}\])*$/i:simple;
  check(typeof v==='string'&&v.length<=160&&pattern.test(v),'只允许当前平台支持的变量表达式。');
  return v;
}
function integer(v){
  if(typeof v==='number'&&Number.isSafeInteger(v))return BigInt(v);
  if(typeof v==='string'&&/^(?:-?\d{1,20}|0x[0-9a-f]{1,16})$/i.test(v))return BigInt(v);
}
function scalar(v){
  if(typeof v!=='string')return integer(v);
  // STC adds a hexadecimal rendering. GDB can append the character for an 8-bit scalar.
  const m=/^(-?\d{1,20}|0x[\da-f]{1,16})(?: \(0x[\da-f]+\)| '(?:[^'\\]|\\.)*')?$/i.exec(v.trim());
  return m?integer(m[1]):undefined;
}
function point(p,platform){
  object(p,['id',...Object.keys(commands),'condition','hits','access']);
  check(typeof p.id==='string'&&/^[a-z_][\w-]{0,39}$/i.test(p.id),'断点 id 应为简短英文标识。');
  const keys=Object.keys(commands).filter(k=>Object.hasOwn(p,k));
  check(keys.length===1,'每个断点须指定且仅指定一种入口。');
  const key=keys[0],value=p[key];
  if(!limits(platform).types.includes(key))fail('UNSUPPORTED','此目标不支持 '+key+' 断点。',3);
  check(typeof value==='string'&&value.length<=200,'无效的断点位置。');
  if(key==='location'){
    check(/^[\w][-\w./ ]*\.[ch]:[1-9]\d{0,7}$/i.test(value)&&!value.split('/').includes('..'),'断点位置须为工程相对路径和行号。');
  }else if(key==='watch'){
    expr(value,platform);
    check(['change','read','access'].includes(p.access),'观察点需指定 change、read 或 access。');
  }else check(/^[a-z_]\w*$/i.test(value),'需要 C 函数名。');
  if(key!=='watch')check(p.access===undefined,'仅观察点允许 access。');
  if(platform!=='stm32'&&(p.condition!==undefined||p.hits!==undefined))fail('UNSUPPORTED','此平台不支持断点条件和计数。',3);
  if(p.hits!==undefined)check(key!=='watch'&&Number.isInteger(p.hits)&&p.hits>=1&&p.hits<=1000000,'无效的断点命中次数。');
  if(p.condition!==undefined)breakpointOptions(p);
  return {id:p.id,type:key,value,condition:p.condition,hits:p.hits,access:p.access};
}
function plan(input,{dir,part,platform}){
  if(!['stm32','stc'].includes(platform)||platform==='stc'&&!part.startsWith('STC32'))fail('UNSUPPORTED','当前平台无受支持的调试会话。',3);
  const bounds=limits(platform);
  object(input,['version','steps']);
  check(input.version===1&&Array.isArray(input.steps)&&input.steps.length>=1&&input.steps.length<=bounds.steps,'需要 version 1 和 1～16 个步骤。');
  let waitMs=0,resumes=0;
  const steps=input.steps.map((s,index)=>{
    object(s,['name','points','expect','timeoutMs','capture','assert']);
    const {name='步骤 '+(index+1),points=[],capture=[],assert=[]}=s;
    check(typeof name==='string'&&name.trim()&&name.length<=80&&!/[\x00-\x1f]/.test(name),'无效的步骤名。');
    check(Array.isArray(points)&&points.length<=bounds.points,'每步最多 '+bounds.points+' 个断点。');
    const list=points.map(p=>point(p,platform));
    const labels=new Set(list.map(p=>p.id));
    check(list.length===labels.size,'同一步内的断点 id 不可重复。');
    const expect=s.expect===undefined&&list.length===1?list[0].id:s.expect;
    if(list.length){
      check(labels.has(expect),'多断点步骤须用 expect 指定预期命中的 id。');
      check(Number.isInteger(s.timeoutMs)&&s.timeoutMs>0&&s.timeoutMs<=bounds.waitMs,'运行步骤必须提供 timeoutMs，范围 1～30000。');
      waitMs+=s.timeoutMs;resumes++;
    }else check(expect===undefined&&s.timeoutMs===undefined,'原地采集不能设置命中目标或超时。');
    check(Array.isArray(capture)&&Array.isArray(assert)&&capture.length<=16&&assert.length<=16,'每步最多 16 个变量和 16 条断言。');
    const names=new Set(capture.map(v=>expr(v,platform)));
    for(const a of assert){
      object(a,['expr','op','value']);
      names.add(expr(a.expr,platform));
      check(typeof a.op==='string'&&Object.hasOwn(compare,a.op)&&integer(a.value)!==undefined,'断言须使用整数和 == != < <= > >= 之一。');
    }
    check(names.size<=bounds.expressions&&(list.length||names.size),'空步骤或采集表达式超过上限。');
    return {name,points:list,expect,timeoutMs:s.timeoutMs,capture:[...names],assert};
  });
  check(waitMs<=bounds.waitMs,'累计等待时间不能超过 30000 ms。');
  const planId=createHash('sha256').update(JSON.stringify([dir.toLowerCase(),part,platform,input])).digest('hex');
  return {planId,part,platform,limits:bounds,steps,waitMs,resumes};
}
function problem(e){return {code:e.exit?e.code:'DEBUG',message:e.message,exit:e.exit||8};}
async function execute(spec,initial,device,signal,report){
  let current=initial;
  const start=performance.now();
  function guard(){
    if(signal.aborted)fail('CANCELLED','任务已取消。',9);
    if(performance.now()-start>60000)fail('TIMEOUT','调试任务执行超时。',9);
  }
  async function wait(ms){
    const end=performance.now()+ms;
    for(;;){
      guard();
      const left=Math.ceil(end-performance.now());
      if(left<=0)fail('TIMEOUT','未在指定时间内命中断点。',9);
      try{return await device.wait(Math.min(left,200));}
      catch(e){if(e.code!=='TIMEOUT')throw e;}
    }
  }
  for(const [index,s] of spec.steps.entries()){
    const row={index,name:s.name,state:'running',points:[],values:[],assertions:[]};
    report.steps.push(row);
    let resumed=false;
    try{
      guard();
      for(const p of s.points){
        guard();
        const created=await device.add(p,current.stopId);
        row.points.push({id:p.id,pointId:created.pointId,removed:false});
      }
      if(row.points.length){
        guard();resumed=true;
        const previous=current.stopId;
        report.targetState='unknown';delete report.stopId;
        const reply=await device.resume(previous);
        report.targetState=reply.targetState;
        current=reply.targetState==='halted'&&reply.stopId!==previous?reply:await wait(s.timeoutMs);
        if(!current.stopId||current.stopId===previous)fail('STALE_STOP','没有获得新的暂停现场。',6);
        resumed=false;
      }
      report.targetState='halted';report.stopId=current.stopId;
      guard();
      row.stopId=current.stopId;row.reason=current.reason;
      const f=current.frame;
      if(f)row.frame={addr:f.addr,file:f.file,line:f.line,func:f.func};
      if(row.points.length){
        row.expected=s.expect;row.actualPoint=current.pointId;
        row.hit=row.points.find(p=>p.pointId===String(current.pointId).split('.')[0])?.id;
        if(row.hit!==row.expected||!['breakpoint-hit','watchpoint-trigger','read-watchpoint-trigger','access-watchpoint-trigger'].includes(current.reason))fail('UNEXPECTED_STOP','目标未停在预期断点。',11);
      }
      for(const name of s.capture){
        guard();
        const v=await device.evaluate(name,current.stopId);
        if(v.stopId!==current.stopId)fail('STALE_STOP','采集时暂停现场改变。',6);
        if(typeof v.value!=='string'||v.value.length>512)fail('VALUE','请采集单个可读的标量。',8);
        row.values.push({expr:name,value:v.value});
      }
      for(const a of s.assert){
        const actual=row.values.find(v=>v.expr===a.expr).value,n=scalar(actual);
        row.assertions.push({...a,actual,passed:n!==undefined&&compare[a.op](n,integer(a.value))});
      }
      if(row.assertions.some(a=>!a.passed))fail('ASSERTION','变量值不符合预期或无法解析为整数。',11);
      guard();
    }catch(e){report.failure=problem(e);}
    finally{
      if(resumed){
        report.targetState='unknown';delete report.stopId;
        try{
          current=await device.pause();
          if(current.targetState!=='halted'||!current.stopId)fail('STATE','无法确认暂停。',8);
          report.targetState='halted';report.stopId=current.stopId;
        }catch(e){report.cleanup.push(problem(e));}
      }
      if(report.targetState==='halted')for(const p of row.points.slice().reverse()){
        try{await device.remove(p.pointId,current.stopId);p.removed=true;}
        catch(e){report.cleanup.push({...problem(e),pointId:p.pointId});}
      }
    }
    if(report.cleanup.length)report.failure??={code:'CLEANUP',exit:8,message:'未能完成断点清理。'};
    row.state=report.failure?'failed':'passed';
    if(report.failure)break;
  }
  if(signal.aborted&&!report.failure)report.failure={code:'CANCELLED',exit:9,message:'任务已取消。'};
  report.elapsedMs=Math.round(performance.now()-start);
  report.passed=!report.failure;
  report.state=report.passed?'passed':report.failure.code==='CANCELLED'?'cancelled':'failed';
  return report;
}
function createReport(spec,artifact,stopId){
  return {format:'mcu/debug-test-1',job:randomUUID(),part:spec.part,artifact,planId:spec.planId,
    started:new Date().toISOString(),state:'running',total:spec.steps.length,steps:[],cleanup:[],targetState:'halted',stopId};
}
module.exports={scalar,problem,plan,limits,execute,createReport};
