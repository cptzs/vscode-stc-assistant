'use strict';
// Run in an MSVC developer PowerShell using Node 24. --boundaries needs no vendor assets.
// Only the temporary, simulated executable is reachable from this test.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..','..'),read=n=>fs.readFileSync(path.join(root,n),'utf8').replace(/\r\n/g,'\n');
const dist=require(path.join(root,'distribution'));
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'stc-hid-lab-'));
process.chdir(scratch);
fs.mkdirSync('sim');fs.mkdirSync('output');
const raw=read('Link1D.cpp');
const selected=(a,b)=>{
 const i=raw.indexOf(a),j=raw.indexOf(b,i);
 if(i<0||j<0)throw Error('Source changed, review test harness before building');
 return raw.slice(i,j);
};
const core=selected('struct Profile {',' void transfer(')+fs.readFileSync(path.join(__dirname,'transport.inc'),'utf8')+selected(' std::vector<BYTE> tx(','int wmain(');
// The simulator tests the dormant protocol in memory. Its transport replaces
// the entire physical discovery path, including the production access gate.
const main=selected('int wmain(','        require(!selected || selected->id!=0xf7e3,');
const end=raw.slice(raw.lastIndexOf('    }catch(const std::runtime_error &e)'));
const sim=raw.slice(0,raw.indexOf('struct File {'))+
 '#include <fstream>\nvoid require(bool ok,const char* why){ if(!ok) throw std::runtime_error(why); }\n'+core+main+
 '        require(prog||debug||clockOnly,"sim-only");\n'+
 '        puts("{\\"event\\":\\"link\\",\\"id\\":\\"34BF:1005\\",\\"input\\":65,\\"output\\":65}");\n'+
 '        constexpr int speeds[]={1000,600,300,100};\n'+
 '        Link tool(nullptr);tool.session(speeds[index],static_cast<BYTE>(index),prog,*selected,clockOnly);\n        return 0;\n'+end;
