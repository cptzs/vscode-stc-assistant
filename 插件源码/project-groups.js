'use strict';
function label(s){
  if(typeof s!=='string'||!s.trim()||s!==s.trim()||s.length>80||/[\x00-\x1f\x7f]/.test(s))
    throw Error('请输入 1 到 80 个字符的名称，首尾不留空格。');
  return s;
}
function create({key,safe,validateGroups},stale){
  const p={key,safe,validateGroups,label};
  const eq=(a,b)=>key(a)===key(b);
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
  return {alterGroup,assign,shift};
}
module.exports={label,create};
