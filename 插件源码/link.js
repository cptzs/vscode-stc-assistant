'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {execFile}=require('node:child_process');
const {sha}=require('./distribution');
const expected='f0fc44f9d373c3ba1169280913c8b58c601f7f4b6314c1fb8df52b0f0394fd9b';
const ids={F874:'STC32F12K54',F7E3:'STC32G12K128',F8D1:'STC32G144K246'};
const names={
  'handshake':'Link1D 已连接，目标芯片未响应 SWD 握手。检查供电、共地、所选 SWD 引脚和冷启动。普通 ISP 写入后需经串口重新启用 SWD。',
  'timeout':'Link1D 响应超时，请检查 USB 和目标供电。',
  'link-busy':'设备被占用，请先关闭其他调试会话。',
  'no-link1d':'没有找到 STC-USB-Link1D 的 HID 接口（34BF:1005）。请确认 USB 连接。',
  'multiple-link1d':'检测到多个 Link1D，请只连接待测的一个。',
  'register-restore-failed':'临时寄存器恢复失败，请停止调试并检查目标板。',
  'disconnect-or-run-state':'无法确认 CPU 状态或断开结果，请检查目标板状态。',
  'identification':'无法可靠读取型号，请检查目标供电、P3.0 / P3.1、共地和仿真设置。'
};
async function probe(khz=600,part){
  require('./flash').assertAccessible(part,'swd');
  if(![600,1000,300,100].includes(khz))throw Error('不支持的 SWD 速度。');
  const exe=path.join(__dirname,'Link1D.exe');
  if(sha(await fs.readFile(exe))!==expected)throw Error('Link1D 检测程序校验失败。');
  const {error,text}=await new Promise(resolve=>{
    execFile(exe,['--identify',String(khz)],{windowsHide:true,shell:false,cwd:__dirname,
      timeout:90000,maxBuffer:32768,encoding:'utf8'},(error,stdout)=>resolve({error,text:stdout}));
  });
  const events=text.trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)),end=events.at(-1);
  const clean=events.find(e=>e.event==='cleanup');
  if(error||end?.event!=='identified'){
    const reason=events.find(e=>e.event==='request-error')?.reason||end?.reason||error?.code;
    const extra=end?.reason&&end.reason!==reason&&end.reason!=='identification'?' '+(names[end.reason]||end.reason):'';
    throw Object.assign(Error('['+String(reason||'error')+'] '+(names[reason]||'检测未完成，请核对设备状态。')+extra),{reason});
  }
  if(!clean?.cpu||!clean?.clock||!clean?.xfr||!clean?.disconnected||end.flashWritten!==false||
     events[0]?.id!=='34BF:1005'||events.find(e=>e.event==='connected')?.requestedKHz!==khz||
     !/^[0-9A-F]{4}$/.test(end.id)||end.id!==end.repeat||ids[end.id]!==end.model)
    throw Error('型号未收录或读回检查未通过。ID '+end.id);
  return end;
}
async function linkList(){
  const exe=path.join(__dirname,'Link1D.exe');
  if(sha(await fs.readFile(exe))!==expected)throw Error('Link1D 校验失败。');
  try{
    const {stdout}=await require("node:util").promisify(execFile)(exe,['--list'],{cwd:__dirname,windowsHide:true,timeout:5000});
    const events=stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s));
    return {available:events.some(e=>e.event==='link'&&e.id==='34BF:1005'),target:'link1d'};
  }catch(e){
    let reason;
    try{reason=JSON.parse(e.stdout.trim()).reason;}catch{}
    return {available:false,reason:reason||e.message};
  }
}
module.exports={linkList,probe,expected,names};
