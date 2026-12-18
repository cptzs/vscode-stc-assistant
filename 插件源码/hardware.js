'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const chips=require('./chips.json');
const kind={keep:'沿用芯片复位脚设置',reset:'启用低电平复位',io:'关闭外部复位，作为 I/O'};
const mhz=hz=>(hz/1000000).toFixed(4).replace(/0$/,'');
const limit=t=>{if(!Object.hasOwn(chips,t))throw Error('未知芯片型号。');return chips[t];};
function verify(c,exporting=false){
  const {target:t,ircHz:hz,eepromKiB:k,resetPin:mode='keep'}=c,p=limit(t);
  if(!Number.isInteger(hz)||hz!==0&&!p.hz.includes(hz))throw Error(t+' 无此主频档位，请按原厂列表重新选择。');
  if(!Number.isFinite(k)||k<0||k*1024>=p.rom||k*1024%p.step!==0)
    throw Error(t+' 的 EEPROM 按 '+p.step/1024+' KiB 递增，必须保留程序空间。');
  if(typeof mode!=='string'||!Object.hasOwn(kind,mode))throw Error('复位脚只允许 keep、reset 或 io。');
  if(exporting&&(!hz||!k||mode==='keep'))throw Error('导出 AiCube-ISP 配置时，三个选项都需要指定。');
}
function options(c){
  const {target:t,ircHz:hz,eepromKiB:k,resetPin:mode='keep'}=c;
  const p=limit(t);
  return (hz?'目标 IRC '+mhz(hz)+' MHz':'沿用芯片频率')+'  ·  '+kind[mode]+'\n'+
    (k?'EEPROM '+k+' KiB，剩余程序空间 '+(p.rom/1024-k)+' KiB':'沿用 EEPROM 分区');
}
function explicit(c){return !!(c.ircHz||c.eepromKiB||c.resetPin&&c.resetPin!=='keep');}
const usbFrequency=hz=>hz!==32000000&&hz<=45158400;
function checkUsb(c){
  // 6.97D lists more choices than the local USB programmer can calibrate.
  if(c.method==='usb'&&c.ircHz&&!usbFrequency(c.ircHz))
    throw Error('当前独立 USB ISP 没有该档位的可靠校准数据。请选择串口 ISP，或导出 .cfg 交给 AiCube-ISP。');
}
function sum(b){return b.subarray(0,16).reduce((a,x)=>a+x,0)&255;}
function encode(c){
  verify(c,true);
  const p=limit(c.target),o=Buffer.from(p.template+'00','hex');
  // 6.97D: checkbox is “use reset as I/O”. Checked means bit 4 is clear.
  o[1]=c.resetPin==='reset'?o[1]|16:o[1]&239;
  o[3]=(p.rom-c.eepromKiB*1024)/p.unit;
  o[16]=sum(o);
  return ['[STC]','Version=V6.97D','McuType='+c.target,'Option='+o.toString('hex').toUpperCase(),
    'Frequency='+mhz(c.ircHz),'AutoReload=0',''].join('\r\n');
}
function decode(text,target){
  const p=limit(target),fields=new Map();
  if(text.length>65536||text.includes('\x00'))throw Error('配置过大或编码不支持。');
  const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if(lines.shift()?.trim()!=='[STC]')throw Error('缺少 [STC] 配置头。');
  for(const s of lines){
    if(!s.trim()||/^\s*[;#]/.test(s))continue;
    if(s.trim().startsWith('['))throw Error('配置节不唯一。');
    const m=/^\s*([^=]+?)\s*=\s*(.*?)\s*$/.exec(s);
    if(!m)throw Error('配置行无效。');
    const k=m[1].toLowerCase();
    if(fields.has(k))throw Error('重复字段 '+k);
    fields.set(k,m[2]);
  }
  const type=fields.get('mcutype'),opt=fields.get('option'),freq=fields.get('frequency');
  if(type!==target)throw Error('配置内部型号 '+String(type||'未知')+' 与 '+target+' 不符，已拒绝。');
  if(!/^V6\.(?:9[2-7])[A-Z]$/.test(fields.get('version')||'')||!/^[0-9A-F]{34}$/i.test(opt||''))throw Error('不支持的 AiCube-ISP 版本或选项长度。');
  const b=Buffer.from(opt,'hex');
  if(sum(b)!==b[16])throw Error('硬件选项校验和不正确。');
  if(freq!==undefined&&!/^\d{1,3}(?:\.\d{1,6})?$/.test(freq))throw Error('无效的 MHz 频率。');
  const c={target,ircHz:freq===undefined?0:Math.round(Number(freq)*1e6),
    resetPin:b[1]&16?'reset':'io',eepromKiB:(p.rom-b[3]*p.unit)/1024};
  if(!c.eepromKiB||freq!==undefined&&c.ircHz===0)throw Error('配置字段无法可靠换算。');
  verify(c);
  return c;
}
async function readConfig(v,t){
  const chosen=await v.window.showOpenDialog({title:'读取 AiCube-ISP 配置中的三项参数',canSelectMany:false,filters:{'AiCube-ISP':['cfg']}});
  if(!chosen?.length)return;
  const file=chosen[0].fsPath;
  const st=await fs.lstat(file);
  if(!st.isFile()||st.size>65536)throw Error('请选择普通 .cfg 文件。');
  return decode(await fs.readFile(file,'utf8'),t);
}
async function exportConfig(v,dir,c,out){
  const next=c;
  const text=encode(next);
  const action=await v.window.showWarningMessage('生成独立的 AiCube-ISP 6.97D 配置？',{modal:true,detail:options(next)+'\n其余硬件选项按该型号的原厂模板填写。加载后请核对看门狗、低压复位、仿真等选项。文件不会触发下载。'},'生成配置');
  if(!action)return;
  const save=await v.window.showSaveDialog({defaultUri:v.Uri.file(path.join(dir,c.target+'-AiCube.cfg')),filters:{'AiCube-ISP':['cfg']}});
  if(!save)return;
  if(save.scheme!=='file'||!save.fsPath.toLowerCase().endsWith('.cfg'))throw Error('请使用本地 .cfg 路径。');
  await fs.writeFile(save.fsPath,text,{encoding:'ascii',flag:'wx'}).catch(e=>{if(e.code==='EEXIST')throw Error('目标已存在，请换文件名以保留原配置。');throw e;});
  out.info('已生成 '+save.fsPath+'。在 AiCube-ISP 中使用“打开配置”。');
  return next;
}
module.exports={usbFrequency,limit,kind,mhz,options,explicit,verify,checkUsb,encode,decode,readConfig,exportConfig};

