'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const p=require('../project'),d=require('../distribution'),cc=require('../compiler'),g=require('../generator');
const lab=fs.mkdtempSync(path.join(os.tmpdir(),'stc-module-'));
const all=process.argv.includes('--all');
function vector(hex,addr){
 for(const line of hex.trim().split(/\r?\n/)){
  const b=Buffer.from(line.slice(1),'hex'),i=addr-b.readUInt16BE(1);
  if(!b[3]&&i>=0&&i<b[0])return b[4+i];
 }
}
function emit(dir,cfg){
 const s=g.generate(cfg);
 assert.doesNotMatch(s.code,/\bmain\s*\(/);
 if(cfg.format==='snippet'){
   assert.doesNotMatch(s.code,/^#|^static |ReadByte|SendByte|_Rx\[|_TxBusy|_Overflow/m);
   if(cfg.tab==='uart')assert.equal(s.code.includes(' interrupt '),cfg.uart.irq);
   return {top:s.code,call:s.call};
 }
 const h=g.generate({...cfg,file:'h'});
 assert.match(s.code,new RegExp('#include <'+g.profile(cfg.target).header+'>'));
 assert(s.code.includes(h.include));
 assert.equal(h.include,'#include "'+h.filename+'"');
 assert.equal(s.filename,h.filename.slice(0,-1)+'c');
 assert.match(h.code,/^#ifndef STC_\w+_H\n#define STC_\w+_H\n/);
 assert.doesNotMatch(h.code,/interrupt|main\(|static|[{}]/);
 assert(h.code.includes(s.call.split('(')[0]+'(void);'));
 assert.throws(()=>g.generate({...cfg,file:'bad'}));
 fs.writeFileSync(path.join(dir,'drivers',s.filename),s.code);
 fs.writeFileSync(path.join(dir,'drivers',h.filename),h.code);
 return {top:h.include+'\n'+h.include,call:s.call};
}
(async()=>{
 const cli=await d.deploy(lab,d.readArchive(fs.readFileSync(path.join(__dirname,'..','offline',d.nameFor(d.pinned.version))),d.pinned.version));
 let passes=0,errors=0;
 for(const target of Object.keys(p.devices)){
  for(const format of ['snippet','module']){
   const base={target,format,hz:24000000};
   const ids=g.uartOptions(target,1).ids;
   const configs=all?ids:[ids.at(-1)];
   for(const id of [0,...configs]){
    const dir=path.join(lab,target+'-'+format+'-'+id);
    fs.mkdirSync(dir);await require('../templates').create(dir,target);
    for(const irq of id?[true,false]:[true]){
     const opts=id&&g.uartOptions(target,id);
     const configs=id?[{tab:'uart',uart:{id,pin:opts.pins.at(-1).index,source:opts.sources[0],irq,priority:2,clock:0,baud:230400}}]:[
       {tab:'timer',timer:{id:0,mode:'auto16',value:15,unit:'s',clock:0,ps:1,irq:true,start:true,out:false,split:true}},
       {tab:'gpio',pins:[{port:1,bit:0,mode:1,pull:-1,level:1,input:-1,speed:-1,drive:-1,schmitt:-1}]},
       {tab:'delay',delay:{value:1,unit:'ms',factor:1}}];
     const parts=configs.map(x=>emit(dir,{...base,...x}));
     const loop=(!id||format==='snippet')?'':'UART'+id+'_SendByte(UART'+id+'_ReadByte());';
     const includes=format==='module'?'':'#include <'+g.profile(target).header+'>\n#include <stdint.h>\n#include <intrins.h>\n';
     fs.writeFileSync(path.join(dir,'src','main.c'),includes+parts.map(x=>x.top).join('\n')+'\nvoid main(void)\n{\n    '+parts.map(x=>x.call).join('\n    ')+'\n    while (1) { '+loop+' }\n}\n');
     try{
       const r=await cc.build(await p.snapshot(dir),lab,cli,()=>{},true);
       assert(r.bytes>0);assert.equal(cc.checkHex(r.firmware),r.bytes);
       if(irq)assert([0x02,0x80,0x01].includes(vector(r.firmware,3+8*(id?opts.vector:1))));
       console.log('PASS',target,format,id,irq,r.bytes);passes++;
     }catch(e){errors++;console.log('FAIL',target,format,id,irq,e.message.slice(0,225),String(e.transcript||'').slice(-220));}
    }
   }
  }
 }
 console.log('Modules & snippets',passes,'passed',errors,'failed');assert.equal(errors,0);
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
