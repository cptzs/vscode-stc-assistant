const fs=require('fs'),path=require('path'),assert=require('assert/strict'),mod=m=>require(path.join(path.resolve(__dirname,'..'),m)),cc=mod('compiler'),p=mod('project'),dist=mod('distribution');
const g=mod('peripherals')(mod('peripheral-base'),mod('oled-font.json'),mod('generator')),root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'stc-bus-'));
function vec(hex,v){
 for(let line of hex.trim().split(/\r?\n/)){
 const b=Buffer.from(line.slice(1),'hex'),i=3+v*8-b.readUInt16BE(1);
 if(!b[3]&&i>=0&&i<b[0])return b[4+i];}
}
(async()=>{
 const cli=await dist.deploy(root,dist.readArchive(fs.readFileSync(path.join(path.resolve(__dirname,'..'),'offline',dist.nameFor(dist.pinned.version))),dist.pinned.version));
 console.log('START',root);let fail=0,pass=0;
 for(const target of g.targets){
 const a={target,hz:36000000,tab:'spi',kind:'poll',route:1,mode:0,div:16,cs:'22',csMode:'hw',order:'MSB',fill:255,oled:false,dc:'27',rst:'26',len:32,rx:false,ea:false,speed:7,duty:16,channels:[0,5,8,10],avg:128,format:'module',file:'c',again:false};
 const sets={oled:{oled:true},spi:{mode:1,kind:'loop',len:513,rx:true,ea:true},adc:{tab:'adc',kind:'loop',ea:true}};
 if(process.argv.includes('all'))Object.assign(sets,{oledAlt:{oled:true,route:3,csMode:'drain',cs:'43',dc:'00',rst:'10',format:'example'},spiOnce:{kind:'once',csMode:'soft',cs:'20',len:1,format:'example'},adcOnce:{tab:'adc',kind:'once',channels:[15],avg:1,format:'example'},adcFull:{tab:'adc',kind:'loop',ea:true,channels:g.plan(target).channels,avg:256,format:'snippet'},spiIRQ:{kind:'irq',csMode:'soft',cs:'21',format:'snippet'},spiPol:{ea:true,csMode:'soft',cs:'20',format:'example'},adcIRQ:{tab:'adc',kind:'irq',avg:1},adcPol:{tab:'adc',ea:true,avg:1,format:'example'},combined:{oled:true}});
 for(const [title,param] of Object.entries(sets)){
 const c={...a,...param},dir=path.join(root,target+'-'+title),main=path.join(dir,'src','main.c');
 fs.mkdirSync(dir);await mod('templates').create(dir,target);
 const x=g.generate(c),id=target+' '+title,aw=c.kind==='once'||c.kind==='loop';
 const vectors=title==='combined'?[49,48]:c.oled?[49]:aw?[c.tab==='spi'?49:48]:c.kind==='irq'?[c.tab==='spi'?9:5]:[];
 if(c.format==='example')fs.writeFileSync(main,x.code);
 if(c.format==='snippet')fs.writeFileSync(main,x.inc+x.globals+'\n'+x.code+x.main);
 if(c.format==='module'){
 const docs=title==='combined'?[x,g.generate({...a,...sets.adc})]:[x];
 for(const m of docs)for(const [name,content] of Object.entries(m.files))if(name!=='main.c')fs.writeFileSync(path.join(dir,'drivers',name),content);
 fs.writeFileSync(main,title==='combined'?x.inc+'#include "userlib_oled.h"\n#include "adc.h"\nuint16_t values[4];\nvoid main(void){ USER_OLED_Init(); ADC_Init(); ADC_Start(); while(1) {ADC_Take(values);} }\n':x.files['main.c']);
 }
 try{
 assert.equal((x.texts.example.match(/\bEA\s*=\s*1/g)||[]).length,c.oled||c.ea?1:0);
 const r=await cc.build(await p.snapshot(dir),root,cli,()=>{},true);
 assert(r.bytes>0&&cc.checkHex(r.firmware)===r.bytes);
 for(const v of vectors)assert([1,2,128].includes(vec(r.firmware,v)),'missing vector '+v);
 fs.writeFileSync(path.join(dir,'code.hex'),r.firmware);console.log('PASS',id,r.bytes);pass++;
 }catch(e){console.log('FAIL',id,e.message.slice(0,130),String(e.transcript||'').slice(-190));fs.writeFileSync(path.join(dir,'fail.log'),e.stack+'\n'+String(e.transcript));fail++}
 }
 }
 console.log('END',pass,fail);if(fail)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1})