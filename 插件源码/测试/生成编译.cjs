'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const mod=n=>require(path.join(__dirname,'..',n)),p=mod('project'),d=mod('distribution'),cc=mod('compiler'),g=mod('generator');
const lab=fs.mkdtempSync(path.join(os.tmpdir(),'stc-gen-'));
const base={tab:'timer',hz:24000000,full:true};
const timer=(id,mode='auto16')=>({id,mode,clock:0,ps:0,value:mode==='auto8'?8:1,unit:mode==='auto8'?'us':'ms',irq:true,start:true,split:true,out:true});
const pin=(port,bit,mode=1,pull=1)=>({port,bit,mode,level:mode===2?-1:1,pull,input:1,speed:1,drive:0,schmitt:1});
(async()=>{
 const cli=await d.deploy(lab,d.readArchive(fs.readFileSync(path.join(__dirname,'..','offline',d.nameFor(d.pinned.version))),d.pinned.version));
 let passes=0,failures=0;
 for (const target of Object.keys(p.devices)){
 const c=g.profile(target),dir=path.join(lab,target);fs.mkdirSync(dir);await mod('templates').create(dir,target);
 const file=path.join(dir,'src','main.c');
 async function build(label,config){
   const o=config.code?config:g.generate({...base,target,...config});
   fs.writeFileSync(file,o.code);
   fs.writeFileSync(path.join(lab,target+'_'+label+'.txt'),o.code);
   try{
    const snap=await p.snapshot(dir),r=await cc.build(snap,lab,cli,()=>{},true);
    assert(r.bytes>0);assert.equal(cc.checkHex(r.firmware),r.bytes);
    fs.writeFileSync(path.join(lab,target+'_'+label+'.hex'),r.firmware);
    if(config.timer?.irq){
      const n=config.timer.id,vector=({0:1,1:3,2:12,3:19,4:20,5:96,6:96,7:97,8:97,9:98,10:98,11:67,17:99,18:99})[n];
      const data=new Map();
      for(const line of r.firmware.trim().split(/\r?\n/)){
        const rec=Buffer.from(line.slice(1),'hex');
        if(rec[3]===0)for(let i=0;i<rec[0];i++)data.set(rec.readUInt16BE(1)+i,rec[4+i]);
      }
      const address=3+8*vector;
      assert([0x02,0x32,0x80,0x01].includes(data.get(address)),'缺少中断向量 '+address.toString(16));
    }
    console.log('PASS',target,label,r.bytes,'B');passes++;
   }catch(e){failures++;console.error('FAIL',target,label,e.message.slice(0,260),String(e.transcript||'').slice(-420));}
 }
 for(const n of c.timers)await build('T'+n,{timer:timer(n)});
 await build('manual',{timer:timer(1,'manual')});
 await build('auto8',{timer:timer(0,'auto8')});
 await build('long',{timer:{...timer(0),unit:'s',value:15}});
 await build('noirq',{timer:{...timer(4),irq:false,out:false,clock:12,ps:4,start:false}});
 const pins=c.ports.flatMap((mask,i)=>[pin(i,0),pin(i,1,2,c.is51?0:2),pin(i,3,3),pin(i,4,0)]);
 await build('gpio',{tab:'gpio',pins});
 const mix=[{timer:timer(0)},{tab:'gpio',pins:[pin(1,0)]},{tab:'delay',delay:{value:1,unit:'ms',factor:1}}].map(s=>g.generate({...base,target,full:false,...s}));
 await build('mixed',{code:'#include <'+c.header+'>\n#include <stdint.h>\n#include <intrins.h>\n'+mix.map(m=>m.code).join('\n')+'\nvoid main()\n{\n    '+mix[1].call+'\n    '+mix[0].call+'\n    while (1) {\n        '+mix[2].call+'\n    }\n}\n'});
 for(const value of [1,1000,50000,1000000])await build('delay'+value,{tab:'delay',delay:{value,unit:'us',factor:1}});
 }
 console.log('CLI',passes,'fails',failures,'in',lab);assert.equal(failures,0);
})().catch(e=>{console.error(e.stack);process.exitCode=1;})
