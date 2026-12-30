'use strict';
// A pack contains only known IDs and original bytes. Never follow paths, hashes,
// commands or URLs supplied by another machine.
const fs=require('node:fs/promises'),{createReadStream}=require('node:fs');
const path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const magic=Buffer.from('MCUENV1\n'),maxHeader=16384;
const digest=()=>createHash('sha256');
async function read(handle,n,pos){
  const data=Buffer.alloc(n);
  for(let i=0;i<n;){
    const {bytesRead}=await handle.read(data,i,n-i,pos+i);
    if(!bytesRead)throw Error('资源包不完整。');
    i+=bytesRead;
  }
  return data;
}
async function append(file,chunk){
  for(let i=0;i<chunk.length;){
    const {bytesWritten}=await file.write(chunk,i);
    if(!bytesWritten)throw Error('无法写入资源包。');
    i+=bytesWritten;
  }
}
async function copy(stream,dest,item,signal,progress){
  const hash=digest();let total=0;
  for await(const chunk of stream){
    signal?.throwIfAborted();
    total+=chunk.length;
    if(total>item.size)throw Error('内容大小异常 · '+item.id);
    hash.update(chunk);
    if(dest)await append(dest,chunk);
    progress?.(total);
  }
  if(total!==item.size||hash.digest('hex')!==item.sha)throw Error('原包校验失败 · '+item.id+'，请重新下载或使用配套版本。');
}
// Some servers throttle long single transfers. Bound memory to six ordered
// chunks. The final size and digest still apply to the entire original ZIP.
async function* download(request,a,signal){
  const chunk=1024*1024;
  const get=async start=>{
    const end=Math.min(a.size,start+chunk)-1;
    const r=await request(a.url,{signal,headers:{Range:'bytes='+start+'-'+end}});
    if(!start&&r.status===200)return r.body;
    if(r.status!==206||r.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+a.size){
      await r.body?.cancel();throw Error('分段下载失败 HTTP '+r.status);
    }
    const bytes=new Uint8Array(end-start+1);let i=0;
    for await(const data of r.body){bytes.set(data,i);i+=data.length;}
    if(i!==bytes.length)throw Error('下载中断。');
    return bytes;
  };
  if(!a.ranged){
    const r=await request(a.url,{signal});
    if(!r.ok||!r.body)throw Error('HTTP '+r.status);
    yield* r.body;return;
  }
  const first=await get(0);
  if(!(first instanceof Uint8Array)){yield* first;return;}
  yield first;
  for(let n=chunk;n<a.size;n+=chunk*6){
    const requests=[];
    for(let i=n;i<Math.min(n+chunk*6,a.size);i+=chunk)requests.push(get(i));
    yield* await Promise.all(requests);
  }
}
function store(home,entries,request=fetch){
  const catalog=new Map(entries.map(e=>[e.id,e]));
  function choose(ids){
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!catalog.has(id)))
      throw Error('请选择已启用的组件。请确认两端插件版本及品牌组件一致。');
    return ids.map(id=>catalog.get(id));
  }
  const cache=a=>path.join(home,a.sha+'.bin');
  async function cached(a,signal){
    const f=cache(a);
    const st=await fs.lstat(f).catch(()=>null);
    if(!st?.isFile()||st.size!==a.size)return false;
    try{await copy(createReadStream(f),null,a,signal);return true;}
    catch{signal?.throwIfAborted();return false;}
  }
  async function save(a,stream,signal,progress){
    await fs.mkdir(home,{recursive:true});
    const temp=path.join(home,randomUUID()+'.part');
    const out=await fs.open(temp,'wx');
    try{
      try{await copy(stream,out,a,signal,progress);}finally{await out.close();}
      await fs.rename(temp,cache(a));
    }catch(e){await fs.unlink(temp).catch(()=>{});throw e;}
  }
  async function online(ids,step){
    for(const entry of choose(ids)){
      step.check();step('准备 '+entry.title);
      if(entry.online){await entry.online(step);continue;}
      for(const a of entry.files){
        if(await cached(a,step.signal))continue;
        for(let retry=0;;retry++){
          const timer=AbortSignal.timeout(3600000),attempt=new AbortController();
          const signal=AbortSignal.any([step.signal,timer,attempt.signal]);
          try{
            step('正在下载 '+entry.title+(retry?' · 重试':''));
            let last=-1;
            await save(a,download(request,a,signal),signal,count=>{
              const percent=Math.floor(100*count/a.size);
              if(last!==percent){last=percent;step(entry.title+' · '+a.id+'　'+percent+'%');}
            });break;
          }catch(e){
            attempt.abort();step.check();
            if(retry)throw Error(entry.title+' · '+new URL(a.url).hostname+' 下载失败，'+(e.cause?.message||e.message)+'。可改用离线导入。');
          }
        }
      }
      step.check();await entry.install(entry.files.map(cache),step);
    }
  }
  async function exportPack(target,ids,step){
    const list=choose(ids),parts=[];
    for(const e of list){
      step.check();step('整理 '+e.title);
      if(e.encode){
        const bytes=await e.encode();
        parts.push({bytes,size:bytes.length,sha:digest().update(bytes).digest('hex'),id:e.id});
      }else for(const f of e.files){
        if(!await cached(f,step.signal))throw Error(e.title+' 尚未缓存，请先在线安装。');
        parts.push(f);
      }
    }
    const data=Buffer.from(JSON.stringify({ids,parts:parts.map(({size,sha})=>[size,sha])}));
    if(data.length>maxHeader)throw Error('资源包清单过大。');
    const length=Buffer.alloc(4);length.writeUInt32LE(data.length);
    // Refuse to overwrite any existing file, including a cache or a project file.
    const out=await fs.open(target,'wx').catch(e=>{if(e.code==='EEXIST')throw Error('文件已存在，请另选新文件名。');throw e;});
    try{
      try{
        await append(out,Buffer.concat([magic,length,data]));
        for(const p of parts){
          step.check();step('导出 '+p.id);
          if(p.bytes)await append(out,p.bytes);
          else await copy(createReadStream(cache(p)),out,p,step.signal);
        }
      }finally{await out.close();}
    }catch(e){await fs.unlink(target).catch(()=>{});throw e;}
  }
  async function inspect(file){
    const handle=await fs.open(file,'r');
    try{
      const head=await read(handle,12,0),length=head.readUInt32LE(8);
      if(!head.subarray(0,8).equals(magic)||!length||length>maxHeader)throw Error('不是受支持的 MCU 离线资源包。');
      const {ids,parts}=JSON.parse((await read(handle,length,12)).toString('utf8'));
      const entries=choose(ids);let offset=12+length,index=0;
      if(!Array.isArray(parts))throw Error('无效的资源清单。');
      const items=entries.map(entry=>{
        const files=(entry.decode?[null]:entry.files).map(asset=>{
          const [size,sha]=parts[index++]||[];
          if(asset?size!==asset.size||sha!==asset.sha:!Number.isSafeInteger(size)||size<=0||size>16777216)
            throw Error(entry.title+' 版本不匹配，请使用同版助手重新导出。');
          const start=offset;offset+=size;
          return {start,end:offset-1,size,sha,asset};
        });
        return {entry,files};
      });
      if(index!==parts.length||offset!==(await handle.stat()).size)throw Error('离线包大小不符。');
      return items;
    }finally{await handle.close();}
  }
  async function checkPack(file,ids,step,publish=false){
    const items=await inspect(file);
    const selected=choose(ids).map(e=>items.find(i=>i.entry===e));
    if(selected.some(x=>!x))throw Error('包内缺少所选组件。');
    // Verify the complete selection before activating any compiler or extension.
    for(const item of selected){
      const {entry,files}=item;
      step.check();step('离线校验 '+entry.title);
      for(const {start,end,asset,sha} of files){
        const stream=createReadStream(file,{start,end});
        if(asset){
          if(publish)await save(asset,stream,step.signal);
          else await copy(stream,null,asset,step.signal);
        }
        else{
          const data=await stream.toArray({signal:step.signal}),bytes=Buffer.concat(data);
          if(digest().update(bytes).digest('hex')!==sha)throw Error('离线包数据损坏。');
          item.decoded=await entry.decode(bytes);
        }
      }
    }
    return selected;
  }
  async function importPack(file,ids,step){
    const selected=await checkPack(file,ids,step,true);
    for(const {entry,decoded} of selected){
      step.check();step('正在部署 '+entry.title);
      await entry.install(decoded||entry.files.map(cache),step);
    }
  }
  async function fromCache(ids,step){
    const selections=[];
    for(const entry of choose(ids)){
      step.check();
      if(entry.encode)selections.push([entry,await entry.decode(await entry.encode())]);
      else{
        for(const asset of entry.files)if(!await cached(asset,step.signal))throw Error('本机缓存缺失或校验失败 '+entry.id);
        selections.push([entry,entry.files.map(cache)]);
      }
    }
    for(const [entry,parts] of selections){step.check();await entry.install(parts,step);}
  }
  return {online,exportPack,importPack,checkPack,fromCache,inspect,choose,cached};
}
module.exports={store};
