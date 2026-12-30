'use strict';
const fs=require('node:fs/promises'),flash=require('./flash'),hw=require('./hardware'),layout=require('./layout');
const {sha}=require('./distribution');
const pins=['P3.0 / P3.1','P3.6 / P3.7','P1.6 / P1.7','P4.3 / P4.4'];
const usbGuide='断电后接 MCU 原生 USB 数据口，按板卡说明拉低 P3.2 再上电，刷新查找 USB Writer。';
const swdGuide=i=>'断电后将 Link1D 接至 '+pins[i]+' 并共地，重新上电后点「读取硬件参数」验证。';
// The UART link is used once to write a single target mode. Never infer a
// chip's boot state from the selected project method or persist the request.
function plan(c,choice,saved=c){
  if(!layout.supported(c.target)||c.method!=='uart'||saved.target!==c.target)
    throw Error('只可通过串口为三款 STC32 修改下载模式。');
  const method=choice?.mode,swd=method==='swd',usb=method==='usb';
  if(!['uart','usb','swd'].includes(method)||!Object.hasOwn(choice,'mode')||
    Object.keys(choice).some(k=>k!=='mode'&&!(swd&&k==='pins')))
    throw Error('请只选择一种下载模式。');
  flash.assertWritable(c.target,c.method,method);
  const i=choice.pins;
  if(swd&&(!Number.isInteger(i)||i<0||i>=pins.length))throw Error('请核对 SWD 引脚组。');
  const mode=swd?'swd'+i:method;
  const name=swd?'SWD':usb?'USB ISP':'串口 ISP';
  const summary='写入后使用 '+name+(swd?'  ·  '+pins[i]+'，不启用 USB ISP':usb?'，退出 SWD 仿真':'，关闭 USB ISP 和 SWD 仿真');
  const next=(swd?swdGuide(i):usb?usbGuide:'重新上电后通过串口 ISP 下载。')+
    (usb&&!hw.usbFrequency(c.ircHz)?'本次串口可设置此频率。以后使用 USB 下载需选择 USB 支持的主频。':'');
  const after={...saved,method,ircHz:0,eepromKiB:0,resetPin:'keep',usbPath:''};
  if(method==='uart')Object.assign(after,{port:c.port,baud:c.baud});
  if(swd)after.swdReserveKiB=Math.max(saved.swdReserveKiB||0,c.eepromKiB);
  flash.validate(after,c.target,true);
  if(swd)layout.bounds(c.target,after.swdReserveKiB*1024);
  return {mode,name,summary,next,after};
}
function validated(target,draft,init=false){
  if(!draft||draft.target!==target||init&&draft.method!=='uart')throw Error('工程型号或串口设置已变化。');
  const c={...flash.defaults(target),...draft};
  if(init)Object.assign(c,{ircHz:0,eepromKiB:0,resetPin:'keep'});
  if(c.method==='swd'){
    hw.verify(c);
    c.swdReserveKiB=Math.max(c.swdReserveKiB,c.eepromKiB);
    Object.assign(c,{ircHz:0,eepromKiB:0,resetPin:'keep'});
  }
  flash.validate(c,target,true);
  if(c.method==='swd')layout.bounds(target,c.swdReserveKiB*1024);
  return c;
}
async function fingerprint(dest){
  const st=await fs.lstat(dest).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!st)return '';
  if(!st.isFile()||st.nlink!==1||st.size>8192)throw Error('下载设置需为不超过 8 KiB 的普通文件。');
  return sha(await fs.readFile(dest));
}

