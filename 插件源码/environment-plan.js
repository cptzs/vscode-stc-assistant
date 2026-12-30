'use strict';
// Stateless previews bind the request to this profile, catalog and current files.
// The plan is a consistency check, never authorization to install.
const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const {createReadStream}=require('node:fs'),{store}=require('./environment');
const sha=data=>createHash('sha256').update(data).digest('hex');
async function digest(file){
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
function stale(){throw Object.assign(Error('部署计划无效、已过期或文件已变化，请重新预览。'),{code:'STALE'});}
function unpack(token){
  if(typeof token!=='string'||token.length>12000||!/^env1\.[\w-]+\.[a-f0-9]{64}$/.test(token))stale();
  let request;
  try{request=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());}catch{stale();}
  if(!Number.isSafeInteger(request?.expires)||request.expires<Date.now()||request.expires>Date.now()+600000)stale();
  return request;
}
function create({home,cache,version,providers,step,request}){
  const entries=providers.flatMap(p=>p.items),lib=store(cache,entries,request);
  async function list(arch,withCache=true,ids){
    const chosen=ids?lib.choose(ids):entries;
    const rows=(await Promise.all(providers.filter(p=>p.items.some(e=>chosen.includes(e))).map(p=>p.inspect(arch)))).flat();
    return Promise.all(chosen.map(async e=>{
      const local=rows.find(r=>r.id===e.id)||{};
      const catalogVersion=e.version||null;
      const cached=withCache?(local.cached??(await Promise.all(e.files.map(f=>lib.cached(f,step.signal)))).every(Boolean)):undefined;
      return {id:e.id,title:e.title,detail:e.detail,catalogVersion,installedVersion:local.version||null,platforms:e.group.split(' '),ready:!!local.path,
        path:local.detected||local.path||null,problem:local.problem||null,checks:local.rows,cached,
        consent:!!e.consent,size:e.files?.reduce((s,f)=>s+f.size,0)};
    }));
  }
  async function preview({source,ids,file,expires=Date.now()+600000}){
    if(!['cache','online','file'].includes(source))throw Error('未知部署来源。');
    let hash;
    if(source==='file'){
      if(typeof file!=='string'||!path.isAbsolute(file)||!(await fs.lstat(file)).isFile())throw Error('请选择普通的本地资源包文件。');
      ids??=(await lib.inspect(file)).map(x=>x.entry.id);
      await lib.checkPack(file,ids,step);
      hash=await digest(file);
    }else if(file)throw Error('部署来源不匹配。');
    const chosen=lib.choose(ids),items=await list(null,true,ids);
    if(source==='cache'&&items.some(i=>!i.cached))throw Error('缺少可用缓存，请先在线安装或导入离线包。');
    const assets=chosen.flatMap(e=>(e.files||[]).map(({id,size,sha})=>({id,size,sha})));
    const summary={source,ids,items,file,sha256:hash,version,toolsRoot:home,
      requiresConsent:items.some(r=>r.consent),expires:new Date(expires).toISOString(),
      mayDownload:source==='online'&&items.some(i=>!i.cached)};
    const body=Buffer.from(JSON.stringify({source,ids,file,home,expires})).toString('base64url');
    const stamp=sha(JSON.stringify({summary,cache,assets}));
    return {...summary,planId:'env1.'+body+'.'+stamp};
  }
  async function apply(token,authorize){
    const params=unpack(token);
    if(params.home!==home)stale();
    let plan;
    try{plan=await preview(params);}catch(e){
      if(e.name==='AbortError')throw e;
      stale();
    }
    if(plan.planId!==token)stale();
    await authorize(plan);
    unpack(token);step.check();
    const {ids,source,file}=plan;
    if(source==='file')await lib.importPack(file,ids,step);
    else if(source==='cache')await lib.fromCache(ids,step);
    else await lib.online(ids,step);
    for(const p of providers)if(p.items.some(i=>ids.includes(i.id)))await p.commit?.();
    const items=await list(null,true,ids);
    if(items.some(i=>!i.ready))throw Error('安装后仍有资源未就绪，请检查 env list。');
    return {installed:ids,items};
  }
  async function exportPack(out,ids,authorize){
    const items=await list(null,true,ids);
    if(items.some(x=>!x.cached))throw Error('所选资源尚未缓存或校验失败。');
    await authorize({requiresConsent:items.some(i=>i.consent),ids,version});
    await lib.exportPack(out,ids,step);
    return {file:out,ids,bytes:(await fs.stat(out)).size,sha256:await digest(out)};
  }
  return {list,preview,apply,exportPack};
}
module.exports={create,unpack};
