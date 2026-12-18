'use strict';
// Do not stage IntelliSense declarations for headers supplied by STC251-CLI.
const fs=require('node:fs'),path=require('node:path'),{sha}=require('./distribution');
const manifest=require('./offline/stdlib-manifest.json');
const root=path.join(__dirname,'offline','stdlib'),cache=new Map();
const architecture=cfg=>cfg.chip.edata?'c251':'c51';
function dirs(cfg){return [path.join(root,architecture(cfg)),path.join(root,'common')];}
function lib(cfg){
  const arch=architecture(cfg);
  if(cache.has(arch))return cache.get(arch);
  const out=new Map();
  for(const [id,hash] of Object.entries(manifest.files)){
    if(!id.endsWith('.h'))continue;
    const [which,name]=id.split('/');
    if(![arch,'common'].includes(which))continue;
    if(!/^(common|c51|c251)\/[a-z_0-9]+\.h$/.test(id))throw Error('标准头文件清单无效。');
    const file=path.join(root,id),content=fs.readFileSync(file,'utf8');
    if(sha(content)!==hash)throw Error('离线标准头文件校验失败，请重新安装插件。'+name);
    out.set(name,{name,file,content,stage:manifest.stage[arch].includes(name)});
  }
  cache.set(arch,out);return out;
}
function alias(cfg,name){
  const s=name.replaceAll('\\','/').toLowerCase();
  if(s==='stc/'+cfg.chip.header.toLowerCase())return cfg.chip.header;
  if(s==='stc/def.h')return 'def.h';
}
function includes(text){
  return Array.from(text.replace(/\/\*[\s\S]*?\*\//g,' ').matchAll(/^\s*#\s*include\s*([<"])([^">\r\n]+)[">]/gm),m=>[m[2],m[1]==='"']);
}
// Resolve project headers first, including quoted includes relative to each module.
function referenced(cfg,files,entry){
  const set=lib(cfg),result=new Map(),seen=new Set();
  const byName=new Map(files.map(f=>[f.path.toLowerCase(),f]));
  function visit(f){
    if(!f||seen.has(f.path))return;
    seen.add(f.path);
    for(const [key,quoted] of includes(f.content)){
      const own=require('./project').lookup(cfg,f.path,key,quoted);
      if(own&&!byName.get(own.toLowerCase())?.synthetic){visit(byName.get(own.toLowerCase()));continue;}
      const name=(alias(cfg,key)||key).toLowerCase();
      if(name===cfg.chip.header.toLowerCase()&&!cfg.chip.edata){
        add('stdio.h');add('intrins.h');
      }else add(name);
    }
  }
  function add(name){
    const item=set.get(name);
    if(!item||result.has(name))return;
    result.set(name,item);
    visit({path:'__stdlib__/'+name,content:item.content});
  }
  visit(byName.get(entry.toLowerCase()));
  return result;
}
function chars(){
  const file='c251/stc_class_ctype.c';
  const content=fs.readFileSync(path.join(root,file),'utf8');
  if(sha(content)!==manifest.files[file])throw Error('字符库源码校验失败。');
  return content;
}
module.exports={chars,lib,architecture,dirs,alias,includes,referenced};
