'use strict';
const assert=require('node:assert/strict');
const spec=require('../cli-spec'),mi=require('../stm32-mi'),session=require('../stm32-session');
const {inspector,breakpointOptions}=require('../stm32-inspect'),{get}=require('../stm32-devices');
const embedded=require('../cli-embedded'),stc=require('../stc-device');
const part='STM32F103RCT6',d=get(part),pc=0x08000100,base=0x20000000;
const fails=(promise,code)=>assert.rejects(promise,e=>e.code===code);
const reject=(exit,code,message)=>{throw Object.assign(Error(message),{code});};
async function main(){
  const required={session:'id',stop:'id'};
  spec.validate('debug memory',{...required,address:'0',bytes:'1'},reject);
  assert.throws(()=>spec.validate('stack set',{bytes:'1'},reject));
  assert.throws(()=>spec.validate('debug disassemble',{...required,address:'0',count:'65'},reject));
  for(const condition of ['a==0\nquit','a()','a=5','a == $pc','++a','*ptr','x[1] > 2; continue','x < 4294967296','a > 010'])
    assert.throws(()=>breakpointOptions({condition}),e=>e.code==='EXPRESSION');
  assert.deepEqual(breakpointOptions({condition:'obj.x[2]>=0xff',hits:'3',once:'on'}),{condition:'obj.x[2] >= 0xff',hits:3,once:true});
  const words=(...nums)=>{const b=Buffer.alloc(4*nums.length);nums.forEach((v,i)=>b.writeUInt32LE(v,i*4));return b;};
  const mem=new Map([[0xe000ed04,words(3)],[0xe000ed24,words(0,0x02008200,0x40000000,0,42,0xabcdef00,0)],
    [base,words(1,2,3,4,5,6,pc,0x01000000)]]);
  let lr=0xfffffffd,notify,badRead=false;
  const sent=[];
  async function send(s){
    sent.push(s);
    if(s==='-gdb-show mem inaccessible-by-default')return {value:'on'};
    if(s.startsWith('-target-select'))notify({kind:'stopped',data:{}});
    if(s==='-data-list-register-names')return {'register-names':['pc','sp','lr','xPSR','psp']};
    if(s.startsWith('-data-list-register-values'))return {'register-values':s.split(' ').slice(2).map(number=>({number,value:'0x'+[pc,base,lr,3,base][number].toString(16)}))};
    if(s.startsWith('-data-read-memory-bytes')){
      const [,a,n]=s.split(' ').map(Number);
      return {memory:[{begin:a,end:a+n,contents:badRead?'ff':(mem.get(a)||Buffer.alloc(n,9)).toString('hex')}]};
    }
    if(s.startsWith('-data-disassemble'))return {asm_insns:[{address:pc,opcodes:'00 bf',inst:'nop'},{address:pc+2,opcodes:'00 f0 00 f8',inst:'bl'}]};
    if(s.startsWith('-break-insert'))return {bkpt:{number:'1',cond:'ticks == 1',disp:'del',ignore:'1'}};
    if(s.includes('sizeof('))return {value:'4'};
    if(s.includes('&('))return {value:'0x20000000'};
    if(s.startsWith('-break-watch'))return {wpt:{number:'12'}};
    if(s.startsWith('-break-info'))return {BreakpointTable:{body:[{type:'hw watchpoint'}]}};
    if(s.startsWith('-break-condition'))throw Error('bad symbol');
    return {};
  }
  const api=inspector(send,d);
  assert.deepEqual((await api.registers({fields:'pc,XPSR,msp'})),{registers:{pc:'0x08000100',xpsr:'0x00000003'},unavailable:['msp']});
  await fails(api.registers({fields:'r0,r0'}),'ARGUMENT');
  await fails(api.registers({fields:'pc;go'}),'ARGUMENT');
  for(const address of [0xe000ed28,d.ramEnd-1,d.flashEnd-1,0xffffffff,'0x100000000','-2','0x0;run']){
    await fails(api.memory({address,bytes:2}),'ADDRESS');
  }
  assert.throws(()=>get('STM32F103CET6'));
  const variants=require('../stm32-devices').list.map(d=>d.ref.slice(9,-1)+'6');
  for(const model of new Set(['C6T6','C8T6','CBT6','RET6','RCT6','ZGT6',...variants])){
    const chip=get('STM32F103'+model),a=inspector(send,chip);
    for(const end of [chip.flashEnd,chip.ramEnd]){
      assert.equal((await a.memory({address:end-1,bytes:1})).hex,'09');
      await fails(a.memory({address:end,bytes:1}),'ADDRESS');
    }
  }
  badRead=true;await fails(api.memory({address:pc,bytes:32}),'READ');badRead=false;
  await fails(api.disassemble({address:pc+1}),'ADDRESS');
  assert.equal((await api.disassemble({address:pc,count:2})).nextAddress,'0x08000106');
  const f=await api.fault({});
  assert.equal(f.frame.stack,'psp');assert.equal(f.frame.registers.pc,'0x08000100');
  assert.equal(f.status.bfar,'0xabcdef00');assert(!('mmfar' in f.status));
  assert.deepEqual(f.causes.map(c=>c.code),['FORCED','PRECISERR','DIVBYZERO']);
  lr=0xfffffff9;assert.equal((await api.fault({})).frame.stack,'msp');
  lr=0;assert.equal((await api.fault({})).frame,null);
  assert.equal((await api.fault({frame:base})).frame.stack,'explicit');
  await fails(api.fault({frame:base+1}),'ADDRESS');
  badRead=true;await fails(api.fault({}),'READ');badRead=false;
  assert.equal(sent.at(-1),'-gdb-set mem inaccessible-by-default on');
  lr=0xfffffff1;mem.get(base).writeUInt32LE(0,28);assert.equal((await api.fault({})).frame,null);
  mem.get(0xe000ed24).writeUInt32LE(0x1000,4);assert.match((await api.fault({})).notes[0],/栈访问/);
  mem.set(0xe000ed04,words(0));assert.equal((await api.fault({})).hardFault,false);
  const original=mi.connect;
  mi.connect=(_,__,cb)=>{notify=cb;return {send,kill(){}};};
  let ctrl;
  try{ctrl=await session.controller({part,elf:'main.elf'},'s',{port:1,hardware:{comparators:1}},async()=>{});}
  finally{mi.connect=original;}
  const {stopId:stop}=await ctrl.status();
  const call=(cmd,o={})=>ctrl.command({cmd,stop,...o});
  for(const cmd of ['debug registers','debug memory','debug disassemble','debug fault'])await fails(call(cmd,{stop:'old'}),'STALE_STOP');
  assert.equal((await call('debug registers')).stopId,stop);
  await fails(call('break add',{location:'main.c:3',condition:'ticks > 1'}),'POINT');
  assert.equal(sent.at(-1),'-break-delete 1');
  await call('call add',{function:'foo',once:'on',hits:'2',condition:'ticks==1'});
  assert.equal(sent.at(-1),'-break-insert -h -t -i 1 -c "ticks == 1" "foo"');
  notify({kind:'stopped',data:{bkptno:'1'}});
  assert.deepEqual((await call('break list')).points,[]);
  await fails(call('debug fault'),'STALE_STOP');
  await assert.rejects(call('watch add',{stop:(await ctrl.status()).stopId,expr:'x',access:'change',condition:'bad==0'}),/bad symbol/);
  assert.equal(sent.at(-1),'-break-delete 12');
  const link={target:'STC32F12K54',info:{edata:4096},ask:async()=>({pc}),ram:async(a,n)=>Buffer.alloc(n,1),
    xram:async(a,n)=>Buffer.alloc(n,2),sfr:async a=>Buffer.from([a])};
  const st=stc.adapter(link,{symbols:[],byPc:new Map()});
  {
    const dev=st;
    const c=await embedded.controller({},'session',dev,async()=>{}),stop=(await c.status()).stopId;
    const run=(cmd,o)=>c.command({cmd,stop,...o});
    await fails(run('break add',{condition:'x == 0'}),'UNSUPPORTED');
    await fails(run('debug fault',{}),'UNSUPPORTED');
    assert.equal((await run('debug registers',{})).registers.acc,'0x000000e0');
    assert.equal((await run('debug memory',{address:0,bytes:2})).hex,'0101');
    await fails(run('debug memory',{address:0xffff,bytes:4}),'ADDRESS');
    assert.equal((await run('debug memory',{address:0,bytes:57,space:'xdata'})).hex,'02'.repeat(57));
  }
  for(const [target,edata,xdata] of [['STC32F12K54',4096,4096],['STC32G12K128',4096,8192],['STC32G144K246',16384,131072]]){
    const adapter=stc.adapter({...link,target,info:{edata}},{symbols:[],byPc:new Map()});
    const c=await embedded.controller({},'session',adapter,async()=>{}),stop=(await c.status()).stopId;
    const memory=(address,space)=>c.command({cmd:'debug memory',stop,address,space,bytes:1});
    assert.equal((await memory(edata-1)).hex,'01');
    await fails(memory(edata),'ADDRESS');
    assert.equal((await memory(xdata-1,'xdata')).hex,'02');
    await fails(memory(xdata,'xdata'),'ADDRESS');
  }
  console.log('PASS advanced debug: MI, conditions, stop freshness, Cortex-M3 faults, F103 bounds, Link1D');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
