'use strict';
const assert=require('node:assert/strict'),g=require('../generator'),p=require('../project'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const sample={target:'STC32F12K54',hz:24000000,tab:'timer',timer:{id:0,mode:'auto16',clock:0,ps:0,unit:'ms',value:1,irq:true,start:true,split:true,out:false}};
const timer=(target,id=0,x={},hz=24000000)=>g.generate({...sample,target,hz,timer:{...sample.timer,id,...x}});
const pin=(port,bit,mode=1)=>({port,bit,mode,level:-1,pull:-1,speed:-1,drive:-1,input:-1,schmitt:-1});
const gpio=(target,...pins)=>g.generate({tab:'gpio',target,pins});
const a='STC8A8K64D4',f=sample.target,b='STC32G144K246',k='STC32G12K128';
for(const t of Object.keys(p.devices)){
 const c=g.profile(t);
 assert.equal(c.header,p.devices[t].header);
 const header=process.argv.includes('--no-vendor')?null:fs.readFileSync(path.join(__dirname,'..','offline','include',c.header),'utf8');
 for(const id of c.timers){
   for(const clk of [1,12])for(const val of [200,500,1000])for(const hz of [11059200,24000000]){
     const out=timer(t,id,{clock:clk,value:val,unit:'us'},hz),r=out.calc;
     assert(r.count<=65536&&r.count>0);
     assert.equal(r.load+r.count,65536);assert.equal(r.clk,clk);assert.equal(r.p,1);assert.equal(r.times,1);
     assert.equal(r.ticks,r.times*r.count*r.p*clk);
     assert(Math.abs(val*hz/1e6-r.ticks)<=clk*0.500001);
     if(header!==null&&!(c.is51&&id<=1))assert(header.includes(id===11?'T11PS':'TM'+id+'PS'));
   }
 }
 for(const port of c.ports.keys()){
   for(let bit=0;bit<8;bit++){
     if(!(c.ports[port]&(1<<bit))){assert.throws(()=>gpio(t,pin(port,bit)));continue;}
     for(const mode of [0,1,2,3]){
       const code=gpio(t,pin(port,bit,mode)).code;
       for(const reg of [0,1]){
         const group=g.portName(port)+'M'+reg,set=mode&(1<<reg),val=(1<<bit)^(set?0:255);
         if(header!==null)assert(header.includes(group));assert(code.includes(group+(set?' |= ':' &= ')+'0x'+val.toString(16).toUpperCase().padStart(2,'0')+';'));
       }
     }
   }
 }
}
assert.match(timer(f).code,/TL0 = 0x40;[\s\S]*TH0 = 0xA2;/);
assert.equal(timer(a,0,{clock:12},12000000).calc.load,0xFC18);
assert.equal(timer(a,0,{unit:'s',value:1}).calc.times,32);
assert.equal(timer(f,2,{unit:'khz',value:1}).calc.actual,0.001);
assert.equal(timer(f,0,{mode:'auto8',value:128,unit:'us',clock:12,ps:1}).calc.load,0);
assert.equal(timer(f,0,{value:65536,unit:'us',clock:1,ps:1},1000000).calc.load,0);
assert.throws(()=>timer(a,0,{unit:'s',irq:false}));assert.throws(()=>timer(f,0,{mode:'manual',irq:false}));
assert.throws(()=>timer(k,5));assert.throws(()=>timer(a,0,{ps:2}));assert.throws(()=>timer(b,5,{ps:257}));
assert.throws(()=>timer(b,2,{mode:'manual'}));assert.throws(()=>gpio(b,pin(1,2),pin(5,4)));
assert.throws(()=>gpio(b,pin(1,3),pin(1,7)));assert.throws(()=>gpio(f,pin(1,2)));
assert.throws(()=>gpio(a,{...pin(1,0),pull:2}));
assert.match(gpio(b,{...pin(11,3),level:0}).code,/PBOUT &= 0xF7;/);
assert.match(timer(b,5).code,/T6T5CFG &= 0xF7/);
assert.match(timer(b,18).code,/T18T17CFG &= 0x7F/);
for(const t of [a,f])for(const value of [1,10,100,1000,10000,100000,1000000,45000000,60000000]){
 const d=g.generate({tab:'delay',target:t,hz:24000000,delay:{value,unit:'us',factor:1}});
 const {tail,blocks}=d.calc;
 let total=tail+6;
 for(const b of blocks){
   assert(b.counts.every(n=>n>=1&&n<=255));
   total+=b.counts.reduceRight((v,n)=>n*(v+(t===a?6:5))-1,b.nop);
 }
 assert.equal(total,24*value);assert(!/T[0-9]H|AUXR|TMOD/.test(d.code));
}
assert.throws(()=>g.generate({...sample,hz:0}));assert.throws(()=>g.generate({...sample,target:'__proto__'}));
const Module=require('node:module'),load=Module._load;
let listener,handler,created=0,messages=[],copies=[];
const mock={ViewColumn:{Active:1},workspace:{isTrusted:true},window:{createWebviewPanel(type,title,col,opts){
  assert.equal(type,'stcAssistant.generator');assert.deepEqual(opts.localResourceRoots,[]);created++;
  return {webview:{postMessage:async m=>{messages.push(m);},onDidReceiveMessage(fn){listener=fn;return {dispose(){}};}},
    onDidDispose(){},visible:true,reveal(){}};
}},env:{clipboard:{writeText:async text=>copies.push(text)}}};
Module._load=function(id,...args){return id==='vscode'?mock:load.call(this,id,...args);};
const host=require('../generator-host'),panel=require('../generator-panel');Module._load=load;
const one=panel.html();
const tabs=Array.from(one.matchAll(/<button data-tab="(\w+)"([^>]*)>/g));
assert.deepEqual(tabs.map(m=>m[1]),['delay','gpio','timer','adc','pwm','uart','spi']);
assert.deepEqual(tabs.filter(m=>m[2].includes('aria-pressed="true"')).map(m=>m[1]),['delay']);
assert(one.includes('Content-Security-Policy'));assert(!/innerHTML|eval\(/.test(one));assert.notEqual(one,panel.html());
new (require('node:vm').Script)(one.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
assert.match(one,/id="compat" checked/);
assert.match(one,/id="copyCompat"/);
assert.match(one,/INTERRUPT\(n\).*兼容宏转换/);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stc-generator-'));
fs.writeFileSync(path.join(dir,'stc.json'),JSON.stringify({target:f}));
fs.writeFileSync(path.join(dir,'stc.download.json'),JSON.stringify({target:f,method:'uart',ircHz:12000000}));
(async()=>{
 host.attach({subscriptions:[]},(name,fn,req)=>{assert.equal(name,'generateCode');assert.equal(req,false);handler=fn;},()=>dir);
 await handler();await listener({action:'ready'});assert.equal(messages.at(-1).target,f);assert.equal(messages.at(-1).hz,12000000);
 await handler();assert.equal(created,1);
 for(const part of ['code','call']){
   await listener({action:'copy',epoch:messages.filter(m=>m.type==='project').at(-1).epoch,input:sample,part,text:'fake'});assert.equal(copies.at(-1),g.generate(sample)[part]);
 }
 for(const [format,file] of [['snippet','c'],['module','c'],['module','h'],['example','c']]){
   const input={...sample,format,file};
   await listener({action:'copy',epoch:messages.filter(m=>m.type==='project').at(-1).epoch,input,part:'code',text:'fake'});
   const code=copies.at(-1);assert.equal(code,g.generate(input).code);
   if(file==='c')assert.match(code,/^void Timer0_Isr\(void\) INTERRUPT\(1\)$/m);
   if(format==='snippet')assert.doesNotMatch(code,/#include|main\s*\(/);
   if(format==='module')assert(file==='h'?code.startsWith('#ifndef STC_TIMER0_H'):code.includes('#include "timer0.h"'));
   if(format==='example')assert.match(code,/void main\(void\)/);
 }
 assert.equal(copies.length,6);
 for(const input of [{target:'invalid'},{...sample,format:'invalid'},{...sample,format:'module',file:'../x'},{...sample,compat:1}]){
   await listener({action:'copy',epoch:messages.filter(m=>m.type==='project').at(-1).epoch,part:'code',input});assert.equal(copies.length,6);
 }
 const copyHeader={action:'copy',epoch:messages.filter(m=>m.type==='project').at(-1).epoch,part:'compat',input:sample,text:'fake'};
 await listener({...copyHeader,input:{...sample,compat:false}});assert.equal(copies.length,6);
 await listener(copyHeader);assert.equal(copies.length,7);assert.equal(copies.at(-1),require('../stc-compat').header);
 assert.match(copies.at(-1),/^#define INTERRUPT\(vector\)[ \t]+interrupt vector$/m);
 assert.deepEqual(fs.readdirSync(dir).sort(),['stc.download.json','stc.json']);
 mock.workspace.isTrusted=false;
 await listener(copyHeader);assert.equal(copies.length,7);
 await listener({action:'copy',epoch:messages.filter(m=>m.type==='project').at(-1).epoch,part:'code',input:sample});assert.equal(copies.length,7);
 assert.equal((await host.context()).hz,0);
 console.log('PASS model masks, clock calculations, vector handling, nested delays, code preview and clipboard guard.');
})().catch(e=>{console.error(e);process.exitCode=1;});
