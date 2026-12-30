'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const format='mcu/evr-1',limit=4096;
function invalid(message){throw Object.assign(Error(message),{code:'TRACE_FILE',exit:4});}
function summary(data){
  const uint=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
  if(data?.format==='mcu/itm-1'){
    if(!uint(data.bytes)||!uint(data.dropped)||typeof data.base64!=='string'||data.bytes>65536||
      Buffer.from(data.base64,'base64').length!==data.bytes||typeof data.status!=='string')invalid('无效的 ITM 记录。');
    return {source:'swo',port:0,bytes:data.bytes,dropped:data.dropped,status:data.status,reason:data.reason};
  }
  if(data?.format!==format||!Array.isArray(data.rows)||data.rows.length>limit||
    !uint(data.loss)||!uint(data.dropped)||!uint(data.resets)||typeof data.capped!=='boolean')
    invalid('需要 mcu/evr-1 事件采集文件。');
  const counts=new Map();
  let irqRecords=0,fragments=0;
  for(const r of data.rows){
    if(!r||![r.id,r.ts,r.x,r.y,r.hz,r.index].every(uint)||!r.hz||r.id>65535||typeof r.irq!=='boolean'||typeof r.single!=='boolean')
      invalid('事件记录无效。');
    if(r.irq)irqRecords++;
    if(!r.single){fragments++;continue;}
    const item=counts.get(r.id)||{id:r.id,count:0,irq:0};
    item.count++;if(r.irq)item.irq++;
    counts.set(r.id,item);
  }
  return {records:data.rows.length,irqRecords,fragments,events:[...counts.values()].sort((a,b)=>a.id-b.id),
    loss:data.loss,dropped:data.dropped,resets:data.resets,capped:data.capped,
    interrupted:data.reason==='interrupted',reason:data.reason};
}
async function report(input){
  if(path.extname(input).toLowerCase()!=='.json')invalid('请选择 trace read 导出的 JSON 文件。');
  const file=await fs.open(input,'r');
  try{
    const stat=await file.stat();
    if(!stat.isFile()||stat.size>2*1024*1024)invalid('事件文件必须是 2 MiB 以内的普通文件。');
    const buf=Buffer.alloc(stat.size);
    const {bytesRead}=await file.read(buf);
    if(bytesRead!==stat.size)invalid('事件文件读取不完整。');
    let data;
    try{data=JSON.parse(buf.toString('utf8'));}catch{invalid('事件 JSON 无效。');}
    return summary(data);
  }finally{await file.close();}
}
async function capture(out,read){
  const file=path.resolve(out);
  if(path.extname(file).toLowerCase()!=='.json')invalid('请指定新的 .json 文件。');
  // Reject an existing name before advancing the cursor. Recheck atomically when writing.
  try{await fs.lstat(file);invalid('输出文件已存在，请指定新路径。');}
  catch(e){if(e.code!=='ENOENT')throw e;}
  if(!(await fs.stat(path.dirname(file))).isDirectory())invalid('输出目录不存在。');
  const data=await read(),stats=summary(data);
  try{await fs.writeFile(file,JSON.stringify(data),{flag:'wx'});}
  catch(e){return {...data,exported:false,exportError:e.message};}
  return {file,exported:true,streamId:data.streamId,error:data.error,...stats};
}
module.exports={format,limit,summary,report,capture};
