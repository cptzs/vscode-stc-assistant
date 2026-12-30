'use strict';
// Node 24. No device access. Use the bundled compiler and emulate only the DAP host and SWD wire.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict'),Module=require('node:module');
const root=path.resolve(__dirname,'..'),p=require('../project'),c=require('../compiler'),d=require('../distribution');
const swd=require('../swd'),flash=require('../flash'),maps=require('../source-map'),{Watch}=require('../watch');
const lab=fs.mkdtempSync(path.join(os.tmpdir(),'stc-map-test-'));
const vs={workspace:{textDocuments:[]},EventEmitter:class{fire(){}},window:{}};
const original=Module._load;
Module._load=function(n,...args){return n==='vscode'?vs:original.call(this,n,...args);};
const {Adapter,connect}=require('../debug');Module._load=original;
const out={appendLine:()=>{}},step=()=>{};
const write=(dir,n,x)=>fs.writeFileSync(path.join(dir,n),typeof x==='string'?x:JSON.stringify(x));
const has=(dir,n)=>fs.existsSync(path.join(dir,n));
const main="#include <stdint.h>\n#include \"STC32G.H\"\nsbit LED = P1^0;\nbit running;\nvolatile uint8_t count;\nvolatile uint16_t tick;\nvolatile int16_t diff;\nvolatile uint32_t total;\nuint8_t xdata arr[16];\nvolatile uint16_t samples[4];\nconst uint8_t table[3] = {1,2,3};\nstatic volatile uint8_t independent;\nvoid inc(void);\nvoid main(void)\n{\n    count = 0;\n    running=1;\n    LED=0;\n    tick = 0x1234;\n    for (;;)\n    {\n        ++count;\n        independent=count;\n        inc();\n        arr[3]=count;\n        samples[2] = tick;\n        diff=-12;\n        total=0x33445566UL;\n        LED=running;\n        count=table[1];\n    }\n}";
const helper="#include <stdint.h>\nextern volatile uint8_t count;\nstatic volatile uint8_t independent;\nvoid inc(void)\n{\n    uint8_t j=count+1;\n    static uint8_t last;\n    count=j+2;\n    last=count;\n    independent=last;\n}";
(async()=>{
 let entry;
 if(process.argv.includes('--installed')){
   const home=path.join(process.env.APPDATA,'Code','User','globalStorage','lidranger.stc-assistant');
   entry={...d.pinned,dir:d.location(home,d.pinned)};
   assert(await d.verified(entry,true),'installed STC compiler must match pinned version');
 }else{
   const zip=fs.readFileSync(path.join(root,'offline',d.nameFor(d.pinned.version)));
   entry=await d.deploy(lab,d.readArchive(zip,d.pinned.version));
 }
 const build=async dir=>{
   const snap=await p.snapshot(dir),res=await c.build(snap,lab,entry,()=>{},true);
   assert.ok(res.debugFile,res.mapError);
   const meta=JSON.parse(fs.readFileSync(res.debugFile,'utf8'));assert.deepEqual(JSON.parse(JSON.stringify(res.debugMeta)),meta);
   const cfg={...flash.defaults(meta.target),method:'swd'};
   const im=swd.image(res.firmware,cfg);
   const map=await maps.bind(dir,im,meta);
   return {snap,res,meta,im,map,cfg};
 };
 const file='main.c',loc='build/stc.debug.json';
 for(const target of ['STC32F12K54','STC32G12K128','STC32G144K246']){
   const dir=path.join(lab,target);
   fs.cpSync(path.join(root,'..','Link1D调试',target),dir,{recursive:true});
   const before=await build(dir);
   const original=fs.readFileSync(path.join(dir,file),'utf8');
   const text=original
    .replace('volatile uint8_t counter;', 'volatile uint8_t aaa;\nvolatile uint8_t counter;')
    .replace('counter = 0x20;', 'aaa = 1;\n    counter = aaa + 0x20;');
   write(dir,file,text);
   await assert.rejects(maps.verify(dir,before.meta),/已变化/);
   write(dir,'stc.debug.json','not a valid legacy map');
   const after=await build(dir);
   const get=(test,n)=>[test.meta.lines.find(x=>x.line===n).pcs[0],test.meta.symbols.find(x=>x.name==='counter').address];
   const line=s=>s.split(/\r?\n/).findIndex(row=>row.includes('++counter;'))+1;
   const from=line(original),to=line(text);
   assert(from>0);assert.equal(to,from+2);
   const a=get(before,from),b=get(after,to);
   assert.notEqual(a[0],b[0]);assert.notEqual(a[1],b[1]);
   await assert.rejects(maps.bind(dir,after.im,before.meta),/不属于/);
   console.log('PASS relocation',target,from,a.map(swd.addr),to,b.map(swd.addr));
   const {res,im,map,cfg}=after;
   const originalConfig=JSON.stringify(await flash.read(dir,target));
   let matches=false,choice,attempt=0,uid='12345678';
   const fake={target,info:{uid,limit:91},end:async()=>{},ask:async()=>({running:false,pc:0xff0000})};
   swd.open=async()=>fake;
   swd.compare=async()=>{if(!matches)throw Object.assign(Error('test mismatch'),{code:'STC_FIRMWARE_MISMATCH'});};
   swd.program=async(c,hex,_step,_log,n,expected)=>{assert.equal(expected.uid,uid);assert.equal(hex,res.firmware);attempt++;matches=true;};
   vs.window.showWarningMessage=async()=>choice;
   const launch=()=>connect(dir,cfg,originalConfig,res,im,map,0,out,step);
   if(target==='STC32G12K128'){
     swd.open=async()=>assert.fail('G12 should not open a probe');
     await assert.rejects(launch(),/暂停/);
     choice='下载并开始调试';
     await assert.rejects(launch(),/暂停/);assert.equal(attempt,0);
     console.log('PASS G12 map available offline, launch blocked before probe');
   }else{
     assert.equal(await launch(),undefined);assert.equal(attempt,0);
     choice='下载并开始调试';
     assert.equal(await launch(),fake);assert.equal(attempt,1);
     assert.equal(await launch(),fake);assert.equal(attempt,1);
     vs.workspace.textDocuments=[{fileName:path.join(dir,file),isDirty:true}];
     await assert.rejects(launch(),/未保存/);vs.workspace.textDocuments=[];
     console.log('PASS confirm, cancel, skip and unsaved guard',target);
   }
   write(dir,file,text+'\n bad words @\n');
   await assert.rejects(build(dir));assert.ok(!has(dir,loc));
   console.log('PASS failed compilation retires map',target);
 }
 const dir=path.join(lab,'多模块');
 fs.mkdirSync(dir);fs.mkdirSync(path.join(dir,'drivers'));
 write(dir,'stc.json',{target:'STC32G12K128',sources:['main.c','drivers/helper.c']});
 write(dir,file,main);write(dir,'drivers/helper.c',helper);
 const {map,meta}=await build(dir);
 const ram=Buffer.alloc(4096),external=Buffer.alloc(8192);
 const sym=(n,file)=>meta.symbols.find(s=>s.name===n&&s.file===file);
 const link={target:meta.target,info:{edata:ram.length},ram:async(a,n=1)=>ram.subarray(a,a+n),xram:async(a,n)=>external.subarray(a,a+n),sfr:async a=>Buffer.from([a===144?1:0])};
 const watch=new Watch(link,map);
 assert.equal(sym('running').kind,'bit');
 const flag=sym('running').address;
 ram[32+(flag>>3)]|=1<<(flag&7);
 ram.writeInt16BE(-12,sym('diff').address);
 ram.writeUInt32BE(0x33445566,sym('total').address);
 ram.writeUInt16BE(0x1234,sym('samples').address+4);
 external[sym('arr').address+3]=127;
 ram[sym('independent',file).address]=77;
 ram[sym('independent','drivers/helper.c').address]=88;
 const pcFor=file=>meta.lines.find(x=>x.file===file).pcs[0];
 const pc=pcFor(file),other=pcFor('drivers/helper.c');
 const value=async(n,at=pc)=>parseInt((await watch.evaluate(n,at)).result,10);
 for(const [name,expected] of Object.entries({'samples[2]':4660,'arr[3]':127,'table[1]':2,LED:1,running:1,diff:-12,total:0x33445566,independent:77,'independent@drivers/helper.c':88}))
   assert.equal(await value(name),expected,name);
 assert.equal(await value('independent',other),88);
 await assert.rejects(watch.evaluate('j',other),/固定地址/);
 const arr=await watch.evaluate('samples',pc);assert.equal(arr.indexedVariables,4);
 const list=await watch.variables({...arr,start:2,count:1},pc);
 assert.equal(list.length,1);assert.equal(list[0].evaluateName,'samples[2]');assert.match(list[0].value,/^4660 /);
 await assert.rejects(value('samples[4]'),/越界/);
 await assert.rejects(value('edata[8192]'),/无法/);
 const float=Buffer.alloc(4);float.writeFloatBE(-1.25);
 assert.match((await new Watch({...link,ram:async()=>float},map).variable({name:'example',type:'float',kind:'edata',bytes:4,address:44})).value,/^-1.25 /);
 console.log('PASS bit, sbit, signed, 32-bit, float, flash, XDATA, array paging, two file-static variables');
 const dap=new Adapter(link,map,out,()=>{});
 const bp=async(pc,line=map.byPc.get(pc).line)=>dap.request('setBreakpoints',{source:map.byPc.get(pc).source,breakpoints:[{line}]});
 assert.equal((await bp(pc)).breakpoints[0].verified,true);
 assert.equal((await bp(other)).breakpoints[0].verified,true);assert.equal(dap.bp.size,2);
 let seq=[other];
 link.ask=async cmd=>cmd==='step'?{running:false,pc:seq.shift(),bits:0}:{};
 dap.pc=pc;await dap.run();assert.ok(dap.slow);
 const hit=new Promise(resolve=>{dap.hit=resolve;});dap.poll();
 await hit;assert.equal(dap.pc,other);assert.equal(dap.running,false);
 assert.equal((await bp(pc,1)).breakpoints[0].verified,false);
 dap.bp.clear();
 const call=meta.ops.find(([p,l,op])=>op.endsWith('CALL')&&map.byPc.get(p)?.file===file&&map.byPc.has(p+l)&&map.byPc.get(p+l).line!==map.byPc.get(p).line);
 assert.ok(call,JSON.stringify(meta.ops.filter(x=>x[2].endsWith('CALL'))));
 const [start,len]=call;
 dap.pc=start;seq=[other,start+len];await dap.step(false);assert.equal(dap.pc,other);
 dap.pc=start;seq=[other,start+len];await dap.step(true);assert.equal(dap.pc,start+len);
 console.log('PASS cross-file breakpoints, invalid line, multi-stop, F10 over and F11 into',call[2]);
})().catch(e=>{console.error(e.stack,e.transcript?.slice(0,420));process.exitCode=1;});
