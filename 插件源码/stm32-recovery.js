'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
function parseRange(fw,text){
  if(text===undefined)return fw.range();
  const m=/^(0x[\da-f]{1,8})\.\.(0x[\da-f]{1,8})$/i.exec(text);
  if(!m)throw Error('地址范围使用 0x起始..0x结束，包含两端。');
  return fw.range(Number(m[1]),Number(m[2])-Number(m[1])+1);
}
function verify(fw,part,snapshot,uid){
  if(!fw.validUid(uid)||snapshot.uid!==uid||snapshot.part!==part||
     snapshot.address!==fw.BASE||!Buffer.isBuffer(snapshot.data)||snapshot.data.length!==fw.SIZE)
    throw Error('需要本型号、同一 UID 的完整主 Flash 快照。');
}
function compare(fw,part,snapshot,image,uid,range){
  verify(fw,part,snapshot,uid);
  const {meta,data}=image;
  if(meta.part!==part||meta.uid!==uid||data.length!==meta.length||meta.sha256!==fw.sha(data))
    throw Error('备份身份、长度或内容不匹配。');
  const {address,length}=range===undefined?fw.range(meta.address,meta.length):parseRange(fw,range);
  const off=address-meta.address;
  if(off<0||off+length>data.length)throw Error('请求范围超出备份。');
  const spans=[{address,data:data.subarray(off,off+length)}];
  const diff=fw.diff(snapshot.data,spans);
  const details={backup:meta.id,identical:diff.bytes===0,bytes:diff.bytes,first:diff.bytes?fw.hex(diff.first):null,
    address:fw.hex(address),length,pageBytes:fw.PAGE,pages:diff.pages.map(n=>fw.hex(n+fw.BASE)),
    before:fw.sha(snapshot.data),expected:fw.sha(diff.next),backupSha256:meta.sha256};
  return {details,spans,offsets:diff.pages};
}
function prepare(fw,part,baseline,image,uid,request,state){
  const {after,protect,range}=request,limit=state.limit;
  if(!['halt','run'].includes(after)||!Number.isInteger(limit)||limit<=0||limit>fw.SIZE||limit%fw.PAGE)
    throw Error('恢复后状态或工程 Flash 边界无效。');
  if(baseline.meta.sha256!==fw.sha(baseline.data))throw Error('基线校验失败。');
  const snapshot={...baseline.meta,data:baseline.data};
  const {details,spans,offsets}=compare(fw,part,snapshot,image,uid,range);
  if(!offsets.length)throw Error('所选范围内容一致，无需恢复。');
  const excluded=protect?parseRange(fw,protect):null;
  for(const off of offsets){
    const start=fw.BASE+off;
    if(off+fw.PAGE>limit||excluded&&start<excluded.address+excluded.length&&start+fw.PAGE>excluded.address)
      throw Error('差异页与工程保留区或指定保护区重叠。请缩小恢复范围。');
  }
  return {spans,details:{...details,part,target:request.target,baseline:baseline.meta.id,artifact:request.artifact,
    generation:state.generation,applicationBytes:limit,protect,after,verify:'full-flash-readback',backupBeforeRestore:true}};
}
async function exportFile(fw,image,out){
  const {meta,data}=image,file=path.resolve(out),ext=path.extname(file).toLowerCase();
  if(!['.hex','.bin'].includes(ext)||process.platform==='win32'&&(!/^[a-z]:\\/i.test(file)||file.slice(2).includes(':')))
    throw Error('请指定本机新的 .hex 或 .bin 文件。');
  if(meta.sha256!==fw.sha(data))throw Error('备份校验失败。');
  const buf=ext==='.hex'?Buffer.from(fw.intel(meta.address,data)):data;
  await fs.writeFile(file,buf,{flag:'wx'});
  return {backup:meta.id,file,address:fw.hex(meta.address),bytes:buf.length,sha256:fw.sha(buf)};
}
module.exports={parseRange,verify,compare,prepare,exportFile};
