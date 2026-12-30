'use strict';
// Consume the exact counters used by the editor. Some regions overlap by design.
const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const delta=(a,b)=>Number.isSafeInteger(a)&&Number.isSafeInteger(b)?b-a:null;
function analyze(platform,rows=[],layout={}){
  const regions=rows.map(row=>{
    const used=count(row.used),limit=count(row.limit);
    const estimate=row.key==='STACK';
    return {key:row.key,used,limit,free:estimate?null:delta(used,limit),
      percent:used===null||!limit||estimate?null:Math.round(10000*used/limit)/100,
      warning:!!row.warning||used!==null&&limit!==null&&used>limit,
      prefix:row.prefix||'',tip:row.tip};
  });
  const program=regions.find(r=>['ROM','Flash'].includes(r.key));
  const flash={capacity:count(layout.capacity??program?.limit),linkLimit:count(layout.linkLimit),
    pageBytes:count(layout.pageBytes),reservedPages:null};
  if(flash.linkLimit&&flash.pageBytes&&flash.capacity>=flash.linkLimit&&!(flash.linkLimit%flash.pageBytes))
    flash.reservedPages=(flash.capacity-flash.linkLimit)/flash.pageBytes;
  const stack={kind:'unknown',reserved:null,estimate:null,available:null,peak:null,source:null};
  if(platform==='stm32'){
    stack.reserved=count(layout.reserved);
    if(stack.reserved!==null){
      stack.kind='reservation';stack.source='ELF + _Min_Stack_Size';
    }
    stack.note=layout.issue||'预留已包含在 RAM 加载段中，不代表实际栈峰值。';
  }else{
    const row=regions.find(r=>r.key==='STACK');
    stack.available=row?.limit??null;
    if(row?.used!=null&&['≤','≥'].includes(row.prefix)){
      stack.estimate=row.used;stack.kind=row.prefix==='≤'?'upper-bound':'lower-bound';
    }
    stack.source='STC251-CLI';stack.note=row?.tip||'编译器没有提供栈深估算。';
  }
  return {unit:'B',regions,stack,flash};
}
function compare(a,b){
  const keys=new Set([...a.regions,...b.regions].map(r=>r.key));
  const regions=Array.from(keys,key=>{
    const x=a.regions.find(r=>r.key===key),y=b.regions.find(r=>r.key===key);
    const used=key==='STACK'&&a.stack.kind!==b.stack.kind?null:delta(x?.used,y?.used);
    return {key,before:x??null,after:y??null,delta:used,limitDelta:delta(x?.limit,y?.limit),freeDelta:delta(x?.free,y?.free)};
  });
  const stack={before:a.stack,after:b.stack,reservedDelta:delta(a.stack.reserved,b.stack.reserved),
    estimateDelta:a.stack.kind===b.stack.kind?delta(a.stack.estimate,b.stack.estimate):null};
  return {unit:'B',regions,stack,flash:{before:a.flash,after:b.flash}};
}
module.exports={analyze,compare,delta};
