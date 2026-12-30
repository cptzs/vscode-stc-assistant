'use strict';
// STM32CubeF1 startup_stm32f103x{6,b,e,g}.s. Array indices are hardware IRQ numbers.
const {fail,hex}=require('./debug-inspect');
const base=('WWDG PVD TAMPER RTC FLASH RCC EXTI0 EXTI1 EXTI2 EXTI3 EXTI4 DMA1_Channel1 DMA1_Channel2 DMA1_Channel3 '+
  'DMA1_Channel4 DMA1_Channel5 DMA1_Channel6 DMA1_Channel7 ADC1_2 USB_HP_CAN1_TX USB_LP_CAN1_RX0 CAN1_RX1 CAN1_SCE EXTI9_5 '+
  'TIM1_BRK TIM1_UP TIM1_TRG_COM TIM1_CC TIM2 TIM3 TIM4 I2C1_EV I2C1_ER I2C2_EV I2C2_ER SPI1 SPI2 USART1 USART2 USART3 EXTI15_10 RTC_Alarm USBWakeUp').split(' ');
const high='TIM8_BRK TIM8_UP TIM8_TRG_COM TIM8_CC ADC3 FSMC SDIO TIM5 SPI3 UART4 UART5 TIM6 TIM7 DMA2_Channel1 DMA2_Channel2 DMA2_Channel3 DMA2_Channel4_5'.split(' ');
function handlers(device){
  const names=base.slice(),group=device.macro.slice(-1);
  if(group==='6')for(const i of [30,33,34,36,39])names[i]=null;
  if(group==='E'||group==='G')names.push(...high);
  if(group==='G')for(const [i,n] of [[24,9],[25,10],[26,11],[43,12],[44,13],[45,14]])names[i]+='_TIM'+n;
  return names.map(name=>name&&name+'_IRQHandler');
}
async function snapshot(d,read){
  const names=handlers(d),words=Math.ceil(names.length/32);
  const scb=await read(0xe000ed04,8),active=scb.readUInt32LE()&511,vtor=scb.readUInt32LE(4);
  const start=vtor||d.flashBase,bytes=(16+names.length)*4;
  if(start%128||!((start>=d.flashBase&&start+bytes<=d.flashEnd)||(start>=d.ramBase&&start+bytes<=d.ramEnd)))
    fail('VECTOR','VTOR 未指向可核对的片内向量表。',8);
  const table=await read(start,bytes);
  if(!vtor&&!(await read(0,bytes)).equals(table))
    fail('VECTOR','零地址启动映射与主 Flash 不一致，不能确认活动向量表。',8);
  const flags=[];
  for(const a of [0xe000e100,0xe000e200,0xe000e300])flags.push(await read(a,words*4));
  const priorities=await read(0xe000e400,Math.ceil(names.length/4)*4);
  const entries=Array.from({length:bytes/4},(_,i)=>table.readUInt32LE(i*4));
  const interrupts=[];
  for(const [irq,handler] of names.entries()){
    if(!handler)continue;
    const vector=irq+16,value=entries[vector],address=value&0xfffffffe;
    const [enabled,pending,isActive]=flags.map(buf=>!!(buf[irq>>3]&(1<<(irq&7))));
    const shared=entries.some((v,i)=>i>0&&i!==vector&&v===value);
    const valid=!!(value&1)&&address>=d.flashBase&&address+2<=d.flashEnd;
    interrupts.push({irq,vector,handler,enabled,pending,active:isActive,priority:priorities[irq]>>>4,
      address:hex(address>>>0),shared,valid});
  }
  return {vtor:hex(vtor),table:hex(start),active,interrupts};
}
async function resolve(d,read,send,handler){
  if(!handlers(d).includes(handler)||typeof handler!=='string')fail('ARGUMENT','请使用 irq list 中的外部中断处理函数名。');
  const snap=await snapshot(d,read),row=snap.interrupts.find(r=>r.handler===handler);
  if(!row.valid||row.shared)fail('VECTOR','向量无效或与其他入口共用处理地址，无法单独识别该中断。',3);
  const symbol=(await send('-data-evaluate-expression "&'+handler+'"')).value;
  const ptr=/\b0x[\da-f]{1,8}\b/i.exec(symbol);
  if(!ptr||(+ptr[0]&0xfffffffe)!==Number(row.address))fail('VECTOR','处理函数符号与当前向量表不匹配。',8);
  return {...row,vtor:snap.vtor};
}
module.exports={handlers,snapshot,resolve};
