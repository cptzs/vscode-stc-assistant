'use strict';
const path=require('node:path'),crypto=require('node:crypto'),fs=require('node:fs/promises');
const {devices,config,pattern,key,safe}=require('./project');
const compat=require('./stc-compat');
function headerText(guard,decl=''){
  return '#ifndef '+guard+'\n#define '+guard+'\n\n#include <stdint.h>\n\n'+decl+'#endif\n';
}
function moduleHeader(name){
  return headerText('APP_'+name.toUpperCase()+'_H','void '+name+'_Init(void);\n\n');
}
function fileText(rel,kind){
  if(kind==='newC')return '#include <stdint.h>\n';
  if(kind!=='newH')throw Error('请选择 C 源文件或头文件。');
  const key=crypto.createHash('sha256').update(rel).digest('hex').slice(0,12).toUpperCase();
  return headerText('STC_H_'+key);
}
function main(target){
  if(!Object.hasOwn(devices,target))throw Error('请选择芯片型号。');
  return ['#include <'+devices[target].header+'>','#include <stdint.h>','#include "'+compat.file+'"','','void main()','{','    while (1)','    {','    }','}',''].join('\n');
}
function example(target){
  return {
    'stc.json':JSON.stringify({target,layout:'modular',sources:['src/**/*.c','drivers/**/*.c'],includePaths:['include','drivers'],exclude:[],libraries:[]},null,2)+'\n',
    'src/main.c':main(target),
    [compat.file]:compat.header
  };
}
async function create(dir,target){
  if((await fs.readdir(dir)).length)throw Error('请选择空文件夹，以保留现有工程。');
  const files=example(target);
  for(const sub of ['src','drivers','include'])await fs.mkdir(path.join(dir,sub));
  for(const [name,data] of Object.entries(files))await fs.writeFile(path.join(dir,name),data,{flag:'wx'});
}
async function modulePair(dir,name){
  if(!/^[a-zA-Z_]\w{0,45}$/.test(name)||/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name))
    throw Error('请使用有效的英文模块名，可含数字和下划线，不能以数字开头。');
  const cfg=await config(dir,{allowEmpty:true});
  const candidates=['drivers','src','.'];
  const cube=cfg.raw.layout==='aicube';
  const folder=cube?'Sources':candidates.find(d=>(cfg.raw.sources??['**/*.c']).some(s=>pattern(safe(s,true)).test(path.posix.join(d,name+'.c'))))||'.';
  const base=path.posix.join(folder,name);
  const source=base+'.c',header=cube?'Sources/inc/'+name+'.h':base+'.h';
  if(cfg.headers.some(h=>key(path.basename(h))===key(name+'.h'))||cfg.sources.some(f=>key(path.basename(f))===key(name+'.c')))
    throw Error('工程中已有同名模块，请换一个名字。');
  if(cfg.raw.exclude?.some(p=>[source,header,folder,folder+'/'].some(f=>pattern(safe(p,true)).test(f))))throw Error('该模块被 exclude 排除。请先调整配置。');
  const parent=path.join(dir,folder);
  await fs.mkdir(parent,{recursive:true});
  if(!(await fs.lstat(parent)).isDirectory())throw Error('模块目录必须位于工程内。');
  if(cube){
    await fs.mkdir(path.join(parent,'inc'),{recursive:true});
    if(!(await fs.lstat(path.join(parent,'inc'))).isDirectory())throw Error('inc 必须是普通目录。');
  }
  const all=await fs.readdir(parent);
  if(all.some(f=>[name+'.h',name+'.c'].map(key).includes(key(f))))throw Error('同名文件已存在，不会覆盖。');
  const h=moduleHeader(name);
  const c='#include "'+name+'.h"\n\nvoid '+name+'_Init(void)\n{\n    // 在这里初始化模块\n}\n';
  await fs.writeFile(path.join(dir,header),h,{flag:'wx'});
  await fs.writeFile(path.join(dir,source),c,{flag:'wx'});
  return {source,header,folder:path.posix.dirname(header)};
}
module.exports={main,example,create,modulePair,moduleHeader,fileText};
