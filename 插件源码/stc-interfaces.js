'use strict';
// Transport availability is independent of the memory layout used for builds,
// source maps, archive inspection and offline protocol tests.
function accessBlock(target,method,nextMode){
  if(target!=='STC32G12K128')return '';
  const paused=m=>m==='usb'||m==='swd'||(typeof m==='string'&&/^swd[0-3]$/.test(m));
  return paused(method)||paused(nextMode)?
    'STC32G12K128 的 SWD 和 USB ISP 已暂停。请在下载模式中选择串口 ISP 和目标串口。':'';
}
module.exports={accessBlock};
