'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const arm=require('./arm-inputs'),swd=require('./stm32-swd'),fw=require('./stm32-firmware');
function controller(platform){
  if(platform==='stm32')return require('./arm-control').controller;
  throw Error('不支持的 STM 调试平台。');
}
async function open(o,io){
  if(o.platform!=='stm32')throw Error('无效的 STM32 调试配置。');
  const {part,artifact,elf,bin,settings,gdb,archiveDir,entry,openocd,flashLimit,fullConfirmed}=o;
  const {log,step}=io;
  const fresh=arm.fromSnapshot(artifact);
  await fresh();
  const image=await fs.readFile(bin);
  await fresh();
  const server=await swd.operate('debug',settings,{image,openocd,step,fullConfirmed,entry,part,flashLimit,
    archive:fw.forPart(part).store(archiveDir),log(line){
      log(line);
      if(line==='MCU_PROGRAM')step('写入片内 Flash',97);
      if(line==='MCU_VERIFIED')step('读回校验',99);
    }});
  try{
    step('连接 Arm GDB',100);
    let program=elf;
    if(/[^\x00-\x7f]/.test(elf)){
      program=path.join(server.cwd,'firmware.elf');
      await fs.copyFile(elf,program);
    }
    await fresh();
    const {probe,hardware}=server;
    log(probe.serial+' · '+hardware.clock+' · '+hardware.dp);
    return {device:{...server,image},image,gdb,elf:program,live:!!server.tracePort,fresh,summary:{probe,hardware}};
  }catch(e){await server.stop();throw e;}
}
module.exports={open,controller};
