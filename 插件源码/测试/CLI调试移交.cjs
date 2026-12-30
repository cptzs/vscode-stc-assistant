'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const io=require('../session-service'),bus=require('../operation-bus'),{control}=require('../debug-handoff');
const embedded=require('../embedded-control'),arm=require('../arm-control'),mi=require('../stm32-mi');
const {parse}=require('../mcu-cli'),{Adapter}=require('../shared-adapter');
const approval='HANDOFF',offer=(s,to)=>({cmd:'debug offer',session:s.session,stop:s.stopId,to,approval});
const accept=(ticket,to)=>({cmd:'debug accept',ticket,to,approval});
async function guards(){
  const session=io.random(),stop=io.random();
  let now=0;
  const auth=control(session,'cli',()=>now);
  const stub={status:async()=>({targetState:'halted',stopId:stop}),rotate:()=>io.random()};
  const give=offer({session,stopId:stop},'gui');
  const go=(o,busy=false)=>auth.change(o,stub,()=>busy,()=>true);
  await assert.rejects(go({...give,approval:null}),{code:'APPROVAL'});
  await assert.rejects(go(give,true),{code:'BUSY'});
  await assert.rejects(go({...give,stop:'wrong'}),{code:'STALE_STOP'});
  const first=await go(give);
  now=60001;
  await assert.rejects(go(accept(first.ticket,'gui')),{code:'TICKET'});
  assert.equal(auth.view().transfer,null);
  stub.status=async()=>({targetState:'running'});
  await assert.rejects(go(give),{code:'STALE_STOP'});
  assert.throws(()=>parse(['debug','accept','--ticket','-','--approval','WRITE']),{exit:7});
  assert.equal(parse(['debug','offer','--session',session,'--stop',stop,'--approval',approval]).cmd,'debug offer');
}
function fake(){
  let pc=1,running=false;
  return {
    state:async()=>({running,pc}),frame:line=>({file:'main.c',line}),resolve:()=>5,returnPc:()=>undefined,
    step:async()=>({running:false,pc:++pc}),clear:async()=>{},arm:async()=>{},
    read:async()=>({value:String(pc)}),fresh:async()=>{},registerNames:['pc'],registers:async()=>({pc}),
    go:async()=>({running:running=true}),pause:async()=>({running:running=false,pc})
  };
}
async function trial(part,platform,owner){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mcu-移交 '));
  const orig=mi.connect;
  let stop,initial,closed=0,changed=false;
  const frame={file:'main.c',line:'5',func:'tick'};
  mi.connect=(_,__,notify)=>({send:async cmd=>{
    if(cmd.startsWith('-target-select'))notify({kind:'stopped',data:{frame}});
    if(cmd.startsWith('-break-insert'))return {bkpt:{number:'1',line:'5'}};
    if(cmd.startsWith('-stack-list-frames'))return {stack:[frame]};
    if(cmd.startsWith('-data-evaluate'))return {value:'7'};
    if(cmd.startsWith('-exec-next'))notify({kind:'stopped',data:{frame}});
    return {};
  },kill(){}});
  const config={part,dir,operations:dir,artifact:'original',elf:'main.elf',info:{part,platform},
    fresh:async()=>{if(changed)io.reject('STALE','test');}};
  const call=o=>io.request(dir,o);
  try{
    await io.serve(config,async()=>({...fake(),port:1,hardware:{comparators:4},stop:async()=>closed++}),
      platform==='stm32'?arm.controller:embedded.controller,false,{owner,starting:f=>stop=f,ready:r=>initial=r});
    const other=owner==='cli'?'gui':'cli',session=initial.session;
    const send=(cmd,args={})=>call({session,stop:initial.stopId,cmd,...args});
    await send('watch monitor',{expr:'ticks'});
    await send('break add',{location:'main.c:5'});
    changed=true;await assert.rejects(call(offer(initial,other)),{code:'STALE'});changed=false;
    const one=await call(offer(initial,other));
    await assert.rejects(send('debug continue'),{code:'PENDING'});
    await assert.rejects(send('debug close',{leave:'run'}),{code:'PENDING'});
    await assert.rejects(call(accept(one.ticket,owner)),{code:'TICKET'});
    await assert.rejects(io.request(path.dirname(dir),accept(one.ticket,other)),{code:'SESSION'});
    await send('debug revoke');
    await assert.rejects(call(accept(one.ticket,other)),{code:'TICKET'});
    const next=await call(offer(initial,other));
    const publicData=await bus.query(dir,initial.observationId,'observe');
    assert.equal(publicData.view.transfer.to,other);
    for(const token of [session,initial.stopId,next.ticket])assert(!JSON.stringify(publicData).includes(token));
    const pair=await Promise.allSettled([call(accept(next.ticket,other)),call(accept(next.ticket,other))]);
    assert.equal(pair.filter(r=>r.status==='fulfilled').length,1);
    const second=pair.find(r=>r.value).value;
    assert.equal(second.owner,other);assert.equal(second.values[0].expr,'ticks');
    assert.notEqual(second.session,session);assert.notEqual(second.stopId,initial.stopId);
    await assert.rejects(send('debug status'),{code:'TRANSFERRED'});
    await assert.rejects(send('debug continue',{session:second.session}),{code:'STALE_STOP'});
    assert.equal((await send('break list',{session:second.session})).points.length,1);
    const nextTicket=await call(offer(second,owner));
    const third=await call(accept(nextTicket.ticket,owner));
    assert.equal(third.owner,owner);assert.equal(third.artifact,'original');
    assert.equal(closed,0);
    if(owner==='gui'){
      const replies=[];
      const adapter=new Adapter({EventEmitter:class{fire(m){replies.push(m);}dispose(){}}},dir,async()=>third,()=>{});
      async function dap(command,args){
        adapter.handleMessage({type:'request',seq:1,command,arguments:args});
        await adapter.tail;
        const r=replies.filter(r=>r.type==='response').at(-1);
        assert(r.success,r.message);return r.body;
      }
      await dap('initialize');await dap('attach');
      const existing=await dap('setBreakpoints',{source:{path:path.join(dir,'main.c')},breakpoints:[{line:2},{line:5}]});
      assert.deepEqual(existing.breakpoints.map(p=>p.verified),[false,true]);
      await dap('setBreakpoints',{source:{path:path.join(dir,'main.c')},breakpoints:[]});
      await dap('configurationDone');
      assert((await dap('stackTrace')).stackFrames[0].source.path.endsWith('main.c'));
      assert.equal((await dap('variables',{variablesReference:3})).variables[0].name,'ticks');
      assert.equal((await dap('variables',{variablesReference:4})).variables.length,1);
      await dap('next');assert.notEqual(adapter.stop,third.stopId);
      const r=await adapter.offer(),cli=await call(accept(r.ticket,'cli'));
      adapter.dispose();await adapter.tail;assert.equal(closed,0);
      await call({cmd:'debug close',session:cli.session,stop:cli.stopId,leave:'halt'});
    }else await call({cmd:'debug close',session:third.session,stop:third.stopId,leave:'halt'});
    assert.equal(closed,1);
  }finally{await stop?.();mi.connect=orig;}
}
async function run(){
  await guards();
  for(const [p,f] of [['STM32F103RCT6','stm32'],['STC32F12K54','stc'],['STC32G12K128','stc']])
    for(const owner of ['gui','cli'])await trial(p,f,owner);
  console.log('PASS debug handoff: both owners, three devices, DAP, pending, stale, expiry, double claim and preserved state');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
