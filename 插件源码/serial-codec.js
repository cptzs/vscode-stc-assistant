'use strict';
const MAX=16384,capacity=262144;
const invalid=message=>{throw Object.assign(Error(message),{code:'ARGUMENT',exit:2});};
function frame(framing='8N1'){
  const m=typeof framing==='string'&&/^([78])([NEO])([12])$/.exec(framing);
  if(!m)invalid('帧格式应为 7 或 8 数据位、N/E/O 校验和 1 或 2 停止位，例如 8N1。');
  return {bits:+m[1],parity:{N:'None',E:'Even',O:'Odd'}[m[2]],stop:m[3]==='1'?'One':'Two'};
}
function payload(m){
  if(typeof m.text!=='string'||!m.text.length||m.text.length>50000)throw Error('请先输入发送内容，单次最多 16 KiB。');
  let data;
  if(m.mode==='hex'){
    const tokens=m.text.trim().split(/[\s,]+/).map(n=>n.replace(/^0x/i,''));
    if(tokens.some(n=>!n.length||n.length%2!==0||/[^a-f\d]/i.test(n)))throw Error('HEX 需要成对的十六进制数字，例如 55 AA 01。');
    data=Buffer.from(tokens.join(''),'hex');
  }else{
    if(!['utf8','gbk'].includes(m.mode)||!['','\r','\n','\r\n'].includes(m.eol))throw Error('发送格式无效。');
    data=Buffer.from(m.text+m.eol,'utf8');
  }
  if(data.length>MAX)throw Error('单次发送不能超过 16 KiB。');
  return {cmd:'SEND '+(m.mode==='gbk'?'GBK':'RAW')+' '+data.toString('base64')+'\n',size:data.length};
}
function output(encoding,bytes){
  return encoding==='hex'?bytes.toString('hex').toUpperCase():new TextDecoder(encoding).decode(bytes);
}
function reader({encoding='utf8',until,duration=1000,max=65536}){
  if(!['utf8','gbk','hex'].includes(encoding))invalid('接收编码可选 utf8、gbk 或 hex。');
  if(!Number.isInteger(duration)||duration<0||duration>60000)invalid('接收时长范围 0～60000 ms。');
  if(!Number.isInteger(max)||max<1||max>capacity)invalid('读取长度范围 1～262144 字节。');
  let marker;
  if(until!==undefined){
    if(typeof until!=='string'||!until.length||until.length>1024)invalid('等待内容长度须为 1～1024 个字符。');
    if(encoding==='hex'){
      try{payload({text:until,mode:'hex'});}catch(e){invalid(e.message);}
      marker=Buffer.from(until.replace(/0x|[\s,]/gi,''),'hex');
    }else if(encoding==='utf8')marker=Buffer.from(until);
    if(marker&&marker.length>max)invalid('等待内容超过读取上限。');
  }
  function match(bytes){
    if(marker){
      const at=bytes.indexOf(marker);
      return at===-1?0:at+marker.length;
    }
    if(until===undefined)return 0;
    // Compute a byte boundary even when a GBK character spans multiple worker frames.
    const decoder=new TextDecoder('gbk'),value=decoder.decode(bytes,{stream:true});
    const at=value.indexOf(until);
    if(at<0)return 0;
    let lo=1,hi=bytes.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(new TextDecoder('gbk').decode(bytes.subarray(0,mid),{stream:true}).length>=at+until.length)hi=mid;
      else lo=mid+1;
    }
    return lo;
  }
  return {encoding,until,duration,max,match};
}
function packet({encoding,input,eol='none',count=1,interval=0}){
  const endings={none:'',cr:'\r',lf:'\n',crlf:'\r\n'};
  if(!Object.hasOwn(endings,eol)||encoding==='hex'&&eol!=='none')invalid('文本行尾可选 none、cr、lf、crlf。HEX 直接包含行尾字节。');
  if(!Number.isInteger(count)||count<1||count>100||!Number.isInteger(interval)||
      (count===1?interval!==0:interval<100||interval>60000||(count-1)*interval>60000))
    invalid('发送 1～100 次。重复发送须指定至少 100 ms 的间隔，计划时长不能超过 60 秒。');
  const message={text:input,mode:encoding,eol:endings[eol]};
  try{payload(message);}catch(e){invalid(e.message);}
  return {message,count,interval};
}
module.exports={frame,packet,reader,payload,output,capacity};
