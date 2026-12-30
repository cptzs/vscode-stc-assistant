'use strict';
// F103 RefName and package combinations from STM32CubeMX DB.6.0.170.
// A CMSIS group determines startup/IRQ layout, never the memory limits.
const densities={
  4:[16,6,'6',0x412,1],6:[32,10,'6',0x412,1],
  8:[64,20,'B',0x410,1],B:[128,20,'B',0x410,1],
  C:[256,48,'E',0x414,2],D:[384,64,'E',0x414,2],E:[512,64,'E',0x414,2],
  F:[768,96,'G',0x430,2],G:[1024,96,'G',0x430,2]
};
const packages=[
  ['C','T','LQFP48','468B'],['C','U','UFQFPN48','6B'],
  ['R','T','LQFP64','468BCDEFG'],['R','H','TFBGA64','468B'],['R','Y','WLCSP64','CDE'],
  ['T','U','VFQFPN36','468B'],['V','T','LQFP100','8BCDEFG'],['V','H','LFBGA100','8BCDE'],
  ['V','I','UFBGA100','B'],['Z','T','LQFP144','CDEFG'],['Z','H','LFBGA144','CDEFG']
];
const list=[],index=new Map();
for(const [pins,form,pkg,codes] of packages)for(const code of codes){
  const ref='STM32F103'+pins+code+form+'x';
  const [flashKiB,ramKiB,group,id,pageKiB]=densities[code];
  const macro='STM32F103x'+group,stem=macro.toLowerCase();
  const flashSize=flashKiB*1024,ramSize=ramKiB*1024;
  const flashBase=0x08000000,ramBase=0x20000000;
  const banks=flashKiB>512?[512,flashKiB-512]:[flashKiB];
  const d=Object.freeze({ref,part:ref,family:'STM32F1',pkg,macro,id,flashKiB,ramKiB,pageKiB,
    header:stem+'.h',startup:'startup_'+stem+'.s',linker:ref+'_FLASH.ld',
    flashBase,ramBase,flashSize,ramSize,flashEnd:flashBase+flashSize,ramEnd:ramBase+ramSize,
    pageSize:pageKiB*1024,banks:Object.freeze(banks),cpu:'cortex-m3'});
  index.set(ref,d);list.push(d);
}
Object.freeze(list);
function get(part){
  const bad=()=>{throw Error('不支持的 STM32 器件 '+String(part)+'，请核对芯片丝印、封装与容量。');};
  if(typeof part!=='string'||!/^STM32F103[A-Z][A-Z0-9][A-Z][67x]$/i.test(part))bad();
  const d=index.get(part.slice(0,-1).toUpperCase()+'x');
  if(!d)bad();
  return /x$/i.test(part)?d:Object.freeze({...d,part:part.toUpperCase()});
}
function candidates(value){
  const key=value.toUpperCase();
  return list.filter(d=>{
    const ref=d.ref.toUpperCase();
    if(key===ref||key===ref.slice(0,-1)+'6'||key===ref.slice(0,-1)+'7')return true;
    const group=key.match(/^STM32F103([A-Z])\(([A-Z0-9-]+)\)([A-Z])X$/);
    return !!group&&ref[9]===group[1]&&ref[11]===group[3]&&group[2].split('-').includes(ref[10]);
  });
}
function resolveIoc(fields,selected){
  let choices=list,exact,found=false;
  for(const key of ['Mcu.CPN','Mcu.UserName','Mcu.Name']){
    const value=fields.get(key)?.trim();
    if(!value)continue;
    found=true;
    const matches=candidates(value);
    if(!matches.length)throw Error(key+' 中的型号不支持，请核对 '+value);
    choices=choices.filter(x=>matches.includes(x));
    if(!choices.length)throw Error('CubeMX 型号冲突，请核对 '+key+' = '+value);
    if(/[67]$/.test(value)){
      if(exact&&exact!==value.toUpperCase())throw Error('CubeMX 订货号冲突。');
      exact=value.toUpperCase();
    }
  }
  if(!found)throw Error('CubeMX 缺少芯片型号。');
  const pkg=fields.get('Mcu.Package')?.trim();
  if(pkg)choices=choices.filter(d=>d.pkg===pkg);
  if(!choices.length)throw Error('CubeMX 封装与型号不匹配。');
  if(selected){
    const d=get(selected);
    if(!choices.some(x=>x.ref===d.ref)||exact&&exact!==d.part)
      throw Error('工程与 CubeMX 目标不匹配，请重新导入。');
    return {device:d};
  }
  return choices.length===1?{device:exact?get(exact):choices[0],confirm:!exact}:{choices};
}
module.exports={list,get,resolveIoc};
