'use strict';
const f=require('./flash');
const hex4=n=>n.toString(16).toUpperCase().padStart(4,'0');
const safe=s=>String(s||'').replace(/\$\(/g,'(').trim();
function parse(text){
  const ports=[],hid=[],seen=new Set();
  const rows=text.trim().split(/\r?\n/);
  if(rows.pop()!=='STC_END')throw Error('设备列表不完整，请刷新。');
  for(const row of rows){
    const [kind,id,display,driver,v,p,b]=row.split('\t');
    if(kind==='STC_PORT'&&/^COM[1-9]\d{0,3}$/i.test(id)){
      const port=id.toUpperCase();
      if(seen.has(port))continue;
      seen.add(port);
      const bluetooth=b==='1',vid=Number(v),pid=Number(p);
      const type=bluetooth?'蓝牙串口':vid===0x34bf&&pid===0x1005?'Link1D 串口':vid?'USB 转串口':'串口';
      const usb=vid?'VID '+hex4(vid)+'  PID '+hex4(pid):'';
      const name=safe((bluetooth?driver:display)||driver||port).replace(/\s*\(COM\d+\)$/i,'');
      const signature=[type,vid,pid,name].join('|');
      ports.push({port,name,type,usb,bluetooth,vid,pid,signature});
    }
    if(kind==='STC_HID'&&/^\\\\\?\\hid#vid_34bf&pid_1001/i.test(id))
      hid.push({path:id,name:safe(display)||'STC USB Writer'});
  }
  const weight=x=>x.bluetooth?3:x.vid===0x34bf?0:x.vid?1:2;
  ports.sort((a,b)=>weight(a)-weight(b)||Number(a.port.slice(3))-Number(b.port.slice(3)));
  return {ports,hid};
}
const isp=require('./isp-state'),system=require('./system-ports');
let reading;
async function enumerate(step){
  step?.signal?.throwIfAborted();
  if(!isp.notice()){
    try{
      const text=await f.invoke(['list'],undefined,undefined,undefined,step);
      isp.check();
      return parse(text);
    }catch(e){
      if(e.code!=='STC_ISP_UNAVAILABLE')throw e;
    }
  }
  step?.signal?.throwIfAborted();
  const note=isp.notice();
  let ports=[],error='';
  try{ports=await system.list();}
  catch{error=' 未能读取 Windows 串口列表。';}
  step?.signal?.throwIfAborted();
  return {ports,hid:[],ispUnavailable:note+error};
}
async function scan(step){
  // Share only simultaneous UI reads. Programming always checks the device afresh.
  if(step)return enumerate(step);
  if(!reading)reading=enumerate().finally(()=>{reading=undefined;});
  return reading;
}
async function forWrite(step){
  isp.check();
  const devices=await scan(step);
  isp.check();
  if(devices.ispUnavailable)throw Error(devices.ispUnavailable);
  return devices;
}
function choices(list,current,usb=false){
  return usb?list.hid.map((h,i)=>({label:'$(plug) '+h.name,description:'USB Writer '+(i+1)+(h.path===current?'  ·  当前':''),detail:h.path,value:h.path})):
    list.ports.map(d=>({label:'$(plug) '+d.port+'   '+d.name,description:d.type+(d.port===current?'  ·  当前':''),
      detail:d.bluetooth?'蓝牙虚拟端口，请核对设备后选择':d.usb||'Windows 已连接端口',value:d.port,device:d}));
}
async function list(out,step){
  step('正在枚举串口和 USB ISP 设备');
  const devices=await scan(step);
  step.check();
  out.summary('串口 '+(devices.ports.map(p=>p.port).join('、')||'无')+(devices.ispUnavailable?' · ISP 不可用':' · USB ISP '+devices.hid.length+' 个'));
  if(devices.ispUnavailable)out.appendLine(devices.ispUnavailable);
  out.appendLine('\n已连接的串口  '+devices.ports.length+' 个');
  for(const p of devices.ports)out.appendLine([p.port,p.type,p.name,p.usb].filter(Boolean).join('    '));
  if(!devices.ispUnavailable)out.appendLine('USB ISP 设备  '+devices.hid.length+' 个');
  for(const h of devices.hid)out.appendLine(h.name+'    '+h.path);
  out.appendLine('列表仅用于选择。设备是否能通信需在实际下载时验证。');
  return devices;
}
module.exports={parse,scan,forWrite,choices,list};
