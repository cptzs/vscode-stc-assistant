'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const p=require('./project'),tree=require('./tree-actions'),templates=require('./templates');
const eq=(a,b)=>p.key(a)===p.key(b);
const match=(a,b)=>p.pattern(p.safe(a,true)).test(b);
const stale='工程清单已变动，请刷新后重试。';
function model(root,cfg){
  const files=[...cfg.sources,...cfg.headers,...cfg.libraries];
  const active=new Map(files.map(f=>[p.key(f),f])),groups=cfg.raw.groups||[];
  return {name:cfg.raw.name||path.basename(root),target:cfg.target,root,
    acceleration:require('./acceleration').resolve(cfg.target,cfg.raw.acceleration),
    groups:groups.map(g=>({name:g.name,files:g.files.map(f=>active.get(p.key(p.safe(f)))).filter(Boolean)})),
    files,folders:['.',...cfg.directories],inactive:cfg.all.filter(f=>!active.has(p.key(f))),
    excluded:cfg.raw.exclude||[],includes:cfg.includePaths,missing:cfg.missing,
    stamp:crypto.createHash('sha256').update(JSON.stringify([cfg.raw,files,cfg.directories,cfg.all])).digest('hex')};
}
function group(raw,name){
  const g=raw.groups?.find(g=>g.name===name);
  if(!g)throw Error(stale);
  return g;
}
function shift(items,i,by){
  if(![1,-1].includes(by)||i<0||i+by<0||i+by>=items.length)throw Error('已到达列表边界。');
  items.splice(i+by,0,...items.splice(i,1));
}
function assign(raw,files,name){
  const dest=name?group(raw,name):null,keys=new Set(files.map(p.key));
  for(const g of raw.groups||[])g.files=g.files.filter(f=>!keys.has(p.key(p.safe(f))));
  dest?.files.push(...files);
}
function alterGroup(raw,m){
  const list=raw.groups??=[],g=m.action==='newGroup'?null:group(raw,m.group);
  switch(m.action){
    case 'newGroup':list.push({name:p.label(m.name),files:[]});break;
    case 'renameGroup':g.name=p.label(m.name);break;
    case 'dropGroup':list.splice(list.indexOf(g),1);if(!list.length)delete raw.groups;break;
    case 'sortGroup':shift(list,list.indexOf(g),m.by);break;
    case 'sortFile':shift(g.files,g.files.findIndex(f=>eq(p.safe(f),m.file)),m.by);break;
    default:throw Error('无效的分组操作。');
  }
  p.validateGroups(raw);
}
function selected(names,allowed){
  const available=new Set(allowed);
  if(!Array.isArray(names)||!names.length||new Set(names).size!==names.length||
    names.some(n=>!available.has(n)))throw Error('请重新选择有效的项目。');
  return names;
}
function inside(raw,name){
  for(let dir=path.posix.dirname(name);dir!=='.';dir=path.posix.dirname(dir))tree.enlisted(raw,dir);
  tree.enlisted(raw,name);
}
function add(raw,name){
  if(raw.exclude)raw.exclude=raw.exclude.filter(x=>/[?*]/.test(x)||!eq(p.safe(x),name));
  inside(raw,name);
  if(/\.lib$/i.test(name)){
    const libs=raw.libraries??=[];
    if(!libs.some(f=>eq(p.safe(f),name)))libs.push(name);
  }else tree.addFile(raw,name);
}
function include(raw,name){
  const list=raw.includePaths??=[];
  if(!list.some(n=>eq(p.safe(n),name)))list.push(name);
}
function restore(raw,names){
  raw.exclude=raw.exclude.filter(x=>!names.includes(x));
  for(const x of names){
    if(/[?*]/.test(x))continue;
    const n=p.safe(x);
    if(/\.c$/i.test(n)&&raw.sources&&!raw.sources.some(g=>match(g,n)))raw.sources.push(n);
  }
}
function moduleFiles(dir,name,kind){
  const file=(base,contents)=>({path:path.posix.join(dir,base),contents:Buffer.from(contents)});
  if(kind==='module'){
    if(!/^[a-zA-Z_]\w{0,45}$/.test(name))throw Error('模块名使用英文、数字和下划线，不能以数字开头。');
    tree.leaf(name,'.c');
    return [file(name+'.h',templates.moduleHeader(name)),
      file(name+'.c','#include "'+name+'.h"\n\nvoid '+name+'_Init(void)\n{\n}\n')];
  }
  const n=tree.leaf(name,kind==='newH'?'.h':'.c');
  return [file(n,templates.fileText(path.posix.join(dir,n),kind))];
}
// Simulate a rename against the same search order the compiler uses. Never expand
// a glob into a fixed list or silently enroll unrelated sources after a move.
function relocate(raw,cfg,from,to,folder){
  const moved=s=>folder?p.key(s).startsWith(p.key(from)+'/')||eq(s,from):eq(s,from);
  const map=s=>moved(s)?to+s.slice(from.length):s;
  const rule=s=>{const n=p.safe(s,true);return moved(n)?map(n):s;};
  for(const field of ['sources','includePaths','exclude','libraries'])if(raw[field])raw[field]=raw[field].map(rule);
  for(const g of raw.groups||[])g.files=g.files.map(rule);
  const src=new Set(cfg.sources);
  for(const n of [...cfg.directories,...cfg.all])if(moved(n)){
    const next=map(n);inside(raw,next);
    if(src.has(n))tree.addFile(raw,next);
    else if(/\.c$/i.test(n)&&(raw.sources||['**/*.c']).some(x=>match(x,next)))
      throw Error('改名会额外编译 '+next+'，请先调整 sources。');
  }
  return {map,next:{...cfg,headers:cfg.headers.map(map),includePaths:cfg.includePaths.map(map)}};
}
async function checkFolder(dir,from){
  const children=await fs.readdir(dir,{withFileTypes:true});
  for(const ent of children){
    if(ent.isSymbolicLink()||ent.name.startsWith('.')||p.skip.has(p.key(ent.name))||eq(ent.name,'stc.json')||
       !(ent.isDirectory()||ent.isFile()))throw Error(from+' 内含保留路径、链接或嵌套工程，未改名。');
    if(ent.isDirectory())await checkFolder(path.join(dir,ent.name),from);
  }
}
async function checkLib(name,buf){
  if(!/\.lib$/i.test(name))return;
  try{if(JSON.parse(buf.toString('utf8').replace(/^\uFEFF/,'')).magic==='WC251LIB')return;}catch{}
  throw Error(name+' 不是兼容的 STC 静态库，请使用 STC 工具生成的库或加入源码。');
}
// Only paths obtained from the native picker may point outside the workspace.
// A selected external source is copied byte for byte, never linked by absolute path.
async function imports(root,dir,uris,data){
  const added=[],created=[],seen=new Set();
  let bytes=0;
  for(const u of uris){
    if(u.scheme!=='file'||!/\.(c|h|lib)$/i.test(u.fsPath))throw Error('请选择本地的 .c、.h 或 .lib 文件。');
    const full=u.fsPath,stat=await fs.lstat(full);
    if(!stat.isFile()||!eq(await fs.realpath(full),full))throw Error('不支持符号链接或非常规文件。');
    const rel=p.slash(path.relative(root,full));
    const generated=/^build\/[^/]+\.lib$/i.test(rel);
    const external=generated||path.isAbsolute(rel)||rel.startsWith('../');
    const fileName=path.basename(full),n=external?path.posix.join(dir,tree.leaf(fileName,path.extname(fileName))):p.safe(rel);
    if(seen.has(p.key(n)))throw Error('有同名目标 '+n+'，请分开添加。');
    seen.add(p.key(n));
    if(!external){
      await tree.guard(root,full,false);
      if(!data.folders.some(d=>eq(d,path.posix.dirname(n))))throw Error('请先恢复被排除的父目录。');
    }
    if(external||/\.lib$/i.test(n)){
      if((bytes+=stat.size)>64*1024*1024)throw Error('本次待复制或校验的文件超过 64 MiB，请分批添加。');
      const contents=await fs.readFile(full);
      await checkLib(n,contents);
      if(external)created.push({path:n,contents});
    }
    added.push(n);
  }
  return {added,created};
}
module.exports={model,assign,alterGroup,selected,add,include,restore,moduleFiles,relocate,checkFolder,imports,shift,checkLib,stale};
