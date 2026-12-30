'use strict';
// STM32F103 main flash only. A history entry has a checked header and a raw
// payload in the same file. Never interpret the working tree as backup storage.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const devices=require('./stm32-devices');
const hex=n=>'0x'+n.toString(16).padStart(8,'0').toUpperCase();
function forPart(part){
const d=devices.get(part);
const BASE=d.flashBase,SIZE=d.flashSize,PAGE=d.pageSize;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function range(address=BASE,length=SIZE){
  const number=n=>typeof n==='string'&&/^(?:0x[\da-f]+|\d+)$/i.test(n.trim())?Number(n):n;
  address=number(address);length=number(length);
  if(!Number.isSafeInteger(address)||!Number.isSafeInteger(length)||address<BASE||length<=0||address+length>BASE+SIZE)
    throw Error('范围超出主 Flash。起始地址 0x08000000 至 '+hex(d.flashEnd-1)+'，长度为正整数字节。');
  return {address,length};
}
function intel(address,data){
  range(address,data.length);
  return require('./intel-hex').intel(address,data);
}
function parseHex(text){
  const bad=()=>{throw Error('Intel HEX 格式、地址、重叠或校验和错误。');};
  let base=0,end=false,total=0;
  const spans=[];
  for(const row of text.trim().split(/\r?\n/)){
    if(end||!/^:(?:[\da-f]{2}){5,260}$/i.test(row))bad();
    const b=Buffer.from(row.slice(1),'hex'),n=b[0],offset=b.readUInt16BE(1),type=b[3];
    if(n+5!==b.length||(b.reduce((a,x)=>a+x,0)&255))bad();
    if(type===0){
      if(!n||offset+n>65536)bad();
      const {address}=range(base+offset,n);
      spans.push({address,data:b.subarray(4,-1)});total+=n;
      if(total>SIZE)bad();
    }else if(offset)bad();
    else if(type===4&&n===2)base=b.readUInt16BE(4)*65536;
    else if(type===5&&n===4)continue;
    else if(type===1&&!n)end=true;
    else bad();
  }
  if(!total||!end)bad();
  spans.sort((a,b)=>a.address-b.address);
  for(let i=1;i<spans.length;i++)if(spans[i].address<spans[i-1].address+spans[i-1].data.length)bad();
  return spans;
}
function diff(current,spans){
  if(!Buffer.isBuffer(current)||current.length!==SIZE||!spans.length)throw Error('需要完整的当前 Flash 映像。');
  const next=Buffer.from(current),pages=[];
  let bytes=0,first,count=0;
  for(const {address,data} of spans){
    range(address,data.length);
    data.copy(next,address-BASE);count+=data.length;
  }
  for(let i=0;i<SIZE;i++)if(next[i]!==current[i]){
    first??=BASE+i;bytes++;
    const p=i-i%PAGE;
    if(pages.at(-1)!==p)pages.push(p);
  }
  return {next,pages,bytes,first,count};
}
const validId=id=>typeof id==='string'&&/^\d{13}-[0-9a-f]{16}$/.test(id);
const validUid=s=>typeof s==='string'&&/^[0-9A-F]{24}$/.test(s)&&!/^0+$|^F+$/.test(s);
const kinds={manual:'手动',flash:'下载前',debug:'调试前',restore:'恢复前'};
function store(root){
  const file=id=>{
    if(!validId(id))throw Error('无效的备份标识。');
    return path.join(root,id+'.stm32bak');
  };
  async function load(id,headerOnly=false){
    const name=file(id),stat=await fs.lstat(name);
    if(!stat.isFile()||stat.size>SIZE+1024)throw Error('无效的备份文件。');
    const fd=await fs.open(name,'r');
    try{
      const buf=Buffer.alloc(headerOnly?Math.min(stat.size,1024):stat.size);
      if((await fd.read(buf,0,buf.length,0)).bytesRead!==buf.length)throw Error('备份读取不完整。');
      const split=buf.indexOf(10);
      if(split<64||split>=1024)throw Error('备份头损坏。');
      const line=buf.subarray(64,split),meta=JSON.parse(line.toString());
      if(sha(line)!==buf.toString('ascii',0,64)||meta.id!==id||meta.part!==d.part||!validUid(meta.uid)||
        !Object.hasOwn(kinds,meta.kind)||!Number.isInteger(meta.address)||!Number.isInteger(meta.length)||
        !/^[0-9a-f]{64}$/.test(meta.sha256)||stat.size!==meta.length+split+1)throw Error('备份信息损坏。');
      range(meta.address,meta.length);
      if(headerOnly)return meta;
      const data=buf.subarray(split+1);
      if(sha(data)!==meta.sha256)throw Error('备份 SHA-256 不匹配，已停止。');
      return {meta,data};
    }finally{await fd.close();}
  }
  async function save(kind,snapshot){
    const {uid,address,data}=snapshot;
    if(snapshot.part&&snapshot.part!==d.part)throw Error('备份目标与当前器件不匹配。');
    if(!Object.hasOwn(kinds,kind)||!validUid(uid)||!Buffer.isBuffer(data))throw Error('备份设备信息不完整。');
    range(address,data.length);
    const id=Date.now()+'-'+crypto.randomBytes(8).toString('hex');
    const meta={id,part:d.part,kind,uid,address,length:data.length,sha256:sha(data)};
    const line=JSON.stringify(meta);
    await fs.mkdir(root,{recursive:true});
    const fd=await fs.open(file(id),'wx',0o600);
    try{await fd.writeFile(Buffer.concat([Buffer.from(sha(line)+line+'\n'),data]));await fd.sync();}
    finally{await fd.close();}
    return (await load(id)).meta;
  }
  async function list(){
    const names=await fs.readdir(root).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
    const rows=[];
    for(const n of names.sort().reverse()){
      const id=n.slice(0,-'.stm32bak'.length);
      if(!n.endsWith('.stm32bak')||!validId(id))continue;
      try{
        const meta=await load(id,true);
        rows.push({...meta,kindName:kinds[meta.kind]});
      }catch{rows.push({id,invalid:true});}
    }
    return rows;
  }
  return {save,load,list,file,root,part:d.part};
}
return {BASE,SIZE,PAGE,range,hex,sha,validUid,intel,parseHex,diff,store};
}
module.exports={forPart,hex};