const {fields}=require('./operation-plan');
function catalog(part){
  const p=hw.limit(part),step=p.step/1024,max=p.rom/1024-step;
  const interfaces={};
  for(const method of flash.methods(part)){
    const reason=flash.writeBlock(part,method),isp=method!=='swd'&&!reason;
    interfaces[method]={ircHz:isp?p.hz.filter(n=>method==='uart'||hw.usbFrequency(n)):[],
      ...(reason?{readOnly:true,reason}:{}),
      eepromKiB:isp?{min:step,max,step,values:Array.from({length:max/step},(_,i)=>(i+1)*step)}:null,
      resetPin:isp?Object.keys(hw.kind):[],mode:method==='uart'&&layout.supported(part)?flash.writableMethods(part):[],
      ...(method==='swd'?{pins,speedsKHz:layout.speeds}:{})};
  }
  return {part,interfaces,flashBytes:p.rom,keep:{ircHz:0,eepromKiB:0,resetPin:'keep'},
    note:'0 表示沿用。仅可选列出的 IRC 启动频率。分区还要容纳当前 HEX。初始化模式只能通过串口单独设置。'};
}
function prepare(saved,method,port,changes,hex){
  const t=saved.target;
  if(!['uart','usb'].includes(method)||!changes||Object.getPrototypeOf(changes)!==Object.prototype)
    throw Error('请选择 ISP 接口并提供硬件选项对象。');
  flash.assertWritable(t,method);
  const init=Object.hasOwn(changes,'mode');
  const c={...saved,method,port:method==='uart'?port:'',usbPath:method==='usb'?saved.usbPath:'',
    resetPin:'keep',ircHz:0,eepromKiB:0};
  let route;
  if(init){
    route=plan(c,changes,saved);
  }else{
    if(!Object.keys(changes).length||Object.keys(changes).some(k=>!['ircHz','eepromKiB','resetPin'].includes(k)))
      throw Error('仅支持 ircHz、eepromKiB 和 resetPin。切换模式须单独操作。');
    Object.assign(c,changes);
    if(!hw.explicit(c))throw Error('没有要修改的选项。');
  }
  const endExclusive=flash.preflight(hex,c,t);
  return {config:c,changes,route,endExclusive,program:true,coldStart:method==='uart',
    warning:'将覆盖程序。重分区可能丢失 EEPROM 数据。'+(route?'成功后同步工程下载模式。'+route.next:'普通 ISP 可能退出仿真。未指定项沿用芯片值，工程下载配置不变。')};
}
function fromIsp(part,method,text){
  const rows=[...text.matchAll(/^STC_STATUS_V1 (\d+) (\d+) (\d+) (\d+)\r?$/gm)];
  if(rows.length!==1)throw Error('未取得唯一的 ISP 状态。');
  const [magic,hz,rst,limit]=rows[0].slice(1).map(Number),p=hw.limit(part);
  if(magic!==p.magic||rst>255||limit>p.rom||limit%p.unit)throw Error('ISP 芯片或参数与工程不符。');
  return {fields:fields(method+' ISP',{magic:[magic,'id'],ircHz:[hz&&hz!==0xffffffff?hz:null,'Hz'],
    resetPin:[rst&16?'reset':'io','mode'],eepromKiB:[limit?(p.rom-limit)/1024:null,'KiB','derived'],programBytes:[limit||null,'B']}),
    unsupported:['cpuHz','bootMode'],impact:method==='uart'?'串口握手，结束后请求复位运行。':'USB 设备保留在 ISP 状态。'};
}
function fromLink(part,r){
  const p=layout.profile(part);
  return {fields:fields('Link1D SWD',{id:[r.id,'id'],uid:[r.uid,'id'],programBytes:[r.limit,'B'],
    eepromKiB:[(p.rom-r.limit)/1024,'KiB','derived'],resetPin:[Number.isInteger(r.rstCfg)?(r.rstCfg&16?'reset':'io'):null,'mode'],
    clkSel:[r.clkSel,'register'],clkDiv:[r.clkDiv,'register'],ircBand:[r.ircBand,'register'],irTrim:[r.irTrim,'register']}),
    unsupported:['ircHz','cpuHz','bootMode'],impact:'已请求复位，仅返回入口快照。'};
}
module.exports={pins,usbGuide,swdGuide,plan,validated,fingerprint,catalog,prepare,fromIsp,fromLink};