assert(!/findLink|CreateFileW|ReadFile\(|WriteFile\(|HidD_|SetupDi/.test(sim));
assert.match(raw,/require\(!selected \|\| selected->id!=0xf7e3,"g12-swd-suspended"\);\s+auto path=findLink\(\);/);
fs.writeFileSync('fixture.cpp',sim.replace('Sleep(80);','Sleep(1);').replace('Sleep(25);','Sleep(1);'));
execFileSync('cl.exe',['/nologo','/W4','/WX','/MT','/utf-8','/O2','/std:c++17','/EHsc','/Fe:sim\\Link1D.exe','fixture.cpp','/link','/INCREMENTAL:NO'],{stdio:'inherit'});
const hash=dist.sha(fs.readFileSync('sim/Link1D.exe'));
assert.notEqual(hash,require(path.join(root,'link')).expected);
for(const f of fs.readdirSync(root).filter(f=>/\.(?:js|cjs|json)$/.test(f))){
 const content=read(f);
 fs.writeFileSync(path.join('sim',f),f==='link.js'?content.replace(/const expected='[0-9a-f]{64}'/,"const expected='"+hash+"'"):content);
}
for(const f of ['oracle.cjs','simulate.cjs'])fs.copyFileSync(path.join(__dirname,f),f);
// Test both the public restriction and protocol algorithms without linking
// the simulated executable to any USB or HID device API.
const simPolicy=require(path.join(scratch,'sim/stc-interfaces'));
assert.match(simPolicy.accessBlock('STC32G12K128','swd'),/暂停/);
const physicalAccess=simPolicy.accessBlock;
simPolicy.accessBlock=(part,method,next)=>method==='swd'&&!next?'':physicalAccess(part,method,next);
process.env.PLUGIN_UNDER_TEST=root;
process.env.SITE18=process.env.SITE18||path.join(root,'offline','site');
(async()=>{
 if(process.argv[2]==='--boundaries'){
   const layout=require(path.join(root,'layout'));
   // Replay all 256 values using production C++ bounds, including the full
   // sector exclusion at the end. Independently compare ISP and JS consumers.
   const cpp='#include <windows.h>\n#include <cstdio>\n#include <stdexcept>\n#include "newisp/assistant_options.h"\n'+
     'void require(bool ok,const char* why){if(!ok)throw std::runtime_error(why);}\n'+
     selected('struct Profile {','class Link {')+
     'struct Check { static constexpr unsigned code=0xff0000,sector=512;const Profile* model;unsigned limit=0,begin=0,end=0;BYTE partition=0;\n'+
     selected(' void bounds(BYTE value){',' void range(unsigned addr)')+
     '};int main(){for(auto &p:targets)for(unsigned v=0;v<256;v++){Check c{&p};bool ok=true;try{c.bounds(BYTE(v));}catch(const std::runtime_error&){ok=false;}'+
     'printf("%04X %u %u %u %u %u %u\\n",p.id,v,newisp::AssistantCodeSize(static_cast<uint16_t>(p.id),BYTE(v)),unsigned(ok),c.limit,c.begin,c.end);}}';
   fs.writeFileSync('bounds.cpp','#define NOMINMAX\n'+cpp);
   execFileSync('cl.exe',['/nologo','/utf-8','/std:c++17','/EHsc','/I'+path.resolve(root,'../tools/newisp/include'),'bounds.cpp'],{stdio:'inherit'});
   const rows=execFileSync(path.join(scratch,'bounds.exe'),{encoding:'utf8'}).trim().split(/\r?\n/);
   assert.equal(rows.length,768);
   const targets={F874:'STC32F12K54',F7E3:'STC32G12K128',F8D1:'STC32G144K246'};
   for(const row of rows){
     const [id,...rest]=row.split(' '),[partition,isp,ok,limit,begin,end]=rest.map(Number);
     const t=targets[id],p=layout.profile(t);
     const valid=isp>0&&isp%512===0&&(!p.low||isp>=65536);
     assert.equal(Boolean(ok),valid,row);
     const info={id,partition,limit,begin,end,uid:id.toLowerCase()+'0304050607',timing:24,khz:600,edata:p.edata};
     if(!ok){assert.throws(()=>layout.device(t,info,600));continue;}
     assert.equal(isp,limit);
     assert.deepEqual(layout.device(t,info,600),{begin,end});
   }
   const sw=require(path.join(scratch,'sim/swd'));
   const cli=require(path.join(scratch,'sim/stc-device'));
   const flash=require(path.join(scratch,'sim/flash'));
   fs.writeFileSync('sim/sim-flash.bin',Buffer.alloc(0x40000,255));
   for(const [id,t] of Object.entries(targets)){
     const p=layout.profile(t);
     fs.writeFileSync(flash.file,JSON.stringify({...flash.defaults(t),method:'swd',swdKHz:600}));
     for(const mode of ['ok','minimum','short','partition','unstable','swap-limit']){
       if(!p.low&&mode==='short')continue;
       fs.writeFileSync('sim/sim-config.txt',id+' '+mode);
       fs.writeFileSync('sim/sim-trace.txt','');
       if(mode==='ok'||p.low&&mode==='minimum'){
         const r=await sw.inspect(t,600);
         assert.equal(r.limit,p.rom-(mode==='minimum'?p.step:p.low?8192:512));
         assert.equal(r.begin,p.low?0x1000000-r.limit:0xff0000);
         assert.equal(r.end,p.low?0xfffe00:0xffd600);
         const opts={cmd:'target inspect',target:'link1d'};
         const ctx={dir:scratch,opts,info:{part:t},ext:{},log:()=>{}};
         await assert.rejects(cli.hardware(ctx),{exit:7});
         opts.approval='RESET';
         const snap=await cli.hardware(ctx);
         assert.equal(snap.partition,r.partition);assert.equal(snap.id,id);
         assert.equal(snap.target,'link1d@'+r.uid+'@'+r.limit);
         assert.equal(snap.begin,r.begin);assert.equal(snap.endExclusive,r.end);
         assert.equal(snap.eepromBytes,p.rom-r.limit);
         const params=await cli.hardware({...ctx,opts:{...opts,cmd:'params read'}});
         assert.equal(params.fields.eepromKiB.value,(p.rom-r.limit)/1024);
       }else await assert.rejects(sw.inspect(t,600));
       const trace=fs.readFileSync('sim/sim-trace.txt','utf8').trim().split(/\r?\n/).map(line=>Buffer.from(line,'hex')[1]);
       assert(trace.includes(0x89));assert(!trace.some(op=>op===0x92||op===0x93));
     }
     // Simulate a write only in the scratch executable. Check that the same
     // partition is revalidated before erase and after reconnect.
     fs.writeFileSync('sim/sim-config.txt',id+' '+(p.low?'minimum':'ok'));
     fs.writeFileSync('sim/sim-trace.txt','');
     const c={...flash.defaults(t),method:'swd',swdKHz:600};
     const hex=':03000000020003F8\n:00000001FF\n';
     const old=Buffer.alloc(0x40000,0x5a);
     fs.writeFileSync('sim/sim-flash.bin',old);
     const info=await sw.inspect(t,600);
     await assert.rejects(sw.program(c,hex,undefined,undefined,0,{...info,limit:info.limit-512}),/分区已变化/);
     assert(fs.readFileSync('sim/sim-flash.bin').equals(old));
     const out=await sw.program(c,hex,undefined,undefined,0,info);
     assert.equal(out.verified,512);assert.equal(out.written,1);assert.equal(out.running,true);
     old.set([2,0,3],0x30000);
     assert(fs.readFileSync('sim/sim-flash.bin').equals(old));
     const operations=fs.readFileSync('sim/sim-trace.txt','utf8').trim().split(/\r?\n/).map(line=>Buffer.from(line,'hex')[1]);
     assert.equal(operations.filter(op=>op===0x93).length,1);
   }
   const t='STC32G12K128',uid='f7e30304050607',hex=':03000000020003F8\n:00000001FF\n';
   const c={...flash.defaults(t),method:'swd',swdKHz:100,swdReserveKiB:1};
   const blank=Buffer.alloc(0x40000,255);
   const setup=fault=>{
     fs.writeFileSync('sim/sim-config.txt','F7E3 g12-'+fault);
     fs.writeFileSync('sim/sim-flash.bin',blank);
     fs.writeFileSync('sim/sim-trace.txt','');fs.writeFileSync('sim/sim-restored.txt','');
   };
   const trace=()=>fs.readFileSync('sim/sim-trace.txt','utf8').trim().split(/\r?\n/).filter(Boolean).map(s=>Buffer.from(s,'hex'));
   const noFlash=()=>{
     assert(!trace().some(b=>[0x92,0x93,0x84].includes(b[1])));
     assert(fs.readFileSync('sim/sim-flash.bin').equals(blank));
   };
   const restored=()=>assert.equal(fs.readFileSync('sim/sim-restored.txt','utf8').trim().split(/\r?\n/).filter(Boolean).length,trace().filter(b=>b[1]===0x80).length);
   setup('ok');
   const info=await sw.inspect(t,600);
   assert.equal(info.temporary24,true);assert.equal(info.timing,0);assert.equal(info.limit,130048);
   assert(!trace().some(b=>b[1]===0x8f));noFlash();restored();
   const dry=(input,speed='100')=>require('node:child_process').spawnSync(path.resolve('sim/Link1D.exe'),['--clock-check',speed,t],{cwd:'sim',encoding:'utf8',input:input+'\n'});
   assert.match(dry('clock '+uid+' 130048','600').stdout,/clock-speed/);
   await assert.rejects(sw.program({...c,swdKHz:600},hex),/clock-speed/);
   assert(!trace().some(b=>b[1]===0x8f));noFlash();restored();
   for(const wrong of ['put 0 a b','clock '+uid+' 65536','clock f7e30000000000 130048','go']){
     setup('ok');assert.equal(dry(wrong).status,2);noFlash();restored();
     assert(!trace().some(b=>b[1]===0x8f));
   }
   setup('ok');
   const trial=dry('clock '+uid+' 130048\nput 0 a b');
   assert.equal(trial.status,0,trial.stdout);
   const events=trial.stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s));
   const proof=events.find(e=>e.event==='clock-checked');
   assert.equal(events.at(-1).event,'closed');assert.equal(proof.restored,true);
   assert.equal(proof.original.irTrim,0xaa);assert.equal(proof.original.ircBand,0x81);
   assert.equal(proof.temporary.irTrim,0x48);assert.equal(proof.temporary.ircBand,0x82);
   assert.equal(proof.original.vrTrim,0x20);assert.equal(proof.temporary.vrTrim,0x1c);
   assert(!trace().some(b=>b[1]===0x8f));noFlash();restored();
   assert.deepEqual(trace().filter(b=>b[1]===0x91&&b.readUInt32BE(2)===0x9d).map(b=>b[7]),[0x82,0x81]);
   assert.match(trial.stderr,/switch op=91 addr=00009F/);assert.match(trial.stderr,/restore op=91 addr=00009D/);
   assert.deepEqual(trace().filter(b=>b[1]===0x91&&b[5]!==0xba).map(b=>[b[5],b[7]]),
     [[0x9f,0x48],[0xa6,0x1c],[0x9d,0x82],[0xf5,24],[0x9d,0x81],[0xa6,0x20],[0x9f,0xaa],[0xf5,1]]);
   const oracle=fs.existsSync(path.join(process.env.SITE18,'swd_core.wasm'))?require(path.join(scratch,'oracle.cjs')):null;
   if(oracle)console.log('PASS dry-run HID vs wasm',oracle('sim/sim-trace.txt').length);
   setup('lost');
   const lost=dry('clock '+uid+' 130048');
   assert.match(lost.stdout,/register-restore-failed/);assert.match(lost.stderr,/failure switch: sim-lost/);
   assert.match(lost.stderr,/verified clock=0/);noFlash();
   setup('ok');
   const submit=()=>sw.program(c,hex,undefined,undefined,0,info);
   const res=await submit();
   assert.equal(res.clockCheck.restored,true);assert.equal(res.verified,512);assert(res.running);
   assert.deepEqual(trace().filter(b=>b[1]===0x93).map(b=>b.readUInt32BE(2)),[0xff0000]);restored();
   if(oracle)console.log('PASS simulated temporary clock download HID vs wasm',oracle('sim/sim-trace.txt').length);
   fs.writeFileSync('sim/sim-trace.txt','');fs.writeFileSync('sim/sim-restored.txt','');
   assert.equal((await submit()).written,0);assert(!trace().some(b=>b[1]===0x8f));restored();
   for(const fault of ['fine','div','invalid','vr','change','wrongvr','mismatch','tps','restore','verify']){
     setup(fault);
     await assert.rejects(submit(),fault==='restore'?/register-restore-failed/:fault==='verify'?/write-check-failed/:/本次未擦写/);
     if(fault!=='verify')noFlash();
     if(fault!=='restore')restored();
   }
   console.log('PASS G12 raw 81/00/AA, factory 28/48/7B, read-only inspect, bound clock trial, one sector + independent verify, skip, ten faults');
   setup('high');
   const high=await sw.inspect(t,600);
   assert.equal(high.timing,0);assert.equal(high.temporaryMHz,35);assert.equal(high.temporaryTrim,0x43);
   assert.equal(high.irTrim,0x45);assert.equal(high.ircBand,0x83);
   assert.throws(()=>layout.device(t,{...high,temporaryTrim:0x45},600));
   assert.throws(()=>layout.device(t,{...high,ircBand:0x82},600));
   const fast={...c,swdKHz:600};
   fs.writeFileSync(flash.file,JSON.stringify(fast));
   const ctx={dir:scratch,opts:{cmd:'target inspect',target:'link1d',approval:'RESET'},info:{part:t},ext:{},log:()=>{}};
   const snap=await cli.hardware(ctx);
   assert.equal(snap.writeTiming,'temporary-35mhz-check-required');assert.equal(snap.requiredSwdKHz,100);
   assert.equal(snap.irTrim,high.irTrim);assert.equal(snap.temporaryTrim,high.temporaryTrim);
   assert(!trace().some(b=>b[1]===0x8f||b[1]===0x91&&b[5]!==0xba));noFlash();restored();
   setup('high');
   const highTrial=dry('clock '+uid+' 130048');
   assert.equal(highTrial.status,0,highTrial.stdout);
   const highProof=highTrial.stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s)).find(e=>e.event==='clock-checked');
   assert.deepEqual(highProof.temporary,{ircBand:0x83,irTrim:0x43,vrTrim:0x18,iapTps:35});
   assert.equal(highProof.original.irTrim,0x45);assert.equal(highProof.restored,true);
   assert.deepEqual(trace().filter(b=>b[1]===0x91&&b[5]!==0xba).map(b=>[b[5],b[7]]),
     [[0x9f,0x43],[0xf5,35],[0x9f,0x45],[0xf5,1]]);
   noFlash();restored();
   if(oracle)console.log('PASS dynamic 35 MHz trial frames',oracle('sim/sim-trace.txt').length);
   setup('high');
   const highSubmit=()=>sw.program(fast,hex,undefined,undefined,0,high);
   const flashed=await highSubmit();
   assert.equal(flashed.written,1);assert.equal(flashed.verified,512);assert(flashed.running);restored();
   assert.equal(fast.swdKHz,600);assert.equal(flashed.khz,100);
   assert.deepEqual(trace().filter(b=>b[1]===0x80).map(b=>b[7]),[1,3,3]);
   assert(!trace().some(b=>b[1]===0x8f||b[1]===0x91&&[0x9d,0xa6].includes(b[5])));
   if(oracle)console.log('PASS dynamic 35 MHz programming frames',oracle('sim/sim-trace.txt').length);
   for(const fault of ['above','below','vr','changed','swap','mismatch','restore']){
     setup('high-'+fault);
     await assert.rejects(highSubmit(),fault==='restore'?/register-restore-failed/:fault==='changed'?/时钟已变化/:
       ['above','below','vr'].includes(fault)?/unknown-timing.*IRCBAND=0x83/:/本次未擦写/);
     noFlash();if(fault!=='restore')restored();
   }
   console.log('PASS G12 83/00/45, VR 18, exact 43 trial, 600 to 100 kHz reconnect, sector readback and 7 failures');
   console.log('PASS native SWD/ISP/JS 768 partition bytes, CLI inspect & params, unstable reads, simulated one-sector write & reconnect on three targets');
   return;
 }
 const bytes=fs.readFileSync(path.join(process.env.HID_ASSETS||path.join(root,'offline'),dist.nameFor(dist.pinned.version)));
 const entry=await dist.deploy(scratch,dist.readArchive(bytes,dist.pinned.version));
 for(const t of ['STC32G12K128','STC32G144K246']){
   const src=path.join(root,'..','Link1D调试',t,'main.c');
   fs.copyFileSync(src,t+'.c');
   const at=t==='STC32G12K128'?'0xfe4000':'0xfc8000';
   fs.writeFileSync('bank.c','const unsigned char table[4] _at_ '+at+' = {7,8,9,10}; volatile unsigned char i; void main(void){for(;;){ i=table[i&3]; }}\n');
   for(const [source,hex] of [[t+'.c',t+'.hex'],['bank.c',t+'.bank.hex']]){
     await dist.execute(entry,scratch,scratch,[source,'output/'+hex,'--target',t,'--verbose']);
     fs.copyFileSync('output/'+hex,hex);
   }
 }
 console.log('Fixture in '+scratch);
 require(path.join(scratch,'simulate.cjs'));
})().catch(e=>{console.error(e.message,e.transcript||'');process.exitCode=1;});
