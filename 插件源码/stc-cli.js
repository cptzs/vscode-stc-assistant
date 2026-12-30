'use strict';
const path=require('node:path'),project=require('./project'),dist=require('./distribution');
async function info(dir){
  const m=await project.config(dir);
  return {platform:'stc',name:m.raw.name||path.basename(dir),part:m.target,sources:m.sources,headers:m.headers};
}
const device=require('./stc-device');
async function run(dir,m,ext,opts,log,fail,step){
  const entry={...dist.pinned,dir:dist.location(ext.storage,dist.pinned)};
  if(!await dist.verified(entry,true))fail(3,'TOOLCHAIN','请先在开发环境管理中心部署并校验 STC 官方编译器 '+entry.version);
  const selected=opts.file&&path.resolve(dir,opts.file).toLowerCase();
  let found=false;
  const snap=await project.snapshot(dir,full=>{
    if(selected===path.resolve(full).toLowerCase()&&/\.c$/i.test(full)){
      found=true;
      return opts.sourceText;
    }
  });
  if(selected&&!found)fail(4,'SOURCE','请选择本工程已参与编译的 C 文件。');
  if(snap.config.target!==m.part)fail(4,'PROJECT','工程目标已更改。');
  const {collect}=require('./stc-diagnostics');
  const configText=await require('node:fs/promises').readFile(path.join(dir,'stc.json'),'utf8');
  let r;
  try{
    r=await require('./compiler').build(snap,path.join(ext.storage,'cli-cache'),entry,log,opts.cmd==='build',null,step,true);
  }catch(e){
    e.diagnostics=collect(snap,e.transcript||'',e,null,[],configText).slice(0,1000);throw e;
  }
  if(selected)r.validation='project-overlay';
  r.notices=[];
  r.diagnostics=collect(snap,r.transcript||'',null,r.memory,r.notices,configText).slice(0,1000);
  r.memory.rows=require('./memory').metrics(m.part,r.memory);
  r.inputHash=device.digest(snap);
  return r;
}
const {diagnostic}=require('./stc-diagnostics');
async function describe(dir,info){
  const {target,groups,includes,acceleration,stamp}=await require('./stc-project-service').inspect(dir);
  if(target!==info.part)throw Error('工程目标已更改，请重新读取。');
  return {groups,includes,acceleration,stamp};
}
function identify(part){
  if(!Object.hasOwn(project.devices,part))throw Error('不支持的 STC 器件 '+part);
  return {part,platform:'stc'};
}
function generate(part,peripheral,input,style){
  const tools=require('./peripherals')(require('./peripheral-base'),require('./oled-font.json'),require('./generator'));
  if(!input||typeof input!=='object'||Array.isArray(input)||['target','tab','format','file'].some(k=>Object.hasOwn(input,k)))
    throw Error('输入只填写生成参数，型号、类型和输出方式由工程与命令指定。');
  const args={...input,target:part,tab:peripheral,format:style,file:'c'};
  const result=tools.generate(args);
  const {code,call,headers,warn,stats,summary,calc}=result;
  let files;
  if(style==='module'){
    if(result.files)files=result.files;
    else{
      const h=tools.generate({...args,file:'h'});
      files={[result.filename]:code,[h.filename]:h.code};
      const compat=require('./stc-compat');
      if(headers.includes(compat.file))files[compat.file]=compat.header;
    }
  }
  return {part,peripheral,style,code,call,headers,warn,stats,summary,calc,files};
}
module.exports={generate,identify,parameters:require("./stc-parameters").catalog,environment:ext=>require('./stc-environment').standalone(ext.storage),management:require('./stc-project-ops'),...device,info,run,diagnostic,describe};
