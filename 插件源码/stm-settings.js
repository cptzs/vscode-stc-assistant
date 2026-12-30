'use strict';
const names=require('./project-groups');
const key=s=>s.toLowerCase();
function safe(name){
  if(typeof name!=='string'||name.length>220||name.split('/').some(p=>!/^[A-Za-z0-9_][A-Za-z0-9_. -]*$/.test(p)||
    /[. ]$/.test(p)||/^(?:build|node_modules|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p)))throw Error('请使用工程内的英文文件名和普通子目录 '+name);
  return name;
}
function validateGroups(m){
  const labels=new Set(),assigned=new Set();
  for(const g of m.groups||[]){
    const label=key(names.label(g.name));
    if(labels.has(label)||!Array.isArray(g.files))throw Error('分组重复或文件列表无效。');
    labels.add(label);
    for(const file of g.files){
      if(assigned.has(key(safe(file))))throw Error('文件不能重复分组。');
      assigned.add(key(file));
    }
  }
}
const groups=names.create({key,safe,validateGroups},'未找到指定分组。');
function settings(m){
  const data=m.assistant??{},result={};
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('mcu.json assistant 应为对象。');
  for(const k of ['sources','includes','excluded','defines']){
    const list=data[k]??[];
    if(!Array.isArray(list)||list.length>512||list.some(x=>typeof x!=='string')||new Set(list.map(key)).size!==list.length)
      throw Error('请检查 assistant.'+k+' 的列表及重复项。');
    for(const x of list){
      if(k==='defines'){
        if(!/^[a-zA-Z]\w{0,63}(?:=[A-Za-z0-9_.+-]{1,64})?$/.test(x)||/^STM32/i.test(x))throw Error('宏仅接受 NAME 或 NAME=值，不允许覆盖目标型号。');
      }else{
        safe(x);
        if(k==='sources'&&!x.endsWith('.c'))throw Error('仅支持 .c 编译单元。');
      }
    }
    result[k]=[...list];
  }
  if(new Set(result.defines.map(x=>x.split('=')[0])).size!==result.defines.length)throw Error('宏名重复。');
  return result;
}
module.exports={groups,settings,safe,validateGroups};
