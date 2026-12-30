const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const sw=require('./sim/swd'),fl=require('./sim/flash'),oracle=require('./oracle.cjs');
const fixture='sim/sim-flash.bin',cfg='sim/sim-config.txt',trace='sim/sim-trace.txt';
const targets={STC32F12K54:'F874',STC32G12K128:'F7E3',STC32G144K246:'F8D1'};
let packets=0,neg=0;const ops=new Set();
function scenario(id,fault='ok'){
 fs.writeFileSync(cfg,id+' '+fault);fs.writeFileSync(trace,'');
}
function verify(){
 const a=oracle(trace);packets+=a.length;for(const p of a)ops.add(p[1]);fs.writeFileSync(trace,'');return a;
}
async function run(){
 for(const [t,id] of Object.entries(targets)){
  const big=id==='F8D1',isF=id==='F874';
  const c={...fl.defaults(t),method:'swd'};
  const raw=fs.readFileSync((isF?'STC32G12K128':t)+'.hex','utf8');
  const hex=isF?raw:fs.readFileSync(t+'.bank.hex','utf8'),im=sw.image(hex,c);
  const original=Buffer.alloc(0x40000,0xff);
  for(let k=0;k<original.length;k+=253)original[k]=(k&255)^13;
  fs.writeFileSync(fixture,original);
  const expected=Buffer.from(original);
  for(const [a,m] of im.pages)for(const [i,v] of m)expected[a-0xfc0000+i]=v;
  if(!isF){
    scenario(id,'minimum');
    const info=await sw.inspect(t,600);
    assert.equal(info.partition,0);assert.equal(info.limit,big?249856:130048);
    assert.equal(info.begin,big?0xfc3000:0xfe0400);assert.equal(info.end,0xfffe00);
    assert(!verify().some(p=>[0x92,0x93].includes(p[1])));
  }
  scenario(id);
  const {createTask}=require(path.join(process.env.PLUGIN_UNDER_TEST,'task'));
  // Stop at a read boundary, then during a committed erase of a full image.
  const stopBefore=createTask(msg=>{if(!stopBefore.stopping()&&msg.startsWith('双读扇区'))stopBefore.stop();});
  await assert.rejects(sw.program(c,hex,stopBefore),e=>e.code==='MCU_STOP');
  assert(!verify().some(p=>p[1]===0x92||p[1]===0x93));assert.deepEqual(fs.readFileSync(fixture),original);
  const stopDuring=createTask(()=>{}),protect=stopDuring.protect;
  stopDuring.protect=()=>{protect();stopDuring.stop();};
  const r=await sw.program(c,hex,stopDuring);assert(stopDuring.didWrite());
  assert.throws(stopDuring.check,e=>e.code==='MCU_STOP');
  console.log('PASS safe SWD stop before erase and after commit',t);
  assert.equal(r.written,isF?1:2);assert.equal(r.verified,r.written*512);assert.equal(r.running,true);
  assert.deepEqual(fs.readFileSync(fixture),expected);
  const erases=verify().filter(p=>p[1]===0x93).map(p=>p.readUInt32BE(2));
  assert.deepEqual(erases,im.pages.map(p=>p[0]).reverse());assert.equal(erases.at(-1),0xff0000);
  const diff=await sw.program(c,hex);assert.equal(diff.written,0);assert.equal(diff.skipped,r.written);
  assert(!verify().some(p=>p[1]===0x92||p[1]===0x93));
  const replay=await sw.program({...c,swdMode:'first'},hex);assert.equal(replay.written,r.written);verify();
  if(!isF){await sw.program(c,raw);verify();}
  const debug=await sw.open(c);
  try{
   await sw.compare(debug,sw.image(raw,c));
   const bp=big?0xff0020:0xff0016,counter=big?256:64;
   await debug.ask('break '+bp);const hit=await debug.ask('go');assert.equal(hit.pc,bp);assert.equal(hit.bits,2);
   const ram=async()=>(await debug.ram(counter,2)).toString('hex');
   assert.equal(await ram(),'2000');
   for(let i=0;i<5;i++){
    await debug.ask('step');if(i===2)assert.equal(await ram(),'2100');
   }
   assert.equal(await ram(),'2121');
   await debug.ask('go');await debug.ask('halt');
   assert.equal((await debug.ram(big?16383:4095))[0],0);
  }finally{await debug.end();}
  const log=verify();assert(!log.some(p=>[0x92,0x93].includes(p[1])));
  for(const khz of [100,300,600,1000]){
   const l=await sw.open({...c,swdKHz:khz});await l.end();assert.equal(verify()[0][7],[1000,600,300,100].indexOf(khz));
  }
  console.log('PASS',t,erases.map(sw.addr),r.verified,'bytes diff=0 full='+replay.written,'BP + 5 steps + 2 watches; 4 speeds');
  for(const fail of ['wrong','partition','unstable','swap','badpacket','clock','short','erase','verify']){
   if(isF&&fail==='short')continue;
   fs.writeFileSync(fixture,original);scenario(fail==='wrong'?(isF?'F8D1':'F874'):id,fail);
   let error;try{await sw.program(c,hex);}catch(e){error=e.message;}
   assert(error,t+' missed '+fail);
   const p=verify();
   if(['erase','verify'].includes(fail)){
     assert.equal(p.filter(b=>b[1]===0x93).length,1);
     assert.equal(p.filter(b=>b[1]===0x92).length,fail==='erase'?0:1);
   }else{
     assert(!p.some(b=>[0x92,0x93].includes(b[1])),fail);
     assert(fs.readFileSync(fixture).equals(original));
   }
   neg++;
  }
 }
 console.log('PASS',packets,'HID payloads vs STC wasm;',ops.size,'opcodes;',neg,'fault cases');
}
run().catch(e=>{console.error(e);process.exitCode=1});
