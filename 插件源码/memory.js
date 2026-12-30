'use strict';
const {devices}=require('./project');
const count=n=>Number.isSafeInteger(n)&&n>=0;
const addr=n=>'0x'+n.toString(16).toUpperCase().padStart(2,'0');
const missing='本次未取得可核对的区域报告。请用 CLI 0.93 按 F7 重新编译。';
const blank=key=>({key,used:null,limit:null,tip:missing});
const detailKeys=['DATA','IDATA','STACK'];
function details(target,usage,r){
  const chip=devices[target],is51=!chip.edata;
  const data=blank('DATA'),idata=blank('IDATA'),stack=blank('STACK');
  const rows=[data,idata,stack];
  // Do not combine counters from different targets or compiler reports.
  if(!r||r.target!==(chip.compatible||target)||r.rom!==usage.rom||r.xdata!==usage.xdata||
     (!is51&&r.edata!==usage.edata))return rows;
  if(is51){
    // Use the allocator's effective sizes, including any bank and bit reservations.
    for(const [row,part,range] of [[data,r.low,'低 128 B（00H–7FH）'],[idata,r.high,'高 128 B（80H–FFH）']]){
      if(count(part?.used)&&count(part.capacity)&&part.capacity<=128){
        // CLI 0.93 counts the 16 B bit block in 'used' but already excludes
        // it from the 120 B pool's capacity. Count that reservation once.
        const reserved=row===data&&part.capacity===104&&part.used>=16?16:0;
        const bit=reserved?' 已扣除 20H–2FH 位寻址区 16 B。'+(r.bit?'已分配 '+r.bit+' 位。':''):'';
        Object.assign(row,{used:part.used-reserved,limit:part.capacity,
          tip:range+'。分母为本次编译可分配的字节数，已考虑保留区。'+bit+'栈与内部 RAM 共用空间。'});
      }
    }
  }else if(r.base===64&&r.limit===256&&count(r.end)&&r.end>=r.base&&r.end<=r.limit&&r.end-r.base===r.data){
    // The 251 backend reports one contiguous low-RAM allocation watermark.
    // Split it at 80H. The watermark includes reserved slots between objects.
    const separate=r.dedicated&&r.end>=128&&count(r.globalsEnd)&&r.globalsEnd>=r.base&&r.globalsEnd<=128;
    const end=separate?r.globalsEnd:Math.min(128,r.end);
    const tip='按 EDATA 低 256 B 内的分配水位拆分，含编译器临时槽。按地址归类，不按声明关键字计数。';
    Object.assign(data,{used:end-r.base,limit:128-r.base,tip:'40H–7FH，00H–3FH 在分配区外。'+
      (separate?'本次显式 DATA 区按全局分配水位计数，参数区从 80H 起算。':'')+tip});
    Object.assign(idata,{used:Math.max(0,r.end-128),limit:128,tip:'80H–FFH 间接寻址区。'+tip});
  }
  const s=r.stack;
  if(count(s?.available)&&count(s.sp)&&s.sp<(is51?256:chip.edata)&&s.available<=(is51?256:chip.edata)-s.sp-1){
    const proved=s.verdict==='proved'&&!s.uncertain&&!s.lower;
    const known=count(s.need)&&(proved||s.lower);
    const where=is51?'栈与 DATA、IDATA 共用内部 RAM。':'栈位于 EDATA，受编译可用范围限制。';
    Object.assign(stack,{limit:s.available,used:known?s.need:null,prefix:known?(proved?'≤':'≥'):'',
      warning:!proved,tip:where+' 初始 SP 为 '+addr(s.sp)+'。'+(known?
        (proved?'编译器静态估算的栈深上界。':'仅有栈深下界，实际需求可能更高。'):'编译器无法确定栈深。')+
        '分母是本次可用栈空间。未测量运行时峰值。'});
  }
  return rows;
}
function enrich(target,memory,resources){
  const rows=details(target,memory.usage,resources);
  memory.extra=rows;
  for(const r of rows)if(r.used!==null)memory.usage[r.key.toLowerCase()]=r.used;
  memory.text+='\n'+rows.map(r=>(r.key==='STACK'?'堆栈估算':r.key)+' '+
    (r.used===null?'—':(r.prefix||'')+r.used+' / '+r.limit+' B')).join('    ');
}
function metrics(target,memory){
  const chip=devices[target];
  const rows=['rom','edata','xdata'].filter(k=>chip[k]).map(k=>{
    const key=k.toUpperCase(),limit=chip.compatible?Math.min(chip[k],devices[chip.compatible][k]):chip[k];
    const tip=k==='rom'?'程序区容量。实际可烧写范围还受 EEPROM 和预留区影响。':
      k==='xdata'?(chip.edata?'扩展 RAM。普通变量可能分配在片内的其他区域。':
        '扩展 RAM。STC 0.93 优先将普通标量分配到 DATA、IDATA。数组和取址对象不会自动转入 XDATA，可显式声明 uint8_t xdata buf[64]。'):
      '从 0100H 起的 EDATA 静态分配，分母为编译范围。低 256 B 和栈也在 EDATA 内，不能把各项容量相加。'+
      (limit<chip.edata?'芯片有 '+chip.edata+' B，当前兼容编译限 '+limit+' B。':'');
    return {key,used:memory.usage[k],limit,tip,warning:memory.warnings.some(s=>s.startsWith(key+' '))};
  });
  return rows.concat(memory.extra||detailKeys.map(blank));
}
module.exports={enrich,metrics};
