'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const mod=n=>require(path.join(__dirname,'..',n)),p=mod('project'),dist=mod('distribution'),cc=mod('compiler'),g=mod('generator');
const lab=fs.mkdtempSync(path.join(os.tmpdir(),'stc-uart-'));
const exhaustive=process.argv.includes('--all');
const latest=process.argv.includes('--smoke');
function bytes(s){
 const m=new Map();
 for(const l of s.trim().split(/\r?\n/)){
   const b=Buffer.from(l.slice(1),'hex');
   if(!b[3])for(let i=0;i<b[0];i++)m.set(b.readUInt16BE(1)+i,b[4+i]);
 }
 return m;
}
(async()=>{
 const cli=await dist.deploy(lab,dist.readArchive(fs.readFileSync(path.join(__dirname,'..','offline',dist.nameFor(dist.pinned.version))),dist.pinned.version));
 const failures=[];let count=0;
 console.log('Test root',lab);
 for(const target of Object.keys(p.devices)){
  const dir=path.join(lab,target);fs.mkdirSync(dir);await mod('templates').create(dir,target);
  const file=path.join(dir,'src','main.c');
  const ids=g.uartOptions(target,1).ids;
  for(const id of ids){
   const opts=g.uartOptions(target,id);
   const combos=latest?[[opts.pins.at(-1).index,opts.sources[0],true]]:exhaustive?
     opts.pins.flatMap(({index})=>opts.sources.flatMap(source=>[true,false].map(irq=>[index,source,irq]))):
     [[opts.pins.at(-1).index,opts.sources[0],true],[0,opts.sources.at(-1),false]];
   for(const [pin,source,irq] of combos){
    const cfg={tab:'uart',target,full:true,hz:irq?45000000:24000000,uart:{id,pin,source,baud:irq?230400:9600,clock:irq?1:12,irq,priority:(id+pin)%4}};
    const name=target+'-U'+id+'-P'+pin+'-T'+source+'-'+(irq?'irq':'poll');
    const u=g.generate(cfg);fs.writeFileSync(file,u.code);
    try{
      const r=await cc.build(await p.snapshot(dir),lab,cli,()=>{},true);
      assert(r.bytes>0);assert.equal(cc.checkHex(r.firmware),r.bytes);
      if(irq){
        const mem=bytes(r.firmware),a=3+8*[0,4,8,17,18,102,103,104,105][id];
        assert([0x02,0x80,0x01].includes(mem.get(a)),'中断向量缺失 0x'+a.toString(16));
      }
      fs.writeFileSync(path.join(lab,name+'.hex'),r.firmware);
      console.log('PASS',name,r.bytes);count++;
    }catch(e){failures.push(name);console.log('FAIL',name,e.message.slice(0,270),String(e.transcript||'').slice(-195));}
   }
  }
 }
 console.log('UART CLI',count,'passed',failures.length,'failed');
 assert.equal(failures.length,0);
})().catch(e=>{console.error(e.stack);process.exitCode=1;});

