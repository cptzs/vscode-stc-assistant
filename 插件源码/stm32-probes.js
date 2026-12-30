'use strict';
const path=require('node:path');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const stId=/^STLINK-(3748|374B)-/i;
const stType=pid=>pid==='374B'?'ST-LINK/V2-1':'ST-LINK/V2';
const safe=/^[\w.-]{1,120}$/;
const identity=serial=>!serial?{type:'SWD',usbSerial:''}:stId.test(serial)?
  {type:stType(serial.slice(7,11).toUpperCase()),usbSerial:serial.slice(12)}:{type:'CMSIS-DAP',usbSerial:serial};

// Only parent USB instances provide serials. Interface rows identify composite DAPs.
// The persisted selector is also the CLI target prefix and the probe lock key.
function parse(rows){
  const devices=rows.map(({id,name})=>{
    const m=/^USB\\VID_([\da-f]{4})&PID_([\da-f]{4})(&MI_[\da-f]{2})?\\(.+)$/i.exec(id);
    return m&&{vid:m[1].toUpperCase(),pid:m[2].toUpperCase(),mi:m[3],sn:m[4],name};
  }).filter(Boolean);
  const probes=[];
  for(const {vid,pid,mi,sn,name} of devices){
    if(mi)continue;
    const st=vid==='0483'&&['3748','374B'].includes(pid);
    const dap=devices.find(d=>d.vid===vid&&d.pid===pid&&/CMSIS[- ]?DAP|DAPLink/i.test(d.name));
    if(!st&&!dap&&vid+pid!=='0D280204')continue;
    const serial=st?'STLINK-'+pid+'-'+sn:sn;
    const type=st?stType(pid):'CMSIS-DAP';
    if(!safe.test(serial)||!st&&stId.test(sn)){
      probes.push({type,vid,pid,name:type,serial:'',problem:'无法可靠识别 '+type+' 的 USB 序列号，请检查驱动和探针固件。'});
      continue;
    }
    probes.push({vid,pid,type,serial,usbSerial:sn,target:serial,name:st?type:dap?.name||name});
  }
  for(const p of probes)if(p.serial&&probes.some(q=>q!==p&&q.serial.toUpperCase()===p.serial.toUpperCase())){
    p.problem='检测到重复的探针序列号，请仅保留一支同号探针。';
    delete p.target;
  }
  return probes;
}
function csv(text){
  const rows=[];
  for(const line of text.split(/\r?\n/)){
    const m=/^"([^"]+)","((?:""|[^"])*)"/.exec(line);
    if(m)rows.push({id:m[1],name:m[2].replaceAll('""','"')});
  }
  return parse(rows);
}
async function enumerate(execute=exec){
  const system=path.join(process.env.SystemRoot||'C:\\Windows','System32');
  const run=(exe,args,timeout)=>execute(path.join(system,exe),args,{windowsHide:true,timeout,maxBuffer:2**21,encoding:'utf8'});
  const res=await run('pnputil.exe',['/enum-devices','/connected','/bus','USB','/format','csv'],5000).catch(()=>null);
  const probes=csv(res?.stdout||'');
  // A valid USB inventory without a matching device is conclusive.
  // Fall back for unsupported pnputil versions or unreadable CSV only.
  if(probes.length||/^"USB\\[^"]+","/im.test(res?.stdout||''))return probes;
  const ps='[Console]::OutputEncoding=[Text.UTF8Encoding]::new()\n'+
    'Get-CimInstance Win32_PnPEntity -Filter "Present=True" -ErrorAction Stop | '+
    'Where-Object { $_.DeviceID -like "USB\\VID_*" } | '+
    'ForEach-Object { @{id=$_.DeviceID;name=$_.Name} | ConvertTo-Json -Compress }';
  const {stdout}=await run('WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],30000);
  return parse(stdout.trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)));
}
function choose(list,serial){
  const matches=list.filter(x=>!serial||x.serial.toLowerCase()===serial.toLowerCase());
  if(serial&&matches.length>1)throw Error('检测到重复的探针序列号，请仅保留一支同号探针。');
  if(matches.length!==1)throw Error(matches.length?'检测到多个 SWD 探针，请按类型和序列号选择。':
    '找不到指定的 SWD 探针，请检查 CMSIS-DAP 或 ST-LINK/V2 的 USB 连接并刷新。');
  if(matches[0].problem)throw Error(matches[0].problem);
  return matches[0];
}
function adapter(probe){
  const {vid,pid,serial}=probe;
  if(!safe.test(serial)||![vid,pid].every(x=>/^[\da-f]{4}$/i.test(x)))throw Error('无效的探针标识。');
  const st=stId.exec(serial)?.[1].toUpperCase();
  const usb=(vid+pid).toUpperCase();
  if(st ? usb!=='0483'+st : ['04833748','0483374B'].includes(usb))throw Error('探针类型与 USB 标识不符。');
  if(!st)return ['source [find interface/cmsis-dap.cfg]','cmsis-dap vid_pid 0x'+vid+' 0x'+pid,
    'adapter serial '+serial,'transport select swd'];
  const {usbSerial}=identity(serial);
  if(!safe.test(usbSerial)||usbSerial!==probe.usbSerial)throw Error('ST-LINK/V2 序列号不匹配。');
  return ['source [find interface/stlink.cfg]','if {[adapter name] ne "st-link"} {error NATIVE_STLINK_REQUIRED}',
    'st-link vid_pid 0x0483 0x'+st.toLowerCase(),'adapter serial '+usbSerial,'transport select swd'];
}
module.exports={parse,csv,enumerate,choose,identity,adapter};
