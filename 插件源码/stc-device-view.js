'use strict';
const swd=require('./swd'),{profile,addr}=require('./layout'),{probe}=require('./link');
const {scan}=require('./ports'),flash=require('./flash');
function allowProbe(target){
  const reason=flash.accessBlock(target,'swd');
  if(reason)throw Error(reason);
}
async function inspect(out,step,target,khz){
  allowProbe(target);
  const r=await swd.inspect(target,khz,step),p=profile(target);
  const h=n=>'0x'+n.toString(16).toUpperCase().padStart(2,'0');
  const pin=r.rstCfg&16?'低电平复位':'普通 I/O';
  out.show(true);
  for(const text of [
    target+'  ·  '+r.id+'  ·  SWD 入口快照  ·  未写入 Flash 或选项',
    '允许扇区  '+addr(r.begin)+' 至 '+addr(r.end-1)+'  ·  CHIPID26 = '+h(r.partition),
    '按型号编码推算分区预留 '+(p.rom-r.limit)+' B。'+(p.low?'另排除最后一个扇区。':'')+'请核对实板设置。',
    'CLKSEL = '+h(r.clkSel)+'  CLKDIV = '+h(r.clkDiv)+'  IRCBAND = '+h(r.ircBand)+'  IRTRIM = '+h(r.irTrim),
    'IAP 写时序  '+(r.timing?'匹配 '+r.timing:r.temporaryMHz===35?'写入前自动以 100 kHz SWD 验证临时 35 MHz 档及恢复':
      r.temporaryMHz===24?'当前未匹配，需用 100 kHz SWD 验证临时 24 MHz 档及恢复':'未匹配，禁止擦写')+'，未实测频率。',
    'P5.4  '+pin+'  ·  RSTCFG = '+h(r.rstCfg),
    '以上仅反映连接时状态。写入上电选项请使用 ISP。'
  ])out.appendLine(text);
  out.summary?.(target+'  ·  '+r.id+'  ·  P5.4 '+pin);
  const {uid,...result}=r;return result;
}
async function show(out,step,khz,target){
  allowProbe(target);
  if(!require('./layout').speeds.includes(khz))throw Error('不支持的 SWD 速度。');
  step('正在用 Link1D 读取两次型号');
  const result=await probe(khz,target);
  step.check?.();
  const desc=result.model+'  ·  0x'+result.id+'  ·  '+khz+' kHz';
  out.appendLine('Link1D  '+desc+'  PC 0x'+result.pc+'  两次读数一致。已恢复临时设置并断开，未写入 Flash。');
  out.summary?.(desc+'，已断开。未更改工程型号。');
  return result;
}
async function list(out,step,target){
  const serialOnly=!!flash.accessBlock(target,'usb');
  step(serialOnly?'正在枚举串口':'正在枚举串口和 USB ISP 设备');
  const devices=await scan(step,target);
  step.check();
  out.summary('串口 '+(devices.ports.map(p=>p.port).join('、')||'无')+(devices.ispUnavailable?' · ISP 不可用':serialOnly?'':' · USB ISP '+devices.hid.length+' 个'));
  if(devices.ispUnavailable)out.appendLine(devices.ispUnavailable);
  out.appendLine('\n已连接的串口  '+devices.ports.length+' 个');
  for(const p of devices.ports)out.appendLine([p.port,p.type,p.name,p.usb].filter(Boolean).join('    '));
  if(!serialOnly&&!devices.ispUnavailable){
    out.appendLine('USB ISP 设备  '+devices.hid.length+' 个');
    for(const h of devices.hid)out.appendLine(h.name+'    '+h.path);
  }
  out.appendLine('列表仅用于选择。设备是否能通信需在实际下载时验证。');
  return devices;
}
module.exports={show,inspect,list};
