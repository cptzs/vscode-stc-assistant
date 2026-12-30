'use strict';
const hw=require('./stm32-cli');
const arm=require('./stm32-build');

const {info}=require('./stm-project-info');
function features(m){
  return ['project.info','check.project','check.file','check.stdin','build','params.list','configure',...hw.features];
}
const {syntax,splitCommand,syntaxArgs}=require('./stm32-syntax');
async function run(dir,m,ext,opts,log,fail,step){
  const options={...ext.tools,step,log,events:opts.events==='on',check:opts.cmd==='check',cli:true};
  if(m.platform!=='stm32')fail(3,'UNSUPPORTED','不支持的工程平台。');
  try{options.resolved=await arm.tools(options);}catch(e){fail(3,'TOOLCHAIN',e.message);}
  if(opts.cmd==='configure'){
    const {database,target,defines,includePath}=await arm.configure(dir,options);
    return {part:m.part,profile:m.profile,database,target,defines,includePath};
  }
  if(opts.file){
    const buffer=opts.sourceText;
    try{return await syntax(dir,opts.file,options,buffer);}
    catch(e){if(e.code==='SOURCE')fail(4,e.code,e.message);throw e;}
  }
  const result=await arm.build(dir,options);
  result.ninja=options.resolved.ninja;
  if(!options.check){
    const device=require('./stm32-devices').get(m.part);
    const stack=require('./stm32-stack');
    result.layout={capacity:device.flashSize,pageBytes:device.pageSize,linkLimit:result.flashLimit||null};
    try{
      const snap=await stack.snapshot(dir,result.script,device);
      const linked=await stack.linkedSize(result.elf,options.resolved.gcc);
      if(linked!==snap.size)throw Error('栈脚本和 ELF 符号不一致或 ELF 未保留栈符号。');
      result.layout.reserved=linked;
    }catch(e){result.layout.issue=e.message;}
  }
  return result;
}
function identify(part){
  return {part:require('./stm32-devices').get(part).part,platform:'stm32'};
}
function parameters(part){
  const d=require('./stm32-devices').get(part);
  return {part,interfaces:{swd:{speedsKHz:require('./stm32-swd').speeds}},flashBytes:d.flashSize,ramBytes:d.ramSize,pageBytes:d.pageSize,source:'device-description'};
}
module.exports={inspection:()=>require('./stm32-inspect').inspection(),identify,parameters,environment:require('./stm-managed').provider,
  selected:ext=>require('./stm-managed').resolve(ext.storage,ext.tools),management:require('./stm-project-ops'),info,features,run,splitCommand,syntaxArgs,
  current:(ctx,id)=>hw.current(ctx,id),
  invalidate:(ctx,m)=>hw.invalidate(ctx,m),
  record:(ctx,m,r,result)=>hw.record(ctx,m,r,result),
  hardware:ctx=>hw.hardware(ctx)};
