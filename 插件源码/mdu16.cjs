'use strict';
// STC8A8K64D4 manual, ch. 25. CLI 0.93 MCS-51 runtime ABI.
// MD3..MD0 (FCF0..3), MD5..MD4 (FCF4..5), ARCON, OPCON are big endian.
// Keep each transaction interrupt-safe. No static scratch RAM or ISR sharing.
// Register-only helpers use at most four stack bytes in addition to LCALL.
function emitters(gen){
  return {
    asm:(...lines)=>lines.forEach(s=>gen.emit(s)),
    label:name=>gen.label(name)
  };
}
function calculate(gen,mode,lhs,rhs,out,counter,restore,finish){
  const {asm,label}=emitters(gen);
  const wait=gen.fresh('mdwait'),done=gen.fresh('mddone'),soft=gen.fresh('mdsoft');
  const unlock=()=>asm('POP DPH','POP DPL','POP 0xBA','POP 0xA8');
  asm('PUSH 0xA8','CLR 0xAF','PUSH 0xBA','ORL 0xBA,#0x80','PUSH DPL','PUSH DPH');
  asm('MOV DPTR,#'+(lhs.length===4?'0xFCF0':'0xFCF2'));
  for(const r of [...lhs,...rhs,'#'+mode])asm('MOV A,'+r,'MOVX @DPTR,A','INC DPTR');
  asm('MOV A,#0x01','MOVX @DPTR,A','MOV '+counter+',#0x08');
  label(wait);
  // Eight polls cover the maximum 17 clocks. A missing response cannot
  // freeze the MCU with interrupts disabled. Inputs survive until done.
  asm('MOVX A,@DPTR','JNB ACC.0,'+done,'DJNZ '+counter+','+wait);
  unlock();
  asm(...restore,'SJMP '+soft);
  label(done);
  asm('MOV DPTR,#'+(out.length>=4&&mode!=='0xA0'?'0xFCF0':'0xFCF2'));
  for(const [i,r] of out.entries()){
    if(i)asm('INC DPTR');
    asm('MOVX A,@DPTR');
    if(r!=='A')asm('MOV '+r+',A');
  }
  unlock();
  asm(...finish,'RET');
  label(soft);
}
function mul16(gen){
  const {asm,label}=emitters(gen);
  label('__stc_mul16');
  asm('MOV R4,A','MOV R5,B');
  calculate(gen,'0x80',['R3','R2'],['R5','R4'],['B','A'],'R6',['MOV A,R4','MOV B,R5'],[]);
  gen.emitMul16FromRegs();
  asm('RET');
}
function mul32(gen){
  // (a0*b0 + ((a1*b0 + a0*b1) << 16)) mod 2^32. R6:R7 (low:high)
  // accumulates cross terms before entering the critical section. Skip
  // both for the common widening product (uint32_t)u16 * u16.
  const {asm,label}=emitters(gen);
  asm('MOV R0,A','MOV R1,B','MOV R6,#0x00','MOV R7,#0x00');
  function cross(lo,hi,y,z){
    const skip=gen.fresh('mdskip');
    asm('MOV A,'+hi,'ORL A,'+lo,'JZ '+skip,
        'MOV A,'+lo,'MOV B,'+y,'MUL AB','ADD A,R6','MOV R6,A',
        'MOV A,B','ADDC A,R7','MOV R7,A',
        'MOV A,'+lo,'MOV B,'+z,'MUL AB','ADD A,R7','MOV R7,A',
        'MOV A,'+hi,'MOV B,'+y,'MUL AB','ADD A,R7','MOV R7,A');
    label(skip);
  }
  cross('R2','R3','R4','R5');
  cross('DPL','DPH','R0','R1');
  calculate(gen,'0x80',['R1','R0'],['R5','R4'],['R3','R2','B','R0'],'B',
    ['MOV A,R0','MOV B,R1'],
    ['MOV A,R2','ADD A,R6','MOV R2,A','MOV A,R3','ADDC A,R7','MOV R3,A','MOV A,R0']);
}
function div32(gen){
  const {asm,label}=emitters(gen),skip=gen.fresh('mdwide');
  asm('MOV R1,A','MOV A,DPH','ORL A,DPL','JNZ '+skip,'MOV A,R5','ORL A,R4','JZ '+skip);
  calculate(gen,'0xC0',['R3','R2','B','R1'],['R5','R4'],['R3','R2','B','R1','R5','R4'],'R6',[],
    ['MOV R6,#0x00','MOV R7,#0x00','MOV A,R1']);
  label(skip);
  asm('MOV A,R1');
}
function div16(gen){
  const {asm,label}=emitters(gen),skip=gen.fresh('mdzero');
  asm('MOV R2,A','MOV R3,B','MOV A,R4','ORL A,R5','JZ '+skip);
  calculate(gen,'0xA0',['R3','R2'],['R5','R4'],['B','R2','R7','R6'],'R6',[],['MOV A,R2']);
  label(skip);
  asm('MOV A,R2','MOV B,R3');
}
function quotient(gen,remainder,end,expr){
  gen.emit('MOV A,R2');
  gen.emit('MOV B,R3');
  gen.emitLibCall('__uidiv16',expr);
  if(remainder){gen.emit('MOV A,R6');gen.emit('MOV B,R7');}
  gen.emit('SJMP '+end);
}
function attach(replace,enabled){
  // 0.93 parses *=, /= and %= but its 51 compound-store backend rejects
  // them. Lower simple names before type/bank analysis so both settings
  // use the same typed expression. Never duplicate a computed lvalue.
  const assignment='let i=this.parseAssign();return{kind:"assign",line:n.line,op:n.v,target:e,rhs:i}';
  replace(assignment,'let i=this.parseAssign();'+
    'if(e.kind==="var"&&["*=","/=","%="].includes(n.v))return{kind:"assign",line:n.line,op:"=",target:e,'+
    'rhs:{kind:"bin",line:n.line,op:n.v[0],left:{...e},right:i}};'+
    'return{kind:"assign",line:n.line,op:n.v,target:e,rhs:i}');
  if(!enabled)return;
  Object.defineProperty(globalThis,'__stcMDU',{value:{mul16,mul32,div16,div32,quotient}});
  // Retain the native signed wrappers, zero divisor policy and optimizations
  // for constants. Register calls with layout/bank and stack analysis.
  replace('var ug={__uidiv16:{maxPush:0','var ug={__stc_mul16:{maxPush:4,clobbersBank:!0},__uidiv16:{maxPush:4');
  replace('this.emitMul16FromRegs()}genDivMod16','this.emitLibCall("__stc_mul16",e)}genDivMod16');
  replace('this.emitDivCore16(s,x,o)','this.emitDivCore16(s,x,o,e)');
  replace('this.emitDivS16(s);','this.emitDivS16(s,e);');
  replace('emitDivS16(e){','emitDivS16(e,site){');
  replace('this.emitDivCore16(e,n,i)','this.emitDivCore16(e,n,i,site)');
  replace('emitDivCore16(e,n,i){','emitDivCore16(e,n,i,site){return globalThis.__stcMDU.quotient(this,e,i,site);');
  // A holds the OR of the divisor at the native zero branches. Restore the
  // low byte of the dividend so the remainder matches the CLI's stated ABI.
  for(const [name,reg] of [['__uidiv16_dz','R2'],['__divu32_dz','R1']]){
    const branch='this.label("'+name+'"),';
    replace(branch,branch+'this.emit("MOV A,'+reg+'"),');
  }
  const libs='emitLibRoutines(){';
  replace(libs,libs+'if(this.usedLibs.has("__stc_mul16")){this.curSrcLine=0;globalThis.__stcMDU.mul16(this);}');
  for(const [name,method] of [['__mul32','mul32'],['__divu32','div32'],['__uidiv16','div16']]){
    const start='this.label("'+name+'"),';
    replace(start,start+'globalThis.__stcMDU.'+method+'(this),');
  }
}
module.exports={attach};
