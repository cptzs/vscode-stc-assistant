'use strict';
// Self-contained static report. Treat device data, paths and imported JSON as untrusted text.
function text(v){
  if(!['string','number','boolean'].includes(typeof v))return '—';
  return String(v).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
const labels={passed:'通过',failed:'失败',skipped:'跳过',cancelled:'已取消',running:'运行中'};
const kinds={serial:'串口',debug:'断点',firmware:'固件'};
function invalid(){throw Object.assign(Error('需要完整的 mcu/pipeline-1、mcu/suite-1 或 mcu/debug-test-1 JSON 报告。'),{exit:4,code:'REPORT'});}
function rows(list,limit=64){
  if(list===undefined)return [];
  if(!Array.isArray(list)||list.length>limit||list.some(x=>!x||typeof x!=='object'))invalid();
  return list;
}
const chip=(state)=>'<span class="chip '+state+'">'+labels[state]+'</span>';
function table(items){
  if(!items.length)return '';
  return '<div class="scroll"><table><thead><tr><th>检查项</th><th>预期</th><th>实际</th><th>结果</th></tr></thead><tbody>'+
    items.map(([label,want,actual,ok])=>'<tr><td>'+text(label)+'</td><td>'+text(want)+'</td><td>'+text(actual)+'</td><td>'+
      (ok===undefined?'记录':chip(ok===true?'passed':'failed'))+'</td></tr>').join('')+'</tbody></table></div>';
}
function visible(value){
  return typeof value==='string'?value.replaceAll('\\','\\\\').replaceAll('\r','\\r').replaceAll('\n','\\n').replaceAll('\t','\\t'):value;
}
const operators=new Map([['equals','完全相同'],['prefix','开头'],['suffix','结尾'],['contains','包含'],['bytes','字节数']]);
function point(step){
  const checks=[];
  if(step.expected)checks.push(['命中断点',step.expected,step.hit,step.hit===step.expected]);
  for(const r of rows(step.assertions))checks.push([r.expr,typeof r.op==='string'&&['string','number'].includes(typeof r.value)?r.op+' '+r.value:null,r.actual,r.passed]);
  for(const r of rows(step.values))if(!checks.some(a=>a[0]===r.expr))checks.push([r.expr,null,r.value]);
  return '<h3>'+text(step.name)+'</h3>'+(step.frame?'<p>'+[step.frame.func,typeof step.frame.file==='string'?step.frame.file.split(/[\\/]/).pop():undefined,step.frame.line,step.frame.addr].filter(v=>v!==undefined).map(text).join(' · ')+'</p>':'')+
    table(checks)+rows(step.points).filter(p=>!p.removed).map(p=>'<p class="error">未确认移除断点 '+text(p.id)+'</p>').join('');
}
function details(c,index){
  if(!['passed','failed','skipped'].includes(c.state)||!Object.hasOwn(kinds,c.kind))invalid();
  let body='';
  if(c.failure)body+='<p class="error">'+text(c.failure.code)+' · '+text(c.failure.message)+'</p>';
  if(c.runMs)body+='<p>运行窗口 '+text(c.runMs)+' ms · 观察到暂停 '+text(c.observedMs)+' ms</p>';
  if(c.serial){
    const s=c.serial;
    body+='<h3>串口响应</h3><p>发送 '+text(s.sentBytes)+' B　接收 '+text(s.bytes)+' B　'+text(s.encoding)+' · '+text(s.reason)+'</p>'+
      '<pre>'+text(visible(s.data))+'</pre>'+table(rows(s.assertions).map(a=>[operators.get(a.op)||a.op,visible(a.value),a.op==='bytes'?s.bytes:
        typeof s.data==='string'&&s.data.length<=100?visible(s.data):'见上方响应',a.passed]));
  }
  body+=table(rows(c.changes).map(v=>[v.expr,'变化前 '+textValue(v.previous),v.actual,v.passed]));
  body+=rows(c.steps).map(point).join('');
  if(c.cleanup?.length)body+='<p class="error">请核实目标暂停状态和断点清理结果。</p>';
  return '<details class="'+c.state+'"'+(c.state==='failed'||index===0&&c.state==='passed'?' open':'')+'><summary><span class="num">'+
    String(index+1).padStart(2,'0')+'</span><strong>'+text(c.name)+(c.iteration>1?' · 第 '+text(c.iteration)+' 次':'')+
    '</strong><small>'+kinds[c.kind]+'</small><span class="time">'+(c.elapsedMs===undefined?'—':text(c.elapsedMs)+' ms')+
    '</span>'+chip(c.state)+'</summary><section>'+(body||'<p>本用例未执行。</p>')+'</section></details>';
}
const textValue=v=>typeof v==='string'?v:'—';
function head(title){
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<title>'+title+' · MCU Assistant</title><style>'+css+'</style></head><body><main>';
}
function pipeline(data){
  const steps=rows(data.stages);
  if(!steps.length||!['passed','failed','cancelled'].includes(data.state)||data.passed!==(data.state==='passed')||
     steps.some(s=>!['passed','failed'].includes(s.state)||data.passed&&s.state!=='passed'))invalid();
  const title=text(data.name),summary=data.summary||{};
  const stats=[[steps.length,'已执行阶段'],[summary.bytes,'固件字节'],[data.suite?.totals?.passed,'通过用例'],[data.suite?.totals?.failed,'失败用例']];
  const memory=rows(data.memory).map(r=>[r.key,r.limit===null?null:r.limit,r.used,r.warning?false:undefined]);
  const issues=rows(data.diagnostics,100).map(d=>'<p>'+text(typeof d.file==='string'?d.file.split(/[\\/]/).pop():null)+' · '+text(d.line)+'　'+text(d.message)+'</p>').join('');
  let nested='';
  if(data.suite){
    if(data.suite.format!=='mcu/suite-1'||data.passed&&!data.suite.passed)invalid();
    const cases=rows(data.suite.cases,32);
    if(!cases.length)invalid();
    nested='<h2>测试用例</h2>'+cases.map(details).join('');
  }
  return head(title)+'<header><b>MCU ASSISTANT　 /　 工程回归报告</b><time>'+text(data.started)+'</time></header>'+
    '<div class="hero"><h1>'+title+'</h1>'+chip(data.state)+'</div>'+
    '<p>'+text(data.part)+'　·　'+text(data.elapsedMs)+' ms　·　'+(data.targetState==='external'?'未接管调试目标':'目标状态 '+text(data.targetState))+'</p>'+
    '<div class="cards">'+stats.map(([v,k])=>'<div><small>'+k+'</small><b>'+text(v)+'</b></div>').join('')+'</div>'+
    [data.failure,...rows(data.cleanup)].filter(Boolean).map(e=>'<p class="error">'+text(e.code)+' · '+text(e.message)+'</p>').join('')+
    '<h2>执行阶段</h2>'+steps.map((r,i)=>'<article><span class="num">'+(i+1)+'</span><strong>'+text(r.name)+'</strong><span class="time">'+text(r.elapsedMs)+' ms</span>'+chip(r.state)+'</article>').join('')+
    (memory.length?'<h2>存储占用 · B</h2><section>'+table(memory).replace('预期','容量').replace('实际','使用量')+'</section>':'')+
    (issues?'<h2>编译诊断</h2><section>'+issues+'</section>':'')+nested+
    '<footer><p>构建产物　'+text(data.artifactId)+'</p><p>写入校验　'+(summary.verified===true?'读回一致':summary.verified===null?'未独立读回':'—')+
    '　恢复　'+text(summary.restore)+'</p></footer></main></body></html>';
}
function render(data){
  if(data?.format==='mcu/pipeline-1')return pipeline(data);
  const legacy=data?.format==='mcu/debug-test-1';
  if(!legacy&&data?.format!=='mcu/suite-1'||!['passed','failed','cancelled'].includes(data.state))invalid();
  const cases=legacy?[{kind:'debug',state:data.passed?'passed':'failed',name:'调试检查点',steps:data.steps,elapsedMs:data.elapsedMs,failure:data.failure,cleanup:data.cleanup}]:rows(data.cases,32);
  if(!cases.length||legacy&&(!Array.isArray(data.steps)||data.passed&&!data.steps.length)||typeof data.passed!=='boolean')invalid();
  const n=s=>cases.filter(c=>c.state===s).length;
  const passed=n('passed'),failed=n('failed'),skipped=n('skipped'),total=cases.length;
  if(data.passed!==(data.state==='passed')||data.passed&&passed!==total)invalid();
  const endpoint=data.serial?text(data.serial.port)+' · '+text(data.serial.baud)+' bps · '+text(data.serial.framing||'8N1'):'';
  const stats=[[total,'用例总数',''],[passed,'通过','passed'],[failed,'失败','failed'],[skipped,'跳过','skipped']];
  const title=text(data.name||'调试任务报告');
  return head(title)+
    '<header><b>MCU ASSISTANT　 /　 测试报告</b><time>'+text(data.started)+'</time></header>'+
    '<div class="hero"><h1>'+title+'</h1>'+chip(data.state)+'</div>'+
    '<p>'+[data.part&&text(data.part),endpoint,'耗时 '+text(data.elapsedMs)+' ms',data.targetState==='external'?'仅串口':data.targetState==='halted'?'目标已暂停':'目标状态待核实'].filter(Boolean).join('　·　')+'</p>'+
    '<div class="cards">'+stats.map(([v,k,c])=>'<div class="'+c+'"><small>'+k+'</small><b>'+v+'</b></div>').join('')+'</div>'+
    '<div class="bar">'+['passed','failed','skipped'].map(s=>'<i class="'+s+'" style="width:'+100*n(s)/total+'%"></i>').join('')+'</div>'+
    (data.failure?'<p class="error">'+text(data.failure.code)+' · '+text(data.failure.message)+'</p>':'')+
    '<h2>用例详情</h2>'+cases.map(details).join('')+'<footer><p>任务编号　'+text(data.job)+'</p><p>计划标识　'+text(data.planId)+'</p>'+
    (data.artifact?'<p>构建产物　'+text(data.artifact)+'</p>':'')+'</footer></main></body></html>';
}
const css=`*{box-sizing:border-box}body{margin:0;background:#f4f6fa;color:#192b41;font:15px/1.6 "Segoe UI","Microsoft YaHei",sans-serif}
main{max-width:1000px;margin:auto;padding:38px 32px}header,.hero,summary{display:flex;align-items:center;gap:14px}header,.hero{justify-content:space-between}
header{font-size:12px;letter-spacing:1px;color:#46627c;border-bottom:1px solid #d8e1eb;padding-bottom:16px}time,.time,.num,footer,td{font-family:Consolas,monospace}
.hero{margin:24px 0 4px}h1{font-size:30px;margin:0}h2{font-size:19px;margin:30px 0 14px}h3{font-size:14px;margin:12px 0 6px}
p{margin:5px 0;color:#506580}p,pre,td,strong,h1,h3{overflow-wrap:anywhere}.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:24px 0 14px}
.cards>div,details{border:1px solid #dce4ee;background:white;border-radius:12px}.cards>div{padding:14px 20px}.cards b{display:block;font-size:30px;color:var(--ink)}
.passed{--ink:#087557;--wash:#e1f7ee}.failed,.cancelled{--ink:#bb353d;--wash:#fff0ed}.skipped{--ink:#62738a;--wash:#edf1f6}
.bar{display:flex;height:6px;border-radius:4px;overflow:hidden}.bar i{background:var(--ink)}.chip{background:var(--wash);color:var(--ink);border-radius:8px;font-weight:600;padding:3px 12px;font-size:13px;white-space:nowrap}
article{display:flex;gap:12px;align-items:center;background:white;padding:12px 16px;border-bottom:1px solid #edf1f6}article strong{flex:1}details{margin:10px 0;overflow:hidden}summary{cursor:pointer;padding:16px 20px}summary:before{content:'▸';color:#607894}details[open] summary:before{content:'▾'}
summary strong{flex:1}small,.time,.num{color:#59708a;font-size:13px}.time{min-width:72px;text-align:right}
section{border-top:1px solid #edf1f6;padding:6px 20px 18px}.scroll{overflow:auto}table{width:100%;text-align:left;border-collapse:collapse;font-size:14px}
td,th{padding:9px;border-bottom:1px solid #edf1f6}th{color:#59708a;font-weight:500}td:last-child,th:last-child{text-align:right;width:90px}td,pre{white-space:pre-wrap}
pre{background:#192b41;color:#f1f7ff;padding:14px;border-radius:8px}.error{color:#a33036;background:#fff0ed;padding:10px 14px;border-radius:8px;margin:12px 0}
footer{margin:32px 0;font-size:12px}@media(max-width:620px){main{padding:16px}.cards{grid-template-columns:1fr 1fr;gap:8px}header{flex-wrap:wrap}
h1{font-size:22px}summary{gap:7px;padding:12px}summary small,.num{display:none}section{padding:4px 10px 14px}.chip{padding:3px 7px}}
@media print{body{background:white}main{padding:0}details{break-inside:avoid}details::details-content{display:block;content-visibility:visible}section{display:block}}`;
module.exports={render};
