'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const arm=require('./stm32-project'),info=require('./stm-project-info').info;
const {groups,settings,safe,validateGroups}=require('./stm-settings');
const {label}=require('./project-groups'),stack=require('./stm32-stack-service');
const manifestName='mcu.json',key=s=>s.toLowerCase();
async function prepare(dir,o,tools={}){
  const part=o.part?.toUpperCase();
  let data;
  if(o.kind==='cubemx'){
    data=await arm.prepareCube(o.source,dir,true,part);
  }else data=await arm.prepare(dir,o.layout||'cmsis',o.pack||tools.firmware,part);
  return {platform:data.m.platform,part:data.m.part,files:data.files};
}
async function inventory(dir){
  const before=await fs.readFile(path.join(dir,manifestName)),m=JSON.parse(before.toString().replace(/^\uFEFF/,''));
  const data=await info(dir,{metadataOnly:true}),opts=settings(m);
  validateGroups(m);
  const all=[],folders=['.'];
  async function walk(folder){
    const names=await fs.readdir(path.join(dir,folder),{withFileTypes:true});
    if(folder!=='.'&&names.some(x=>['stc.json','mcu.json'].includes(key(x.name))))return;
    if(folder!=='.')folders.push(folder);
    for(const f of names){
      if(f.name.startsWith('.')||['build','out','node_modules','dist'].includes(key(f.name)))continue;
      const n=path.posix.join(folder,f.name);
      if(f.isDirectory())await walk(n);
      else if(f.isFile()&&/\.[ch]$/i.test(n))all.push(n);
    }
  }
  await walk('.');
  const files=all.filter(f=>!opts.excluded.includes(f));
  const stamp=crypto.createHash('sha256').update(before).update(JSON.stringify([all,folders])).digest('hex');
  return {before,m,data,opts,folders,files,all,stamp};
}
async function describe(dir,cmd,tools){
  const {m,data,opts,files,folders,stamp}=await inventory(dir);
  const base={dir,...data,stamp,groups:m.groups||[],...opts};
  if(cmd==='project config'){
    const state=await stack.inspect(dir,{...tools,cli:true});
    return {...base,config:m,settings:['name','defines','profile','stack'],
      stack:state&&{file:state.file,size:state.size,error:state.error?.message}};
  }
  return {...base,folders,files,sourceMode:'CMake + assistant.sources',
    sources:opts.sources};
}
async function plan(dir,o,tools){
  const {before,m,data,opts,files,all,folders,stamp}=await inventory(dir);
  const result={before,stamp,manifestName,manifest:m,platform:data.platform,part:data.part,created:[],edits:[]};
  const {cmd,group,name}=o,groupActions={'group add':'newGroup','group rename':'renameGroup','group remove':'dropGroup'};
  const folder=o.folder?.replaceAll('\\','/')|| path.posix.dirname(data.main);
  const existing=file=>{
    if(!files.includes(file))throw Error('请选择工程中已启用的 .c 或 .h 文件。');
    return safe(file);
  };
  const change=()=>{m.assistant={...m.assistant,...opts};};
  const checkFolder=()=>{
    if(!folders.includes(folder))throw Error('请选择已存在的工程目录。');
    if(folder!=='.')safe(folder);
  };
  if(cmd==='project set'){
    const {key:k,value}=o;
    if(k==='name')m.name=label(value);
    else if(k==='defines'){opts.defines=value==='[]'?[]:value.split(',');change();}
    else if(k==='profile'&&['Debug','Release'].includes(value))m.build.profile=value;
    else if(k==='stack'){
      const state=await stack.inspect(dir,{...tools,cli:true}),size=Number(value);
      if(state.error)throw state.error;
      require('./stm32-stack').valid(size,state.device.ramSize);
      if(state.size===size)throw Error('栈预留量没有变化。');
      result.stack={file:state.file,from:state.size,to:size,relink:true};
      result.stamp+=crypto.createHash('sha256').update(state.prior.before).digest('hex');
      result.custom=()=>stack.update(dir,state.prior,size,{...tools,cli:true});
    }else throw Error('不支持的设置或值，请查看 project config。');
  }else if(groupActions[cmd])groups.alterGroup(m,{action:groupActions[cmd],group,name});
  else if(cmd==='group assign'||cmd==='group unassign'){
    groups.assign(m,[existing(o.file.replaceAll('\\','/'))],group||'');
  }else if(cmd==='include add'||cmd==='include remove'){
    checkFolder();safe(folder);
    opts.includes=opts.includes.filter(x=>x!==folder);
    if(cmd==='include add')opts.includes.push(folder);
    change();
  }else if(cmd==='folder new'){
    checkFolder();
    if(path.basename(name)!==name||name.includes('\\'))throw Error('请输入单个目录名。');
    result.mkdir=path.posix.join(folder,safe(name));
  }else if(cmd==='file remove'||cmd==='file rename'){
    const file=existing(o.file.replaceAll('\\','/'));
    if(file===data.main)throw Error('不能移除或重命名入口文件。');
    if(file.endsWith('.c')&&!opts.sources.includes(file))throw Error('此源文件由原 CMake 工程管理，请在原构建脚本中修改。');
    if(cmd==='file remove'){
      opts.excluded.push(file);opts.sources=opts.sources.filter(x=>x!==file);
      groups.assign(m,[file],'');
      result.notes=['仅从助手工程移除，文件留在磁盘。头文件仍可能被编译器按路径引用。'];
    }else{
      if(!/^[\w-]+\.[ch]$/.test(name)||path.extname(name)!==path.extname(file))throw Error('请保留扩展名并使用单个文件名。');
      const to=path.posix.join(path.posix.dirname(file),safe(name));
      result.rename={from:file,to};
      const move=x=>x===file?to:x;
      opts.sources=opts.sources.map(move);
      for(const g of m.groups||[])g.files=g.files.map(move);
      if(file.endsWith('.h')){
        const cfg={headers:files.filter(n=>n.endsWith('.h')),includePaths:['Core/Inc','Inc',...opts.includes]};
        for(const n of files){
          const text=(await fs.readFile(path.join(dir,n),'utf8')).replace(/^\uFEFF/,'');
          const changes=require('./project-include').changesIn(text,cfg,n,file,to);
          if(changes.length)result.edits.push({file:n,text,changes});
        }
      }
    }
    change();
  }else if(['file new','file add','module new'].includes(cmd)){
    checkFolder();const added=[];
    const add=(file,contents)=>{
      safe(file);
      if(!/\.[ch]$/.test(file))throw Error('请选择有效的 .c/.h 路径。');
      if(contents!==undefined)result.created.push({path:file,contents});
      opts.excluded=opts.excluded.filter(x=>x!==file);
      if(file.endsWith('.c')&&!opts.sources.includes(file))opts.sources.push(file);
      added.push(file);
    };
    if(cmd==='file add'){
      const src=path.resolve(o.source),stat=await fs.lstat(src);
      if(!stat.isFile()||stat.nlink!==1||stat.size>16*1024*1024)throw Error('只接收普通源码文件，最大 16 MiB。');
      const rel=path.relative(dir,src).split(path.sep).join('/');
      if(all.includes(rel))add(rel);
      else if(rel.startsWith('../')||path.isAbsolute(rel))add(path.posix.join(folder,path.basename(src)),await fs.readFile(src));
      else throw Error('请勿添加嵌套工程、链接或构建目录文件。');
    }else if(cmd==='module new'){
      if(!/^[a-zA-Z_]\w{0,45}$/.test(name))throw Error('模块名须为 C 标识符。');
      add(path.posix.join(folder,name+'.h'),'#pragma once\n#include <stdint.h>\nvoid '+name+'_Init(void);\n');
      add(path.posix.join(folder,name+'.c'),'#include "'+name+'.h"\n\nvoid '+name+'_Init(void)\n{\n}\n');
    }else{
      if(!/^[\w-]+\.[ch]$/.test(name))throw Error('请输入单个 .c 或 .h 文件名。');
      add(path.posix.join(folder,name),(name.endsWith('.h')?'#pragma once\n':'')+'#include <stdint.h>\n');
    }
    if(group)groups.assign(m,added,group);
    change();
  }else throw Error('不支持的工程操作。');
  validateGroups(m);settings(m);
  result.changed=JSON.stringify(m)!==JSON.stringify(JSON.parse(before.toString().replace(/^\uFEFF/,'')));
  return result;
}
module.exports={prepare,describe,plan};
