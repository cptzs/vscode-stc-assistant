'use strict';
const {features,controller,expression}=require('./arm-control');
const {hash,request,host,reject,open:launch}=require('./cli-host');
const open=config=>launch(__filename,config);
const fs=require('node:fs/promises'),swd=require('./stm32-swd');
async function attach(config){
    const image=await fs.readFile(config.bin);
    if(hash(image)!==config.sha256||hash(await fs.readFile(config.elf))!==config.elfHash)reject('STALE','调试文件已改变。');
    const server=await swd.operate('attach',{serial:config.serial,events:config.live,program:false,verify:true,run:false},
      {image,part:config.part,expectedUid:config.uid,mode:config.mode,openocd:config.openocd});
    return {...server,image,async fresh(){
      if(await require('./arm-inputs').inputs(config.inputs)!==config.digest||
        hash(await fs.readFile(config.elf))!==config.elfHash||hash(await fs.readFile(config.bin))!==config.sha256)
        reject('STALE','源码或固件已变化，请结束原会话并重新编译。',4);
    }};
}
if(require.main===module&&process.send)process.once('message',config=>host(config,attach,controller));
module.exports={features,open,request,expression,controller};
