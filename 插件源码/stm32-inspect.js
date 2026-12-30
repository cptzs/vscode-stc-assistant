'use strict';
// Cortex-M3, PM0056 sections 2.4, 2.5 and 4.4. No arbitrary System Control Space reads.
const {fail,hex,address,count,memory,registers}=require('./debug-inspect');
const core=[...Array.from({length:13},(_,i)=>'r'+i),'sp','lr','pc','xpsr','msp','psp','primask','basepri','faultmask','control'];
const faults={
  hfsr:{1:['VECTTBL','读取异常向量失败'],30:['FORCED','可配置故障升级为 HardFault'],31:['DEBUGEVT','调试事件']},
  cfsr:{0:['IACCVIOL','指令访问违规'],1:['DACCVIOL','数据访问违规'],3:['MUNSTKERR','异常返回时访问栈违规'],
    4:['MSTKERR','异常进入时访问栈违规'],8:['IBUSERR','取指总线错误'],9:['PRECISERR','精确数据总线错误'],
    10:['IMPRECISERR','非精确数据总线错误，堆栈 PC 可能与出错指令无关'],11:['UNSTKERR','出栈总线错误'],
    12:['STKERR','入栈总线错误'],16:['UNDEFINSTR','未定义指令'],17:['INVSTATE','执行状态无效'],
    18:['INVPC','异常返回值无效'],19:['NOCP','协处理器不可用'],24:['UNALIGNED','未对齐访问'],25:['DIVBYZERO','除零陷阱']}
};
async function fault(read,regs,d,frame){
  const icsr=(await read(0xe000ed04,4)).readUInt32LE(),active=icsr&511;
  const scb=await read(0xe000ed24,28);
  const [shcsr,cfsr,hfsr,dfsr,mmfar,bfar,afsr]=Array.from({length:7},(_,i)=>scb.readUInt32LE(4*i));
  const status={icsr,shcsr,cfsr,hfsr,dfsr,afsr};
  if(cfsr&128)status.mmfar=mmfar;
  if(cfsr&32768)status.bfar=bfar;
  const causes=[],notes=[];
  for(const [reg,bits] of Object.entries(faults))for(const [bit,[code,description]] of Object.entries(bits)){
    if(status[reg]&(1<<bit))causes.push({reg,bit:+bit,code,description});
  }
  const exception=({3:'HardFault',4:'MemManage',5:'BusFault',6:'UsageFault'})[active];
  const result={active,exception:exception||null,hardFault:active===3,causes,notes,frame:null,
    status:Object.fromEntries(Object.entries(status).map(([k,v])=>[k,hex(v)]))};
  function skip(note){notes.push(note);return result;}
  if(!exception)return skip('当前未停在故障处理程序内。状态位可能来自历史故障。');
  if(cfsr&0x1818)return skip('存在栈访问错误，异常帧不可信。');
  const {registers:r}=await regs('lr,sp,msp,psp,pc');
  result.handler=r;
  const stack=frame!==undefined?'explicit':({0xfffffff1:'msp',0xfffffff9:'msp',0xfffffffd:'psp'})[Number(r.lr)];
  if(!stack)return skip('LR 不再是有效 EXC_RETURN，可用 --frame 指定原始异常栈帧地址。');
  const base=stack==='explicit'?frame:Number(r[stack]??(stack==='msp'?r.sp:undefined));
  if(!Number.isInteger(base)||base%4||base<d.ramBase||base+32>d.ramEnd)
    return skip('异常栈指针不可用、未对齐或超出片内 SRAM。');
  const buf=await read(base,32);
  const values=Object.fromEntries(['r0','r1','r2','r3','r12','lr','pc','xpsr'].map((k,i)=>[k,hex(buf.readUInt32LE(i*4))]));
  if(!(Number(values.xpsr)&0x01000000))return skip('候选帧的 Thumb 位无效，可能已进入函数序言。请确认原始栈帧位置。');
  result.frame={stack,address:hex(base),registers:values};
  return skip('堆栈 PC 是异常返回现场的候选地址。请核对处理程序序言、故障类型及反汇编，状态位未清除。');
}
function inspector(send,d){
  async function read(a,n){
    const rows=(await send('-data-read-memory-bytes '+hex(a)+' '+n)).memory;
    const row=rows?.[0];
    if(rows?.length!==1||Number(row?.begin)!==a||Number(row?.end)!==a+n||
      row?.contents?.length!==n*2||!/^[0-9a-f]+$/i.test(row.contents))fail('READ','GDB 内存响应不完整或地址不匹配。',8);
    return Buffer.from(row.contents,'hex');
  }
  let names;
  const regs=fields=>registers(fields,core,async keys=>{
    names??=(await send('-data-list-register-names'))['register-names'].map(n=>n.toLowerCase());
    const indices=keys.map(k=>names.indexOf(k)).filter(n=>n>=0);
    const values={};
    if(indices.length){
      const reply=await send('-data-list-register-values x '+indices.join(' '));
      for(const {number,value} of reply['register-values']){
        if(indices.includes(+number)&&/^0x[\da-f]{1,8}$/i.test(value))values[names[number]]=Number(value);
      }
    }
    return values;
  });
  async function disassemble(o){
    const start=address(o.address),limit=count(o.count??12,64);
    if(start%2||start<d.flashBase||start+2>d.flashEnd)fail('ADDRESS','请指定片内 Flash 中半字对齐的 Thumb 指令地址。');
    const end=Math.min(start+4*limit,d.flashEnd);
    const {asm_insns:rows}=await send('-data-disassemble -s '+hex(start)+' -e '+hex(end)+' -- 2');
    const instructions=[];
    let next=start;
    for(const row of (rows||[]).slice(0,limit)){
      const bytes=String(row.opcodes).trim().split(/\s+/);
      if(+row.address!==next||![2,4].includes(bytes.length)||!bytes.every(b=>/^[0-9a-f]{2}$/i.test(b))||
        !row.inst||next+bytes.length>d.flashEnd)fail('READ','反汇编地址或机器码无效。',8);
      instructions.push({address:hex(next),opcodes:bytes.join(' '),instruction:row.inst,function:row['func-name'],offset:row.offset});
      next+=bytes.length;
    }
    if(!instructions.length||instructions.length<limit&&next<d.flashEnd)fail('READ','反汇编响应不完整。',8);
    return {instructions,nextAddress:next<d.flashEnd?hex(next):null};
  }
  async function system(fn){
    const {value}=await send('-gdb-show mem inaccessible-by-default');
    if(value!=='on'&&value!=='off')fail('READ','无法核对 GDB 内存访问配置。',8);
    if(value==='on')await send('-gdb-set mem inaccessible-by-default off');
    try{return await fn();}
    finally{if(value==='on')await send('-gdb-set mem inaccessible-by-default on');}
  }
  const irq=require('./stm32-irq');
  return {
    interrupts:()=>system(()=>irq.snapshot(d,read)),
    interrupt:handler=>system(()=>irq.resolve(d,read,send,handler)),
    registers:o=>regs(o.fields),
    memory:o=>memory(o,[{space:'sram',start:d.ramBase,end:d.ramEnd,read},{space:'flash',start:d.flashBase,end:d.flashEnd,read}]),
    disassemble,
    async fault(o){
      const frame=o.frame===undefined?undefined:address(o.frame);
      if(frame!==undefined&&(frame%4||frame<d.ramBase||frame+32>d.ramEnd))fail('ADDRESS','异常帧需要 32 字节、4 字节对齐的片内 SRAM。');
      return system(()=>fault(read,regs,d,frame));
    }
  };
}
const {breakpointOptions}=require('./debug-inspect');
function inspection(){
  return {registerNames:core,memorySpaces:['flash','sram'],traceSources:['events','swo'],conditional:['break add','call add','watch add','irq add'],hitsAndOnce:['break add','call add','irq add']};
}
module.exports={inspector,breakpointOptions,inspection};
