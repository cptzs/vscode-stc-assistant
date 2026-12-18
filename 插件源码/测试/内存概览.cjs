'use strict';
// Node 24. Compile real firmware in a fresh temporary directory. No device access.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const project=require('../project'),forms=require('../formats'),cc=require('../compiler'),d=require('../distribution');
const {metrics,enrich}=require('../memory');
const lab=fs.mkdtempSync(path.join(os.tmpdir(),'stc-ram-'));
(async()=>{
  const cli=await d.deploy(lab,d.readArchive(fs.readFileSync(path.join(__dirname,'..','offline',d.nameFor(d.pinned.version))),d.pinned.version));
  for(const [target,chip] of Object.entries(project.devices)){
    const dir=path.join(lab,target);fs.mkdirSync(dir);
    await forms.create(dir,target,'classroom');
    async function compile(text,write=true){
      fs.writeFileSync(path.join(dir,'src','main.c'),'#include <'+chip.header+'>\n'+text+'\n');
      const result=await cc.build(await project.snapshot(dir),lab,cli,()=>{},write);
      const rows=metrics(target,result.memory);
      assert.equal(rows.length,chip.edata?6:5);
      assert.ok(rows.every(r=>Number.isSafeInteger(r.used)&&r.used>=0&&Number.isInteger(r.limit)),JSON.stringify(rows));
      assert.equal(rows.find(r=>r.key==='XDATA').limit,chip.xdata);
      assert.equal(rows.find(r=>r.key==='ROM').limit,chip.rom);
      if(write&&chip.edata)assert(result.debugFile,result.mapError);
      const table=Object.fromEntries(rows.map(r=>[r.key,r]));
      console.log(target,rows.map(r=>r.key+' '+(r.prefix||'')+r.used+'/'+r.limit).join('  '));
      return table;
    }
    const blank=await compile('void main(void){while(1){}}');
    assert.equal(blank.DATA.used,0);assert.equal(blank.IDATA.used,0);
    assert.equal(blank.STACK.prefix,'≤');
    if(!chip.edata){
      assert.equal(blank.DATA.limit,120);assert.equal(blank.IDATA.limit,111);
      assert.equal(blank.STACK.used,2);
      const r=await compile('volatile unsigned char data d[9];\nvolatile unsigned char idata i[11];\nvolatile unsigned char xdata x[17];\nvoid main(void){d[1]=1; i[3]=d[1]; x[0]=i[3]; while(1){}}');
      assert.deepEqual([r.DATA.used,r.IDATA.used,r.XDATA.used],[9,11,17]);
      assert.equal(r.STACK.limit,111);assert(!r.EDATA);
      const bits=await compile('bit flag;\nvolatile unsigned char data v;\nvoid main(void){flag=1; v=flag; while(1){}}');
      assert.deepEqual([bits.DATA.used,bits.DATA.limit],[1,104]);assert.match(bits.DATA.tip,/16 B/);
    }else{
      assert.equal(blank.EDATA.limit,chip.compatible?4096:chip.edata);
      assert.equal(blank.STACK.limit,blank.EDATA.limit-257-blank.EDATA.used);
      const src='volatile unsigned char data a;\nvolatile unsigned int u;\nunsigned int fun(unsigned int x, unsigned int y,unsigned int z){return x+y+z;}\nvoid main(void){while(1){u=fun(u,u,u);}}';
      const r=await compile(src);
      assert.deepEqual([r.DATA.used,r.DATA.limit,r.IDATA.used,r.IDATA.limit],[1,64,target==='STC32G144K246'?8:6,128]);
      assert.deepEqual(await compile(src,false),r);
      assert.equal(r.STACK.limit,r.EDATA.limit-257-r.EDATA.used);
      assert.ok(r.STACK.limit<blank.STACK.limit);
    }
  }
  const t='STC32G12K128',missing={usage:{rom:1,edata:0,xdata:0},warnings:[],text:''};
  enrich(t,missing,{target:'STC32G144K246',rom:1,edata:0,xdata:0,data:20,stack:{need:7,sp:256,available:3839,verdict:'proved'}});
  assert(missing.extra.every(r=>r.used===null));
  for(const [lower,used] of [[true,16],[false,null]]){
    const mem={...missing,usage:{...missing.usage}};
    enrich(t,mem,{target:t,rom:1,edata:0,xdata:0,stack:{need:16,sp:256,available:3839,lower,verdict:'indeterminate'}});
    assert.equal(mem.extra[2].used,used);assert.equal(mem.extra[2].prefix,lower?'≥':'');
  }
  const file=path.join(lab,'stc-compile-info.json');
  fs.writeFileSync(file,JSON.stringify({token:'old',hex:'wrong'}));
  const map=require('../source-map');
  await assert.rejects(map.readInfo(lab,'new','hex'),/不匹配/);
  await assert.rejects(map.readInfo(lab,'old','hex'),/不匹配/);
  console.log('PASS real memory reports, changed C sources, four targets, missing/uncertain and stale reports');
})().catch(e=>{console.error(e.stack,e.transcript?.slice(-330));process.exitCode=1;});
