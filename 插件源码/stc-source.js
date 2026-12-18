'use strict';
// Fixed official HTTPS origins. Treat the web IDE data modules as text only.
// No downloaded scripts run here. The CLI is pinned before it reaches the installer.
const dist=require('./distribution');
const ide='https://stcide.stcaimcu.com/';
const site='https://www.stcaimcu.com/';
const thread=site+'thread-25182-1-1.html';
const names=['STC8A8K64D4.H','STC32G.H','STC32G144K246.H'];

async function request(url,limit,signal,follow=true){
  const dest=new URL(url);
  if(![site,ide].includes(dest.origin+'/')||dest.username||dest.password||dest.hash)
    throw Error('STC 资源地址异常。');
  const timeout=AbortSignal.timeout(30000);
  try{
    const r=await fetch(dest,{redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',
      signal:signal?AbortSignal.any([signal,timeout]):timeout});
    if(follow&&[301,302,303,307,308].includes(r.status)&&dest.origin+'/'===site&&dest.pathname==='/forum.php'){
      await r.body?.cancel();
      const next=new URL(r.headers.get('location')||'',dest);
      if(next.origin!==dest.origin||next.pathname!==dest.pathname||next.href===dest.href)
        throw Error('官方附件跳转目标异常');
      return request(next,limit,signal,false);
    }
    if(!r.ok||Number(r.headers.get('content-length'))>limit){
      await r.body?.cancel();throw Error('HTTP '+r.status+' 或响应大小异常');
    }
    const parts=[];let size=0;
    for await(const chunk of r.body){
      size+=chunk.length;
      if(size>limit)throw Error('响应超过大小限制');
      parts.push(chunk);
    }
    return Buffer.concat(parts,size);
  }catch(e){
    signal?.throwIfAborted();
    throw Error('无法获取 '+dest.hostname+' 的公开资源。'+(timeout.aborted?'请求超时':e.message)+'。请检查网络，稍后重试。');
  }
}
function attachment(page){
  for(const tag of page.matchAll(/<a\b[^>]{1,1200}>\s*(?:<img\b[^>]{1,650}>\s*)?[^<]{0,100}STC251-CLI-0\.93\.zip\b/gi)){
    const link=/\bhref=["']([^"']+)["']/i.exec(tag[0])?.[1].replaceAll('&amp;','&');
    if(!link)continue;
    const url=new URL(link,thread);
    if(url.origin+'/'===site&&url.pathname==='/forum.php'&&url.searchParams.get('mod')==='attachment'
       &&url.searchParams.has('aid')&&!url.username&&!url.password&&!url.hash)return url.href;
  }
  throw Error('STC 官方发布页没有提供可用的 CLI 0.93 附件。未使用第三方镜像。');
}
async function compiler(signal,get=request){
  const html=(await get(thread,3_000_000,signal)).toString('utf8');
  const bytes=await get(attachment(html),8_388_608,signal);
  if(dist.sha(bytes)!==dist.pinned.sha256)throw Error('STC251-CLI 0.93 原包 SHA-256 不符，已停止。');
  return bytes;
}
function extract8(text){
  const at=text.indexOf('STC8A8K64D4:{');
  const start=text.indexOf('text:`',at),end=text.indexOf('`',start+6);
  if(at<0||start<at||end<=start+6)throw Error('STC8A 头文件数据格式已变化。');
  return text.slice(start+6,end).replace(/\\(?:u([\da-f]{4})|x([\da-f]{2}))/gi,
    (_,u,x)=>String.fromCharCode(parseInt(u||x,16))).replace(/\r\n/g,'\n');
}
function extract32(text,name){
  // The public data module has four plain arrays per model. Never eval the module.
  const marker='"'+name+'":[[';
  const tables=[];
  let pos=0;
  while((pos=text.indexOf(marker,pos))!==-1){
    pos+=marker.length-2;
    const end=text.indexOf(']]',pos);
    if(end===-1||tables.length===4)throw Error('STC32 数据表格式异常。');
    const table=JSON.parse(text.slice(pos,end+2));
    if(!Array.isArray(table)||table.length>4096||table.some(row=>!Array.isArray(row)||row.length!==2||
      !/^\w+$/.test(row[0])||!(Number.isInteger(row[1])||/^\w+\^[0-7]$/.test(row[1]))))
      throw Error('STC32 数据表内容异常。');
    tables.push(table);pos=end+2;
  }
  if(tables.length!==4)throw Error('STC32 头文件数据不完整。');
  const [sfr,bits,xfr,vectors]=tables;
  const hex=n=>n.toString(16).toUpperCase().padStart(2,'0');
  return ['/* ============================================================',
    ' * '+name+' — 内置型号头文件（只读，由内置数据表生成，非磁盘文件）',
    ' * 内容: 特殊功能寄存器 SFR / 位定义 sbit / 扩展 SFR(XFR) / 中断向量',
    ' * ============================================================ */','',
    '/* ---- 特殊功能寄存器 SFR ---- */',
    ...sfr.map(([k,n])=>'sfr '+k+' = 0x'+hex(n)+';'),'',
    '/* ---- 位定义 sbit（引用式: 名 = SFR^位号） ---- */',
    ...bits.map(([k,n])=>'sbit '+k+' = '+n+';'),'',
    '/* ---- 扩展 SFR XFR（0xFE00 段，xdata 方式访问） ---- */',
    ...xfr.map(([k,n])=>'sfr '+k+' = 0x'+hex(n)+';   /* XFR */'),'',
    '/* ---- 中断向量 ---- */',...vectors.map(([k,n])=>'#define '+k+' '+n)].join('\n');
}
async function headers(wanted,expected,signal,get=request){
  const output=new Map();
  if(!wanted.length)return output;
  if(!wanted.every(name=>names.includes(name)))throw Error('不支持的头文件。');
  const read=async(file,limit=2_000_000)=>(await get(ide+file,limit,signal)).toString('utf8');
  const page=await read('');
  const filename=/\bsrc=["'](?:\.\/|\/)?(ide\.js(?:\?v=[\w.-]+)?)["']/.exec(page)?.[1];
  if(!filename)throw Error('STC IDE 入口已变更。');
  const index=await read(filename,4_000_000);
  async function data(re){
    const moduleName=re.exec(index)?.[1];
    if(!moduleName)throw Error('STC IDE 数据索引已变更。');
    const stub=await read('chunks/'+moduleName,512_000);
    const leaf=/\bfrom\s*["']\.\/(chunk-[a-zA-Z0-9_-]+\.js)["']/.exec(stub)?.[1];
    return leaf?read('chunks/'+leaf):stub;
  }
  const small=wanted.includes(names[0])?await data(/\/(stc8a_headers\.data-[a-zA-Z0-9_-]+\.js)/):null;
  const large=wanted.some(x=>x!==names[0])?await data(/\/(builtin_headers\.data-[a-zA-Z0-9_-]+\.js)/):null;
  for(const name of wanted){
    const bytes=Buffer.from(name===names[0]?extract8(small):extract32(large,name));
    if(dist.sha(bytes)!==expected[name])throw Error(name+' 的 SHA-256 不符，保留原有文件。请检查扩展是否有新版。');
    output.set(name,bytes);
  }
  return output;
}
module.exports={names,compiler,headers,attachment,extract8,extract32};
