'use strict';
function record(type,addr,bytes){
  const row=[bytes.length,addr>>>8,addr&255,type,...bytes];
  row.push((-row.reduce((a,b)=>a+b,0))&255);
  return ':'+Buffer.from(row).toString('hex').toUpperCase();
}
function intel(address,data){
  if(!Buffer.isBuffer(data)||!data.length||!Number.isSafeInteger(address)||address<0||address+data.length>0x100000000)throw Error('无效程序区。');
  const rows=[];let upper=-1;
  for(let i=0;i<data.length;){
    const a=address+i,low=a&65535;
    if((a>>>16)!==upper){
      upper=a>>>16;
      rows.push(record(4,0,[upper>>>8,upper&255]));
    }
    const n=Math.min(16,data.length-i,65536-low);
    rows.push(record(0,low,data.subarray(i,i+n)));i+=n;
  }
  return rows.join('\r\n')+'\r\n:00000001FF\r\n';
}
module.exports={intel};
