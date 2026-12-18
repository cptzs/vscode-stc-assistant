'use strict';
// Only used inside the one-build CLI process, after the exact digest check in
// export-map.cjs. Bind to typed compiler operations, never to project text.
const {settings}=require('./acceleration');
const unary={sin:0x2d,cos:0x2e,tan:0x2f,atan:0x30,sqrt:0x20};
function adapter(request){
  const {target,...flags}=request,config=settings(target,flags);
  const stc8=target==='STC8A8K64D4',g144=target==='STC32G144K246';
  const profile=target==='STC32F12K54'?'STC32G12K128':target;
  let resolved=false;
  function options(id,base){
    if(id!==profile)throw Error('硬件加速的目标与编译目标不匹配。');
    resolved=true;
    if(stc8)return {};
    const feat={...base.feat,tfpu:config.float||config.trig||config.sqrt};
    const targetConfig={...base,feat};
    if(!config.integer){
      feat.mdu32=false;
      targetConfig.mdu32Available=false;
    }
    return config.integer&&g144?{targetConfig,mathLib:'dsp32'}:{targetConfig};
  }
  function opcode(ctx,call){
    const name=call.name;
    if(!Object.hasOwn(unary,name)||!(name==='sqrt'?config.sqrt:config.trig))return;
    // Only direct calls to the CLI's own single-precision library. Leave user
    // functions, indirect calls and other signatures on the normal call path.
    const line=ctx.funcLine.get(name);
    const origin=ctx.cleanLineUserMap?.[line-1];
    if(!(origin>0&&origin<=ctx.injectedLibLines)||ctx.lineOriginOf?.has(line))return;
    const fn=ctx.funcMap.get(name);
    if(ctx.injectedLibFnNames?.has(name)&&call.args?.length===1&&fn?.returnType?.kind==='F32'&&
       fn.paramTypes?.length===1&&fn.paramTypes[0].kind==='F32')return unary[name];
  }
  function attach(source){
    const replace=(anchor,value)=>{
      const pos=source.indexOf(anchor);
      if(pos<0||source.indexOf(anchor,pos+anchor.length)>=0)throw Error('硬件加速接口不匹配，请核对 CLI 版本。');
      source=source.slice(0,pos)+value+source.slice(pos+anchor.length);
    };
    Object.defineProperty(globalThis,'__stcArithmetic',{value:{options,opcode}});
    const entry='pg(l,{target:x,libs:hu.length?hu:void 0},e,o.length?o:void 0)';
    replace(entry,entry.replace('target:x,','target:x,...globalThis.__stcArithmetic.options(x,Lt(x).target),'));
    if(stc8)require('./mdu16.cjs').attach(replace,config.integer);
    if(!config.float&&(config.trig||config.sqrt)){
      // Instruction validation still needs the TFPU capability. Only turn
      // off arithmetic lowering, leaving unary operations independent.
      const flag='Z.tfpuFloatEmit=s.feat?.tfpu===!0&&e?.mathLib!=="soft"';
      replace(flag,'Z.tfpuFloatEmit=false');
    }
    if(config.trig||config.sqrt){
      // The unary TFPU takes and returns DR4. Reuse the stock binary lowering
      // with identical operand registers. Evaluate the argument exactly once.
      const call='emitCall(n,i){';
      replace(call,call+
        'const stcOp=globalThis.__stcArithmetic.opcode(this.ctx,i);'+
        'if(stcOp!==undefined){this.invalidateXfrCache();'+
        'const src=this.emitOperand(n,this.prepareF32Operand(n,i.args[0]),sn("F32")),dst=$(this.ctx.varAlloc,"DR");'+
        'this.emitTfpuOp(n,stcOp,src,src,dst);return dst;}');
      replace('tfpuOpcodeOf(n){','tfpuOpcodeOf(n){if(typeof n==="number")return n;');
    }
    return source;
  }
  function report(result){
    if(!resolved||!Array.isArray(result.asmLines))return;
    const counts={integer:0,float:0,trig:0,sqrt:0};
    // Count instructions in the final assembly, not arbitrary byte sequences
    // in Intel HEX (which could also be strings, tables or addresses).
    const tail=[];
    for(const line of result.asmLines){
      const bytes=String(line.bytes||'').trim().toUpperCase();
      if(!bytes)continue;
      if(stc8){
        if(!config.integer)break;
        tail.push(bytes);
        if(tail.length>5)tail.shift();
        if(bytes==='F0'&&/^74 (80|A0|C0) F0 A3 74 01 F0$/.test(tail.join(' ')))counts.integer++;
      }else if(g144?/^75 D8 (9A|9F)$/.test(bytes):/^75 ED (02|04)$/.test(bytes))counts.integer++;
      else if(config.float&&/^75 ED 1[C-F]$/.test(bytes))counts.float++;
      else if(config.sqrt&&bytes==='75 ED 20')counts.sqrt++;
      else if(config.trig&&/^75 ED (2[D-F]|30)$/.test(bytes))counts.trig++;
    }
    return counts;
  }
  return {attach,report};
}
module.exports={adapter};
