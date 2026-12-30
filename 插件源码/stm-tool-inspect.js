'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const tools={gcc:'arm-none-eabi-gcc',ninja:'ninja',cmake:'cmake',firmware:'STM32CubeF1',openocd:'openocd'};
async function find(tool,custom){
  const name=tool+(process.platform==='win32'?'.exe':'');
  const paths=(process.env.PATH||'').split(path.delimiter).filter(p=>path.isAbsolute(p));
  for(const exe of custom?[custom]:paths.map(p=>path.join(p,name)))
    if(path.isAbsolute(exe)&&(await fs.stat(exe).catch(()=>null))?.isFile())return exe;
  return null;
}
async function inspect(opt={}){
  const arm=await require('./stm32-build').tools(opt,true).catch(()=>({}));
  return Promise.all(Object.entries(tools).map(async([key,title])=>{
    let file=arm[key];
    if(key==='firmware'){
      const folder=await require('./stm32-project').firmware(opt.firmware,'STM32F103RCT6').catch(()=>null);
      if(folder&&(await fs.stat(path.join(folder,'Drivers','CMSIS','Device','ST','STM32F1xx')).catch(()=>null))?.isDirectory())file=folder;
    }else if(!file)file=await find(title,opt[key]);
    return {key,title,group:key==='openocd'?'shared':'arm',path:file};
  }));
}
module.exports={tools,inspect,find};
