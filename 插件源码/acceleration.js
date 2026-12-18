'use strict';
// F12 uses the G12 compiler profile. Always resolve features from the physical MCU.
const chips={
  STC8A8K64D4:{unit:'MDU16',detail:'16 位乘除和取余，32 位乘法及除数幅值不超过 65535 的除法和取余。'},
  STC32F12K54:{unit:'MDU32',tfpu:true},
  STC32G12K128:{unit:'MDU32'},
  STC32G144K246:{unit:'DSP32',tfpu:true}
};
const keys=['integer','float','trig','sqrt'];
function resolve(target,values={}){
  if(!Object.hasOwn(chips,target))throw Error('未知的硬件加速目标。');
  if(!values||typeof values!=='object'||Array.isArray(values)||
     Object.entries(values).some(([k,v])=>!keys.includes(k)||typeof v!=='boolean'))
    throw Error('请检查 stc.json 的 acceleration，支持 integer、float、trig、sqrt 四个布尔选项。');
  const {unit,tfpu,detail}=chips[target];
  const rows=[
    ['整数乘除与取余',detail||'32 位整数的 *、/ 和 %，保留 C 的类型提升规则。'],
    ['单精度浮点四则运算','float 类型的 +、−、* 和 /。'],
    ['三角函数','math.h 中的 sin、cos、tan、atan，角度单位为弧度。'],
    ['平方根','math.h 中的 sqrt，按单精度计算。']
  ];
  return keys.map((key,i)=>{
    const supported=i===0||!!tfpu;
    return {key,label:rows[i][0],detail:rows[i][1],unit:i?'TFPU':unit,supported,enabled:supported&&values[key]!==false};
  });
}
function settings(target,values){
  return {target,...Object.fromEntries(resolve(target,values).map(x=>[x.key,x.enabled]))};
}
function update(raw,key,enabled){
  if(key==='defaults'){delete raw.acceleration;return;}
  const item=resolve(raw.target,raw.acceleration).find(x=>x.key===key);
  if(!item?.supported||typeof enabled!=='boolean')throw Error('当前芯片不支持此硬件加速选项。');
  (raw.acceleration??={})[key]=enabled;
}
function describe(config,counts){
  const enabled=keys.filter(k=>config[k]);
  if(!enabled.length)return '硬件加速已关闭';
  if(!counts)return '硬件加速指令未核对';
  const hits=enabled.filter(k=>counts[k]>0).map(k=>({integer:chips[config.target].unit,float:'TFPU 四则',trig:'TFPU 三角',sqrt:'TFPU 开方'})[k]+' × '+counts[k]);
  return hits.length?'硬件加速指令  '+hits.join(' · '):'未检测到硬件加速指令';
}
module.exports={resolve,settings,update,describe};
