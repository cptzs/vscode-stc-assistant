'use strict';
const hw=require('./hardware'),flash=require('./flash'),layout=require('./layout');
const {sha}=require('./distribution');
const fingerprint=(dir,c)=>sha(JSON.stringify([dir,c]));
const supported=(target,method,hz)=>!flash.writeBlock(target,method)&&hw.limit(target).hz.includes(hz)&&
  (method==='uart'||method==='usb'&&hw.usbFrequency(hz));
function form(dir,c,devices){
  const p=hw.limit(c.target);
  const serial=c.method==='uart',swd=c.method==='swd';
  const methods=flash.writableMethods(c.target);
  const pick=serial?(devices?.ports||[]).map(d=>[d.port,d.port+' · '+(d.type||d.name)]):
    swd?layout.speeds.map(n=>[n,n+' kHz']):(devices?.hid||[]).map((d,i)=>[d.path,(i+1)+' · '+d.name]);
  const value=serial?c.port:swd?c.swdKHz:c.usbPath;
  if(!swd){
    if(value&&!pick.some(([k])=>k===value))pick.push([value,serial?value+' · 未连接':'指定设备未连接']);
    pick.unshift(['',serial?'请选择串口':'自动匹配唯一设备']);
  }
  return {ispUnavailable:swd?undefined:devices?.ispUnavailable,token:fingerprint(dir,c),method:c.method,methods,link:serial?'port':swd?'swdKHz':'usbPath',pick,value,
    writeBlock:flash.writeBlock(c.target,c.method),accessBlock:flash.accessBlock(c.target,c.method),
    usbBlock:flash.writeBlock(c.target,'usb'),swdBlock:flash.accessBlock(c.target,'swd'),
    ircHz:c.ircHz,resetPin:c.resetPin,eepromKiB:c.eepromKiB,step:p.step/1024,total:p.rom/1024,
    hz:p.hz.map(n=>[n,n/1e6+' MHz',!supported(c.target,c.method,n)])};
}
function changed(dir,c,m,devices){
  if(m.token!==fingerprint(dir,c))throw Error('工程或下载设置已变化，请刷新后再操作。');
  const q=form(dir,c,devices),k=m.field,x=m.value;
  if(q.accessBlock)throw Error(q.accessBlock);
  if(!['method',q.link,'ircHz','resetPin','eepromKiB'].includes(k))throw Error('该参数不可在当前模式设置。');
  flash.assertWritable(c.target,k==='method'?x:c.method);
  if(k==='method'&&!q.methods.includes(x)||k===q.link&&!q.pick.some(([v])=>x===v))
    throw Error('接口或设备已变化，请刷新。');
  if(k!=='method'&&k!==q.link&&c.method==='swd')throw Error('SWD 只写程序区。');
  const next={...c,[k]:x};
  let note='';
  if(k==='method'&&x==='usb'&&c.ircHz&&!hw.usbFrequency(c.ircHz)){
    next.ircHz=0;note='原主频档位不支持 USB，已改为沿用。请核对芯片频率。';
  }
  if(k==='method'&&x==='swd'&&hw.explicit(c))note='已取消 ISP 写入选项，保留 EEPROM 保护范围。';
  return {next,note};
}
module.exports={form,changed,fingerprint,supported};
