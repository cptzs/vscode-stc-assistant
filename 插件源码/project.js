'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const slash=s=>s.replace(/\\/g,'/');
const key=s=>slash(s).toLowerCase();
const posix=path.posix;
const devices={
  STC8A8K64D4:{isa:'MCS-51',rom:65536,xdata:8192,edata:0,header:'STC8A8K64D4.H'},
  STC32F12K54:{isa:'MCS-251',rom:55296,xdata:4096,edata:8192,header:'STC32G.H',compatible:'STC32G12K128',id:0xf874},
  STC32G12K128:{isa:'MCS-251',rom:131072,xdata:8192,edata:4096,header:'STC32G.H'},
  STC32G144K246:{isa:'MCS-251',rom:251904,xdata:131072,edata:16384,header:'STC32G144K246.H'}
};
const skip=new Set(['build','out','.git','.svn','.vscode','.pio','node_modules','.stc','dist']);
const includes=/^([ \t]*#[ \t]*include[ \t]*)(["<])([^">\r\n]+)[">]/gm;
async function file(dir,name){
  try {return (await fs.lstat(path.join(dir,name))).isFile();}catch{return false;}
}
async function rootOf(filename,boundary){
  const start=path.resolve(boundary);
  let at=path.resolve(filename);
  while(key(at)===key(start)||key(at).startsWith(key(start)+ (start.endsWith(path.sep)?'':'/'))){
    if(await file(at,'stc.json'))return at;
    if(skip.has(path.basename(at).toLowerCase())||at===path.dirname(at))break;
    at=path.dirname(at);
  }
}
function safe(s,glob=false){
  if(typeof s!=='string'||!s.trim()||/[<>:"|\0-\x1f]/.test(s)||(!glob&&/[*?]/.test(s))||
    path.isAbsolute(s)||slash(s).split('/').includes('..'))throw Error('stc.json 中路径需位于工程内：'+s);
  return posix.normalize(slash(s)).replace(/\/$/,'')||'.';
}
function pattern(s){
  let str='';
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(c==='*'&&s[i+1]==='*'){
      i++;
      if(s[i+1]==='/'){i++;str+='(?:.*/)?';}else str+='.*';
    } else if(c==='*')str+='[^/]*';
    else if(c==='?')str+='[^/]';
    else str+=c.replace(/[\\^$+.[\]{}()|]/g,'\\$&');
  }
  return new RegExp('^'+str+'$','i');
}
const {label}=require('./project-groups');
function validateGroups(raw){
  if(raw.name!==undefined)label(raw.name);
  if(raw.groups===undefined)return;
  const names=new Set(),used=new Set();
  if(!Array.isArray(raw.groups))throw Error('groups 需为分组数组。');
  for(const g of raw.groups){
    if(!g||!Array.isArray(g.files)||names.has(label(g.name).toLowerCase()))throw Error('请检查分组文件清单和重名分组。');
    names.add(g.name.toLowerCase());
    for(const x of g.files){
      const id=key(safe(x));
      if(!/\.(?:c|h|lib)$/.test(id)||used.has(id))throw Error('分组文件重复或类型不支持。');
      used.add(id);
    }
  }
}
async function config(dir,{allowEmpty=false,inventory=false}={}) {
  let raw;
  try {raw=JSON.parse((await fs.readFile(path.join(dir,'stc.json'),'utf8')).replace(/^\uFEFF/,''));}
  catch(e){throw Error('无法读取 stc.json。'+e.message);}
  if(!raw || !Object.hasOwn(devices,raw.target))throw Error('stc.json 的 target 需为 '+Object.keys(devices).join('、'));
  for(const k of Object.keys(raw))if(!['target','name','groups','acceleration','sources','includePaths','exclude','libraries','warnAtBytes','$schema','layout','ide'].includes(k))
    throw Error('stc.json 不支持参数 '+k+'，请检查拼写。');
  validateGroups(raw);
  const missing=[];
  const array=(field,base,globs=false)=>{
    const value=raw[field]??base;
    if(!Array.isArray(value))throw Error('stc.json 的 '+field+' 需要填写数组。');
    return value.map(s=>safe(s,globs));
  };
  const target=raw.target,chip=devices[target],warnAt=raw.warnAtBytes??{};
  const acceleration=require('./acceleration').settings(target,raw.acceleration);
  if(raw.layout&&!['modular','classroom','ide','aicube'].includes(raw.layout))throw Error('stc.json 工程架构无效。');
  if(raw.ide&&(!Number.isInteger(raw.ide.eepromSize)||raw.ide.eepromSize<0||raw.ide.eepromSize>chip.rom||
     typeof raw.ide.name!=='string'||!['gb2312','utf8','utf-8'].includes(raw.ide.stringEncoding)))throw Error('stc.json 中的 ide 参数无效。');
  if(typeof warnAt!=='object'||Array.isArray(warnAt))throw Error('stc.json 的 warnAtBytes 需要按存储区填写。');
  for(const [k,n] of Object.entries(warnAt))if(!['rom','edata','xdata'].includes(k)||!Number.isInteger(n)||n<1||n>chip[k])
    throw Error('warnAtBytes.'+k+' 不适用于该芯片或超出标称容量。');
  const rules=array('sources',['**/*.c'],true),inc=array('includePaths',[]),libs=array('libraries',[]);
  const exclude=array('exclude',[],true).map(pattern);
  const all=[],dirs=new Map([['.','.']]);
  async function walk(rel){
    const abs=path.join(dir,rel);
    const list=await fs.readdir(abs,{withFileTypes:true});
    if(rel!=='.'&&list.some(f=>key(f.name)==='stc.json'))return;
    dirs.set(key(rel),rel);
    for(const f of list){
      const name=posix.join(rel,f.name);
      if(f.isSymbolicLink()||exclude.some(r=>r.test(name)||f.isDirectory()&&r.test(name+'/')))continue;
      if(f.isDirectory()){
        if(!skip.has(key(f.name))&&!f.name.startsWith('.'))await walk(name);
      }else if(f.isFile()&&/\.(?:c|h|lib)$/i.test(name))all.push(name);
    }
  }
  await walk('.');
  all.sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
  const candidates=all.filter(s=>/\.c$/i.test(s));
  const sources=new Set();
  for(const rule of rules){
    const re=pattern(rule),found=candidates.filter(s=>re.test(s));
    if(!found.length&&!/[*?]/.test(rule)){
      if(!inventory)throw Error('stc.json 中的源文件不存在或已排除：'+rule);
      missing.push({field:'sources',name:rule});
    }
    for(const s of found)sources.add(s);
  }
  if(!sources.size&&!allowEmpty)throw Error('stc.json 未选中任何 .c 文件，请检查 sources 和 exclude。');
  const includePaths=inc.map(a=>{
    if(!dirs.has(key(a))){
      if(!inventory)throw Error('stc.json 的头文件目录不存在或被排除：'+a);
      missing.push({field:'includePaths',name:a});
    }
    return dirs.get(key(a));
  }).filter(Boolean);
  const libraries=libs.map(a=>{
    const found=all.find(s=>key(a)===key(s)&&/\.lib$/i.test(s));
    if(!found){
      if(!inventory)throw Error('找不到库 '+a+'。请把库放在工程目录中，避免使用 build 目录。');
      missing.push({field:'libraries',name:a});
    }
    return found;
  }).filter(Boolean);
  if(new Set(libraries.map(key)).size!==libraries.length)throw Error('stc.json 中的库重复。');
  return {...(inventory?{all,missing}:{}),directories:[...dirs.values()].filter(d=>d!=='.'),target,chip,acceleration,sources:[...sources],headers:all.filter(s=>/\.h$/i.test(s)),includePaths,libraries,warnAt,raw};
}
const {lookup}=require('./project-include');
async function snapshot(dir,read){
  const cfg=await config(dir);
  const files=await Promise.all([...cfg.sources,...cfg.headers].map(async f=>{
    const full=path.join(dir,f);
    const content=await read?.(full)??await fs.readFile(full,'utf8');
    return {path:f,content,dependencies:[]};
  }));
  require('./runtime').provide(cfg,files);
  // 官方 CLI 将文件按短文件名装载。在副本中给同名文件消歧，保留原行号和路径映射。
  const used=new Set(),map=new Map(),counts=new Map();
  for(const f of files){
    const name=key(posix.basename(f.path));
    counts.set(name,(counts.get(name)||0)+1);
  }
  for(const [i,f] of files.entries()){
    const b=posix.basename(f.path);
    const unique=counts.get(key(b))===1;
    let alias=unique && /^[A-Za-z0-9_][\w.-]*$/.test(b) ? b : 'stc_unit_'+i+posix.extname(b);
    // 官方 0.93 的 8 位后端对混合大小写的工程头文件查找不一致。
    if(/\.h$/i.test(alias))alias=alias.toLowerCase();
    while(used.has(key(alias)))alias='stc_'+alias;
    used.add(key(alias));f.alias=alias;map.set(f.path,f);
  }
  for(const f of files){
    f.staged=f.content.replace(includes,(all,start,bracket,name,at)=>{
      const builtin=require('./standard').alias(cfg,name);
      const found=lookup(cfg,f.path,name,bracket==='"')||(builtin&&lookup(cfg,f.path,builtin,false));
      const line=f.content.slice(0,at).split('\n').length;
      f.dependencies.push({name,found,line});
      if(found)return start+'"'+map.get(found).alias+'"';
      if(builtin)return start+'<'+builtin+'>';
      // 禁止路径拼错时误用另一个子目录中的同名头文件。
      if(name.includes('/')||name.includes('\\')||used.has(key(name)))
        return start+'"__missing_'+line+'_'+posix.basename(slash(name)).replace(/[^a-z0-9._]/gi,'_')+'"';
      return all;
    });
  }
  const libs=await Promise.all(cfg.libraries.map(async (f,i)=>{
    const data=await fs.readFile(path.join(dir,f));
    let model;
    try {model=JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''));}catch{}
    if(model?.magic!=='WC251LIB')throw Error('不兼容的库 '+f+'。请使用 STC 官方工具生成的库或改用源码。');
    return {path:f,alias:'library_'+i+'.lib',data};
  }));
  return {dir,config:cfg,files,libs};
}
async function stage(cache,snap,mode){
  const {dir,files,libs}=snap;
  const hash=crypto.createHash('sha256').update(JSON.stringify([dir,mode,files.map(f=>[f.path,f.alias]),libs.map(f=>f.path)])).digest('hex');
  // On Windows a 259-character working directory can make process
  // creation fail with ENOENT even when the executable and folder exist.
  // Shorten only the per-project cache key, never a source or output path.
  let dest=path.join(cache,hash);
  if(process.platform==='win32'&&path.resolve(dest).length>258){
    dest=path.join(cache,hash.slice(0,32));
    if(path.resolve(dest).length>258)
      throw Error('STC 编译缓存目录过长，请缩短 VS Code 用户数据目录或 CLI 存储目录的路径。');
  }
  await fs.mkdir(dest,{recursive:true});
  for(const f of files)await fs.writeFile(path.join(dest,f.alias),f.staged);
  for(const l of libs)await fs.writeFile(path.join(dest,l.alias),l.data);
  return dest;
}
function web(snap,flatten=false){
  const {target,raw}=snap.config;
  const ide=raw.ide||{};
  if(new Set(snap.libs.map(l=>key(posix.basename(l.path)))).size!==snap.libs.length)
    throw Error('网页 IDE 的静态库名称需要唯一，请先重命名同名库。');
  const files=snap.files.map(f=>flatten?{path:f.alias,content:f.staged}:{path:f.path,content:f.content});
  return {kind:'stc251-project',v:3,name:raw.name||ide.name||target+'_Lab',target,eepromSize:ide.eepromSize??1024,
    stringEncoding:ide.stringEncoding||'gb2312',files,
    libs:snap.libs.map(l=>({name:posix.basename(l.path),text:l.data.toString('utf8')}))};
}
module.exports={devices,label,validateGroups,config,rootOf,snapshot,stage,lookup,web,key,slash,pattern,safe,skip};
