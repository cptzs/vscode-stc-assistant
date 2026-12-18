'use strict';
function moduleZip(files){
 const enc=new TextEncoder(),chunks=[],dir=[];
 const w=(...nums)=>nums.flatMap(n=>[n&255,(n>>>8)&255]),d=(...nums)=>nums.flatMap(n=>w(n,n>>>16));
 const now=new Date(),stamp=w(now.getHours()*2048+now.getMinutes()*32+(now.getSeconds()>>1),(now.getFullYear()-1980)*512+(now.getMonth()+1)*32+now.getDate());
 let offset=0;
 for(const [filename,body] of Object.entries(files)){
   const src=enc.encode(body.replace(/\r?\n/g,'\r\n')),key=enc.encode(filename);
   let crc=-1;
   for(const byte of src){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
   const common=[...w(20,0x0800,0),...stamp,...d(crc^-1,src.length,src.length),...w(key.length,0)];
   const head=Uint8Array.from([...d(0x04034b50),...common,...key]);
   chunks.push(head,src);
   dir.push(Uint8Array.from([...d(0x02014b50),...w(20),...common,...w(0,0,0),...d(0,offset),...key]));
   offset+=head.length+src.length;
 }
 const tail=Uint8Array.from([...d(0x06054b50),...w(0,0,dir.length,dir.length),...d(dir.reduce((n,item)=>n+item.length,0),offset),...w(0)]);
 return Buffer.concat([...chunks,...dir,tail]);
}
module.exports=moduleZip;
