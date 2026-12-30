'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const project=require('./stm32-project');
async function info(dir,{metadataOnly=false}={}){
  const raw=JSON.parse((await fs.readFile(path.join(dir,'mcu.json'),'utf8')).replace(/^\uFEFF/,''));
  if(raw?.platform!=='stm32')throw Error('mcu.json 缺少有效的 STM 平台标识。');
  const m=await (metadataOnly?project.metadata(dir):project.read(dir));
  return {name:m.name,part:m.part,platform:m.platform,framework:m.framework,
    main:m.main,profile:m.build.profile,owner:m.build?.owner};
}
module.exports={info};
