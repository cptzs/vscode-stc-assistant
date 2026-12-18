'use strict';
// Preloaded by the permission-limited, short-lived CLI child only. Export the
// final link result in memory. No installed compiler or project source edits.
const {registerHooks}=require('node:module');
const fs=require('node:fs'),{pathToFileURL}=require('node:url'),crypto=require('node:crypto');
const wanted=pathToFileURL(process.argv[1]).href;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const warn=e=>console.warn('[STC助手] 调试信息未导出 '+e.message);
const token=process.env.STC_MAP_BUILD;
const math=process.env.STC_ARITHMETIC?require('./arithmetic.cjs').adapter(JSON.parse(process.env.STC_ARITHMETIC)):null;
const withMap=process.env.STC_MAP_DETAILS!=='0';
// In the explicit DATA model the allocator starts parameter blocks at 80H
// even if many global slots below 80H are free. Track the final link only.
const dedicated=new WeakSet();
function symbolsForLink(symbols,ctx,nameOf){
 const out=withMap?decorate(symbols,ctx,nameOf):symbols;
 if(out&&typeof out==='object'&&ctx?.__hasExplicitDataStorage===true&&ctx.varAlloc?.dataExplicitCursor===64)dedicated.add(out);
 return out;
}
// Keep just the final allocator counters. No compiler AST, call graph or source.
function resources(r){
 const m=r.memReport;
 if(!m)return;
 const d=m.dataLayout,s=m.stack;
 return {target:r.targetName||m.targetName,rom:m.rom,xdata:m.xdata,edata:m.edata,
   data:m.data,base:d?.base,end:d?.totalEnd,limit:d?.totalLimit,
   dedicated:dedicated.has(r.debugSymbols),globalsEnd:d?.globalsEnd,
   low:m.usage?.data,high:m.usage?.idata,bit:m.bit?.used,
   stack:s&&{need:s.need,available:s.avail??s.capacity,sp:s.spInit??s.stackTop,
     verdict:s.verdict?.kind,lower:!!s.lowerBound,
     uncertain:!!(s.unbounded?.length||s.unknownEdges||s.asmPeak?.uncertain?.length)}
 };
}
function decorate(symbols,ctx,nameOf){
 try{
   const bits=new Map();
   for(const [k,slot] of ctx.varAlloc.globalAddr){
     if(!slot?.type?.isBit)continue;
     const v=nameOf(ctx,k),name=v.file&&ctx.fileNames?.length>1?v.name+'@'+v.file:v.name;
     const bit=slot.type.bitAddr,b=ctx.bitVars?.get(k);
     const valid=b&&Number.isInteger(bit)&&b.byte===32+(bit>>3)&&b.bit===(bit&7);
     bits.set(name,valid?bit:null);
   }
   if(bits.size&&symbols?.globals)return {...symbols,globals:symbols.globals.map(g=>g.origin==='var'&&bits.has(g.name)?
     {...g,type:'bit',mem:{kind:'bit',addr:bits.get(g.name)}}:g)};
 }catch(e){warn(e);return undefined;}
 return symbols;
}
function emit(result){
 try{
   if(!result.success||!result.hex)return;
   const rows=withMap&&Array.isArray(result.asmLines)?result.asmLines.map(i=>[i.addrPhys,i.bytes,i.srcFile,i.srcLine,String(i.text||'').trim().split(/\s+/)[0]]):undefined;
   const data=JSON.stringify({token,hex:hash(result.hex.replace(/\r\n/g,'\n').trim().toUpperCase()),resources:resources(result),acceleration:math?.report(result),rows,globals:rows?(result.debugSymbols?.globals||[]):undefined});
   if(Buffer.byteLength(data)>32*1024*1024)throw Error('调试信息过大。');
   const file='stc-compile-info.json';
   if(fs.existsSync(file)){const st=fs.lstatSync(file);if(!st.isFile()||st.nlink!==1)throw Error('缓存文件类型异常。');}
   fs.writeFileSync(file,data);
 }catch(e){warn(e);}
}
if(typeof registerHooks==='function'&&/^[0-9a-f]{32}$/.test(token)){
 Object.defineProperties(globalThis,{__stcExportCode:{value:emit},__stcExportBits:{value:symbolsForLink}});
 registerHooks({load(url,ctx,next){
   const r=next(url,ctx);
   if(url!==wanted||!r.source)return r;
   const bytes=Buffer.from(r.source);
   if(hash(bytes)!=='cdfa68d6e9460c1d84f96ac6d11e1850825a7a87cbf7ef565acf6b64732e539c')return r;
   const source=bytes.toString('utf8'),write='mL(u,c.hex??"")',symbols='debugSymbols:aQ(n,i)';
   if(source.split(write).length!==2||source.split(symbols).length!==2)return r;
   return {...r,source:(math?math.attach(source):source).replace(symbols,'debugSymbols:globalThis.__stcExportBits(aQ(n,i),n,mi)')
     .replace(write,write+',globalThis.__stcExportCode(c)')};
 }});
}
