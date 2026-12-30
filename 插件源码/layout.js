'use strict';
// All hardware-facing addresses use the absolute 24-bit CODE space. Intel HEX
// without an extended base from STC251-CLI represents offsets in FF:0000.
const {sha}=require('./distribution'),{checkHex}=require('./compiler');
const chips=require('./chips.json');
const unit=512,base=0xff0000,ceiling=0x1000000;
const profiles=Object.freeze({
 STC32F12K54:{id:'F874',low:false,edata:4096},
 STC32G12K128:{id:'F7E3',low:true,edata:4096},
 STC32G144K246:{id:'F8D1',low:true,edata:16384}
});
const supported=t=>Object.hasOwn(profiles,t);
// Evidence is scoped to a chip, interface and test setup, never permission to write.
function swdEvidence(t){
 switch(t){
 case 'STC32F12K54':return 'F12K54 使用兼容编译配置，旧版有 Link1D 实板记录。请核对程序区和外设。';
 case 'STC32G12K128':return 'G12 仅在 35 MHz 样本上通过 CLI 单页下载与调试（SWD1、100 kHz）。自动降速仍待实测。';
 case 'STC32G144K246':return 'G144 的 SWD 仅通过模拟验证。请先核实 P4 线序和分区，暂不写入。';
 default:return '';
 }
}
const addr=n=>'0x'+n.toString(16).toUpperCase().padStart(6,'0');
const speeds=[1000,600,300,100];
function profile(t){
 if(!supported(t))throw Error('本机 SWD 需要支持的 STC32 型号和 Link1D。');
 const p=profiles[t],chip=chips[t];
 return {...p,rom:chip.rom,partitionUnit:chip.unit,step:chip.step,start:p.low?ceiling-chip.rom:base};
}
function bounds(t,reserve){
 const p=profile(t);
 if(!Number.isSafeInteger(reserve)||reserve<0||reserve>=p.rom)throw Error('EEPROM 预留值非法。');
 const protect=Math.ceil(reserve/unit)*unit;
 const begin=p.low?p.start+protect:base,end=p.low?ceiling-unit:base+p.rom-protect;
 if(begin>base||end<base+unit)throw Error('EEPROM 已覆盖复位入口。');
 return {begin,end};
}
function device(t,info,khz){
 const p=profile(t);
 const temporary=info?.temporaryMHz??0;
 if(info?.id!==p.id||info.khz!==khz||!speeds.includes(khz)||
    !Number.isSafeInteger(info.partition)||info.partition<0||info.partition>255||
    !Number.isSafeInteger(info.limit)||info.limit<unit||info.limit>p.rom||info.limit%unit||
    info.limit!==(p.low?p.rom-(info.partition+1)*p.step:info.partition*p.partitionUnit)||info.edata!==p.edata||
    !Number.isSafeInteger(info.timing)||info.timing<0||info.timing>64||
    (info.temporary24!==undefined&&info.temporary24!==(temporary===24))||
    (temporary!==0&&(![24,35].includes(temporary)||p.id!=='F7E3'||info.timing!==0||info.clkSel!==0||
      ![0,1].includes(info.clkDiv)||!(temporary===24?[1,65,129,193]:[3,67,131,195]).includes(info.ircBand)||
      !Number.isInteger(info.temporaryTrim)||info.temporaryTrim<1||info.temporaryTrim>=info.irTrim||
      !Number.isInteger(info.irTrim)||info.irTrim<1||info.irTrim>254))||
    typeof info.uid!=='string'||!/^[0-9a-f]{14}$/.test(info.uid)||info.uid.slice(0,4).toUpperCase()!==p.id)
   throw Error('Link1D 芯片型号、身份、速度或程序边界校验失败，已停止。');
 const b=bounds(t,p.rom-info.limit);
 if(info.begin!==b.begin||info.end!==b.end)throw Error('Link1D 报告的物理地址区间不匹配。');
 return b;
}
function image(hex,c,ideBytes=0){
 const t=c.target,p=profile(t);
 if(c.method!=='swd')throw Error('请选择 Link1D SWD。');
 require('./flash').validateStored(c,t);
 checkHex(hex);
 if(!Number.isSafeInteger(ideBytes)||ideBytes<0||ideBytes>p.rom)throw Error('工程 EEPROM 预留值非法。');
 const reserve=Math.max((c.swdReserveKiB??0)*1024,ideBytes);
 const {begin,end}=bounds(t,reserve);
 const pages=new Map();
 let bank=0,mode,bytes=0,top=0;
 for(const line of hex.trim().split(/\r?\n/)){
   const r=Buffer.from(line.slice(1),'hex'),size=r[0],offset=r.readUInt16BE(1),type=r[3];
   if(type===1)break;
   if(type===2||type===4){
     if(size!==2||offset!==0)throw Error('HEX 地址扩展记录非法。');
     bank=r.readUInt16BE(4)*(type===2?16:65536);
     if(bank!==0&&(!p.low||type!==4||bank<p.start-p.start%65536||bank>=ceiling))throw Error('HEX 高位地址超出该型号程序区。');
     continue;
   }
   if(type!==0||size===0||offset+size>65536)throw Error('不支持的 HEX 记录或跨段回绕，已停止。');
   const current=bank?'absolute':'relative';
   if(mode&&mode!==current)throw Error('HEX 混合绝对地址和相对地址，拒绝猜测。');
   mode=current;
   const start=(bank||base)+offset;
   if(start<begin||start+size>end)throw Error('HEX '+addr(start)+' 触及 EEPROM、末尾保留扇区或超出目标 Flash。');
   for(let i=0;i<size;i++){
     const a=start+i,k=a-a%unit;
     if(!pages.has(k))pages.set(k,new Map());
     const part=pages.get(k);
     if(part.has(a-k))throw Error('HEX 物理地址重叠 '+addr(a));
     part.set(a-k,r[i+4]);bytes++;
   }
   top=Math.max(top,offset+size+bank);
 }
 if(![0,1,2].every(i=>pages.get(base)?.has(i)))throw Error('缺少 FF:0000 复位入口。');
 // The caller programs in reverse. Commit the vector sector last even on G
 // where there are lower banks as well as higher sectors.
 const sorted=[...pages].sort(([a],[b])=>a===b?0:a===base?-1:b===base?1:a-b);
 const digest=sha(hex.replace(/\r\n/g,'\n').trim().toUpperCase());
 return {target:t,top,pages:sorted,bytes,digest,begin,end,edata:p.edata,reserve,khz:c.swdKHz};
}
function checkRange(info,im){
 const hw=device(im.target,info,im.khz);
 const begin=Math.max(im.begin,hw.begin),end=Math.min(im.end,hw.end);
 for(const [a] of im.pages){
   if(!Number.isInteger(a)||a%unit||a<begin||a+unit>end)throw Error('扇区 '+addr(a)+' 超出程序区或与实板 EEPROM 冲突，已阻止擦写。');
 }
 return {begin,end};
}
module.exports={image,checkRange,device,profile,supported,swdEvidence,bounds,speeds,addr,unit,base};
