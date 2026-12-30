'use strict';
// Structure only. Keep the real project planners and file checks active without
// depending on a user's CubeF1 repository. Real builds use --compile separately.
const {join}=require('node:path'),{write}=require('../stm32-project');
module.exports=async function cmsisFixture(root){
  const pack=join(root,'F1 fixture'),cmsis=join(pack,'Drivers/CMSIS');
  const device=join(cmsis,'Device/ST/STM32F1xx'),templates=join(device,'Source/Templates');
  await write(join(cmsis,'Include/core_cm3.h'),'/* fixture */\n');
  await write(join(templates,'system_stm32f1xx.c'),'/* fixture */\n');
  for(const header of ['stm32f1xx.h','system_stm32f1xx.h'])
    await write(join(device,'Include',header),'/* fixture */\n');
  for(const [group,part] of [['xe','STM32F103RCT6'],['xb','STM32F103C8T6']]){
    const marker='/* '+part+' */\n';
    await write(join(device,'Include','stm32f103'+group+'.h'),marker);
    await write(join(templates,'gcc','startup_stm32f103'+group+'.s'),marker);
  }
  return pack;
};
