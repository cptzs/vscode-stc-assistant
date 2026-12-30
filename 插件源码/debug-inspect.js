'use strict';
// Backends supply only allowlisted regions and bounded byte/register readers.
function fail(code,message,exit=2){throw Object.assign(Error(message),{code,exit});}
const hex=n=>'0x'+n.toString(16).padStart(8,'0');
function address(value){
  if(!/^(0x[0-9a-f]{1,8}|[0-9]{1,10})$/i.test(String(value))||Number(value)>0xffffffff)
    fail('ADDRESS','需要 32 位地址，使用十进制或 0x 十六进制。');
  return Number(value);
}
function count(value,max){
  if(!/^\d+$/.test(String(value))||+value<1||+value>max)fail('ARGUMENT','长度或次数应在 1～'+max+' 之间。');
  return Number(value);
}
async function memory(o,regions){
  const start=address(o.address),bytes=count(o.bytes,4096);
  const region=regions.find(r=>(o.space===undefined?!r.explicit:o.space===r.space)&&start>=r.start&&start+bytes<=r.end);
  if(!region)fail('ADDRESS','请求超出可读区域。'+regions.map(r=>r.space+' '+hex(r.start)+'..'+hex(r.end-1)).join(' / '));
  const chunks=[];
  for(let i=0;i<bytes;){
    const n=Math.min(bytes-i,region.chunk||256);
    const data=await region.read(start+i,n);
    if(!Buffer.isBuffer(data)||data.length!==n)fail('READ','内存读取不完整。',8);
    chunks.push(data);i+=n;
  }
  return {space:region.space,address:hex(start),bytes,hex:Buffer.concat(chunks).toString('hex')};
}
async function registers(fields,names,read){
  const keys=fields===undefined?names:String(fields).toLowerCase().split(',').map(k=>k.trim());
  if(keys.length>names.length||new Set(keys).size!==keys.length||keys.some(k=>!names.includes(k)))
    fail('ARGUMENT','寄存器不可重复，可选 '+names.join(', '));
  const values=await read(keys),registers={},unavailable=[];
  for(const k of keys){
    const v=values[k];
    if(!Number.isInteger(v)||v<0||v>0xffffffff)unavailable.push(k);
    else registers[k]=hex(v);
  }
  if(unavailable.length===keys.length)fail('READ','后端未提供请求的寄存器。',8);
  return {registers,unavailable};
}
// Parse and reconstruct a small C comparison. No calls, assignments, casts or debugger syntax.
function breakpointOptions(o){
  const hits=count(o.hits??1,1000000),once=o.once==='on';
  if(o.once!==undefined&&!['on','off'].includes(o.once))fail('ARGUMENT','once 仅支持 on/off。');
  let condition;
  if(o.condition!==undefined){
    const c=o.condition;
    const m=typeof c==='string'&&c.length<=200&&/^([a-z_]\w*(?:\.[a-z_]\w*|\[\d{1,6}\])*) *(==|!=|<=|>=|<|>) *(-?(?:0x[\da-f]{1,8}|0|[1-9]\d{0,9}))$/i.exec(c);
    if(!m||Number(m[3].replace('-',''))>(m[3].startsWith('-')?0x80000000:0xffffffff))
      fail('EXPRESSION','条件须为变量、字段或固定下标与 32 位整数的比较，例如 ticks >= 5。');
    condition=m[1]+' '+m[2]+' '+m[3];
  }
  return {condition,hits,once};
}
module.exports={breakpointOptions,fail,hex,address,count,memory,registers};
