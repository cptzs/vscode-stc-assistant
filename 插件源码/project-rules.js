'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),p=require('./project');
const equals=(a,b)=>p.key(a)===p.key(b);
const matches=(a,b)=>p.pattern(p.safe(a,true)).test(b);
const reason='请在当前工程内选择普通目录或源文件。';
const exists=async f=>fs.lstat(f).catch(e=>{if(e.code!=='ENOENT')throw e;});
function leaf(text,ext=''){
  if(typeof text!=='string'||!text||text!==text.trim()||/[<>:"/\\|?*\x00-\x1f]/.test(text)||
    text.startsWith('.')||text.endsWith('.')||text.length>120||/^(?:prn|aux|nul|con|conin\$|conout\$|lpt[1-9¹²³]|com[1-9¹²³])(?:\.|$)/i.test(text))throw Error('请输入有效的单个文件或文件夹名，不含路径。');
  if(!ext){if(p.skip.has(p.key(text)))throw Error('这是保留目录名。');return text;}
  if(!path.extname(text))return text+ext;
  if(!equals(path.extname(text),ext))throw Error('请保留 '+ext+' 扩展名。');
  return text;
}
function enlisted(raw,name){
  if(raw.exclude?.some(s=>matches(s,name)||matches(s,name+'/')))throw Error('该路径在排除范围中，请先在工程管理中恢复排除项。');
}
function addFile(raw,name){
  enlisted(raw,name);
  if(/\.c$/i.test(name)){
    if(raw.sources&&!raw.sources.some(g=>matches(g,name)))raw.sources.push(name);
  }else{
    const dir=path.posix.dirname(name);
    if(dir!=='.'&&!raw.includePaths?.some(x=>equals(p.safe(x),dir)))(raw.includePaths??=[]).push(dir);
  }
}
function change(raw,action,before,after){
  const explicit=g=>!/[?*]/.test(g)&&equals(p.safe(g),before);
  if(action==='newFolder')return enlisted(raw,after);
  if(raw.groups&&['removeFile','renameFile'].includes(action)){
    for(const g of raw.groups)g.files=action==='removeFile'?g.files.filter(n=>!explicit(n)):g.files.map(n=>explicit(n)?after:n);
  }
  if(action==='deleteFolder'){
    if(raw.includePaths)raw.includePaths=raw.includePaths.filter(s=>!equals(p.safe(s),before));
  }else if(action==='removeFile'){
    if(raw.sources)raw.sources=raw.sources.filter(g=>!explicit(g));
    if(/\.lib$/i.test(before)){
      if(raw.libraries)raw.libraries=raw.libraries.filter(n=>!explicit(n));
    }else (raw.exclude??=[]).push(before);
  }else if(action==='renameFile'){
    enlisted(raw,after);
    if(/\.lib$/i.test(before))raw.libraries=raw.libraries.map(n=>explicit(n)?after:n);
    if(/\.c$/i.test(before)){
      if(raw.sources)raw.sources=raw.sources.map(g=>explicit(g)?after:g);
      addFile(raw,after);
    }
  }else addFile(raw,after);
}
async function guard(root,absolute,folder){
  const rel=p.safe(p.slash(path.relative(root,absolute))||'.');
  let at=root;
  if(!(await fs.lstat(root)).isDirectory()||!equals(await fs.realpath(root),root))throw Error(reason);
  if(rel!=='.')for(const part of rel.split('/')){
    if(part.startsWith('.')||p.skip.has(p.key(part)))throw Error(reason);
    at=path.join(at,part);
    const s=await fs.lstat(at);
    if(s.isSymbolicLink()||((folder||!equals(at,absolute))?!s.isDirectory():!s.isFile()||s.nlink!==1))throw Error(reason);
    if(s.isDirectory()&&await exists(path.join(at,'stc.json')))throw Error('不能跨越嵌套工程。');
  }
  if(!equals(await fs.realpath(at),absolute))throw Error(reason);
  return rel;
}
const {changesIn}=require('./project-include');
async function references(root,cfg,from,to,move,readText){
  const plan=[];
  if(!move&&!/\.h$/i.test(from))return plan;
  for(const file of [...cfg.sources,...cfg.headers]){
    const full=path.join(root,file);
    await guard(root,full,false);
    const text=(await readText?.(file))??(await fs.readFile(full,'utf8')).replace(/^\uFEFF/,'');
    const changes=changesIn(text,cfg,file,from,to,move);
    if(!changes.length)continue;
    if(text.includes('\uFFFD'))throw Error('请先检查编码并保存 '+file+'。');
    plan.push({file,text,changes,saveAs:move?move.map(file):from===file?to:file});
  }
  return plan;
}
module.exports={equals,reason,leaf,change,changesIn,guard,exists,addFile,enlisted,references};
