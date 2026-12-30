'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const model=require('../generator'),g=require('../peripherals')(require('../peripheral-base'),require('../oled-font.json'),model);
const project=require('../project'),tpl=require('../templates'),dist=require('../distribution'),cc=require('../compiler');
const raw=/\b(?:char|short|int|long|signed|unsigned)\b/;
const typed=src=>assert.doesNotMatch(src,raw);
const include=src=>assert.match(src,/^#include <stdint\.h>$/m);
let checks=0;
function inspect(cfg){
  const run=(format,file='c',part='body')=>g.generate({...cfg,format,file,part});
  const body=run('snippet'),c=run('module'),h=run('module','h'),full=run('example');
  assert(body.headers.includes('stdint.h'));
  assert.doesNotMatch(body.code,/^\s*#include|\bmain\s*\(/m);
  const compat=require('../stc-compat');
  const rawC=g.generate({...cfg,compat:false,format:'module',file:'c'});
  const signatures=/^void (\w+)\(void\) interrupt (\d+)$/gm;
  const hasIsr=!!rawC.code.match(signatures);
  assert.equal(body.hasIsr,hasIsr);assert.equal(body.headers.includes(compat.file),hasIsr);
  assert.equal(c.code.includes('#include "stc_compat.h"'),hasIsr);
  assert.equal(full.code.includes('#include "stc_compat.h"'),hasIsr);
  assert(!rawC.headers.includes(compat.file));assert(!rawC.files?.[compat.file]);
  assert.equal(c.code.replace('#include "stc_compat.h"\n',''),rawC.code.replace(signatures,'void $1(void) INTERRUPT($2)'));
  if(c.files)assert.equal(c.files[compat.file],hasIsr?compat.header:undefined);
  for(const item of [body,c,h,full]){
    typed(item.code);
    if(item.call)typed(item.call);
    if(item!==body)include(item.code);
    if(item.files)for(const src of Object.values(item.files)){typed(src);include(src);}
    checks++;
  }
  if(body.globals){
    const gl=run('snippet','c','globals');
    typed(gl.code);
    assert.doesNotMatch(gl.code,/^\s*#include/m);
    if(cfg.oled){
      assert.match(gl.code,/static uint8_t code oledFont\[570\]/);
      assert.doesNotMatch(body.code,/oledFont\[570\]/);
      assert.match(h.code,/const uint8_t \*str/);
    }
  }
  if(cfg.tab==='pwm')assert.match(c.code,/\(uint32_t\).*permille/);
  if(cfg.tab==='uart')assert.match(h.code,/uint8_t UART\d+_ReadByte\(void\)/);
}
for(const target of g.targets){
 const base={target,hz:24000000,kind:'poll',ea:false};
 include(tpl.main(target));include(tpl.moduleHeader('driver'));include(tpl.fileText('led.h','newH'));include(tpl.fileText('led.c','newC'));
 inspect({...base,tab:'timer',timer:{id:0,mode:'auto16',unit:'s',value:15,clock:0,ps:1,irq:true,start:true,out:false,split:true}});
 inspect({...base,tab:'delay',delay:{value:1,unit:'ms',factor:1}});
 inspect({...base,tab:'gpio',pins:[{port:1,bit:0,mode:1,pull:-1,level:1,input:-1,speed:-1,drive:-1,schmitt:-1}]});
 for(const id of model.uartOptions(target,1).ids)for(const irq of [true,false]){
   const info=model.uartOptions(target,id);
   inspect({...base,tab:'uart',uart:{id,pin:info.pins[0].index,source:info.sources[0],irq,priority:2,clock:0,baud:230400}});
 }
 const spi={...base,tab:'spi',route:1,mode:0,div:16,cs:'22',csMode:'hw',order:'MSB',fill:255,oled:false,dc:'27',rst:'26',len:32,rx:false};
 for(const kind of ['poll','irq','once','loop']){
   inspect({...spi,kind,cs:'20',csMode:'soft'});
   inspect({...base,tab:'adc',kind,speed:7,duty:16,channels:[0,5,8,10],avg:kind==='loop'?128:1,again:false});
 }
 inspect({...spi,oled:true});
 const p=g.plan(target);
 for(const unit of g.pwmOptions(p).units){
   const row=g.pwmOptions(p,unit,false).rows[0];
   for(const irq of [false,true])inspect({...base,tab:'pwm',unit,outputs:[{n:row.n,pin:row.pins[0],mode:'p',low:false,permille:500}],irq,kind:irq?'irq':'poll',fast:false,center:false,highHz:144000000,freq:14400,div:10,start:true});
 }
}
typed(require('../runtime').mathSource);
console.log('PASS',checks,'generated views, module archives, snippet dependencies and template headers');
if(process.argv.includes('--compile'))(async()=>{
 const lab=fs.mkdtempSync(path.join(os.tmpdir(),'stc-width-'));
 const cli=await dist.deploy(lab,dist.readArchive(fs.readFileSync(path.join(__dirname,'..','offline',dist.nameFor(dist.pinned.version))),dist.pinned.version));
 let n=0;
 for(const folder of ['示例工程','Link1D调试','运算示例']){
  for(const target of g.targets){
   const chip=project.devices[target];
   if(folder==='Link1D调试'&&!chip.edata)continue;
   const source=path.resolve(__dirname,'..','..',folder,target),dest=path.join(lab,folder+target);
   fs.cpSync(source,dest,{recursive:true,filter:src=>path.basename(src)!=='build'});
   const snap=await project.snapshot(dest);
   for(const f of snap.files.filter(f=>!f.synthetic))typed(f.content);
   const r=await cc.build(snap,lab,cli,()=>{},true);
   assert(r.bytes&&cc.checkHex(r.firmware)===r.bytes);
   if(chip.edata){
    assert(r.debugFile,r.mapError);
    const expect=folder==='示例工程'?{eventCount:1}:folder==='Link1D调试'?{counter:1,mirror:1}:{value:4,rootResult:2,sineQ15:2};
    for(const [name,bytes] of Object.entries(expect))assert.equal(r.debugMeta.symbols.find(s=>s.name===name)?.bytes,bytes,name);
   }
   n++;
  }
 }
 console.log('PASS',n,'sample builds, HEX checks and STC32 variable widths');
})().catch(e=>{console.error(e,e.transcript||'');process.exitCode=1;});
