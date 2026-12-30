'use strict';
const path=require('node:path');
const plans=require('./environment-plan');
const terms='我尊重 STC 版权及开源协议，仅用于个人学习或兴趣开发，不用于商用发布。';
async function consent(plan,opts,fail){
  if(!plan.requiresConsent)return;
  if(opts.consent!=='prompt'||!process.stdin.isTTY||!process.stderr.isTTY)
    fail(7,'CONSENT','需要本人在交互终端加 --consent prompt 确认，或使用开发环境管理中心。Agent 不可代签。'+terms);
  const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stderr});
  try{
    const answer=await rl.question([plan.version,plan.ids.join(','),terms,'请本人输入 STC 以确认，其他输入取消。 '].join('\n'),
      {signal:AbortSignal.timeout(90000)}).catch(()=>'');
    if(answer!=='STC')fail(7,'CONSENT','未确认使用条款。');
  }finally{rl.close();}
}
function ids(value){
  if(value===undefined)return;
  return value.split(',').map(x=>x.trim());
}
function location(registry,reg){
  const home=path.dirname(path.resolve(registry));
  const storage=reg.storage||path.join(home,'storage');
  return {home,cache:path.join(storage,'downloads')};
}
function manager(context,root){
  const {registry,reg,components,log}=context;
  const {home,cache}=location(registry,reg);
  const providers=components.filter(c=>c.service).map(c=>c.service.environment(c.ext,root||home));
  const signal=AbortSignal.timeout(3600000);
  const step=Object.assign(note=>{signal.throwIfAborted();log?.(note);},{signal,check:()=>signal.throwIfAborted()});
  return plans.create({providers,home:root||home,cache,step,version:reg.version});
}
async function execute(ctx){
  const {opts:o,fail,lock,registry,reg,summary}=ctx;
  const apply=o.cmd==='env apply',exporting=o.cmd==='env export';
  if(apply&&o.approval!=='INSTALL')fail(7,'APPROVAL','安装需 --approval INSTALL。');
  if(exporting&&o.approval!=='EXPORT')fail(7,'APPROVAL','请确认有权提供所选资源后传入 --approval EXPORT。');
  const release=apply||exporting?await lock(location(registry,reg).cache):null;
  try{
    const request=apply?plans.unpack(o.plan):undefined;
    const root=request?.home??o['tools-root'];
    if(root!==undefined&&(typeof root!=='string'||!path.isAbsolute(root)||
      root!==path.resolve(root)||root.startsWith('\\\\')))fail(2,'ARGUMENT','工具目录须为本机规范绝对路径。');
    const service=manager(ctx,root);
    const selected=ids(o.components);
    if(selected){
      for(const key of selected){
        const brand=key==='stc'?'stc':['gcc','cmake','ninja','openocd','firmware'].includes(key)?'stm':null;
        if(!brand)fail(2,'ARGUMENT','未知资源 '+key+'，请用 env list 查看资源标识。');
        if(!ctx.components.some(c=>c.id===brand))fail(3,'COMPONENT','请先安装同版 '+brand.toUpperCase()+' Assistant。');
      }
    }
    const verify=p=>consent(p,o,fail);
    if(o.cmd==='env list'){
      const arch=o.part?ctx.identify(o.part).platform:undefined;
      const items=await service.list(arch);
      return {components:summary,items:arch?items.filter(i=>i.platforms.includes(arch)):items,...location(registry,reg)};
    }
    if(apply)return await service.apply(o.plan,verify);
    if(exporting){
      if(!/\.mcuenv$/i.test(o.out))fail(2,'ARGUMENT','请指定新的 .mcuenv 文件。');
      return await service.exportPack(path.resolve(o.out),selected,verify);
    }
    const source=o.cmd==='env import'?'file':o.source||'online';
    const plan=await service.preview({source,ids:selected,file:o.file&&path.resolve(o.file)});
    if(plan.ids.includes('gcc')&&/[^\x20-\x7e]/.test(plan.toolsRoot))
      fail(2,'PATH','Arm GCC 需要英文安装目录。请指定 --tools-root 本人可写的英文绝对路径。');
    return {...plan,terms:plan.requiresConsent?terms:undefined,approval:'INSTALL'};
  }catch(e){
    if(e.exit)throw e;
    if(e.code==='STALE')fail(4,'STALE',e.message);
    fail(9,'ENVIRONMENT',e.message);
  }finally{release?.();}
}
module.exports={execute,manager};
