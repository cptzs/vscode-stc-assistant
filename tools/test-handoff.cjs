'use strict';
// Real isolated VS Code and launcher, fake MCU. No board, account or clipboard interaction.
const v=require('vscode'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const wait=ms=>new Promise(ok=>setTimeout(ok,ms)),here=(...xs)=>path.join(__dirname,...xs);
// Check the shipped editor controller and CLI against the same simulated USB bus.
async function verifyProbeRouting(){
  const stm=file=>require(here('stm','extension',file+'.js'));
  const swd=stm('stm32-swd'),cli=stm('stm32-cli'),panel=stm('stm32-panel');
  const part='STM32F103RCT6',dir=here('swd-test'),uid='000000001111111122222222';
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,'mcu.json'),JSON.stringify({schemaVersion:1,part,platform:'stm32',
    build:{owner:'assistant',profile:'Debug'},main:'Core/Src/main.c'}));
  const bus=stm('stm32-probes').parse([
    {id:'USB\\VID_0D28&PID_0204\\ABCD1234',name:'DAPLink'},
    {id:'USB\\VID_0483&PID_3748\\0123456789ABCDEF00000001',name:'STLink'},
    {id:'USB\\VID_0483&PID_374B\\0123456789ABCDEF00000001',name:'ST-Link/V2-1'}
  ]);
  const original={...swd};
  const store=new Map(),ctx={workspaceState:{get:k=>store.get(k),update:(k,v)=>store.set(k,v)},globalStorageUri:v.Uri.file(dir)};
  const step=Object.assign(()=>{},{check(){}});
  try{
    swd.enumerate=async()=>bus;
    swd.operate=async(kind,c)=>{
      assert(['probe','capture'].includes(kind));
      const probe=swd.choose(bus,c.serial);
      return {probe,snapshot:{uid},hardware:{dp:'0x1BA01477',clock:'1000 kHz'}};
    };
    const controller=stm('stm32-debug').controller(ctx,{appendLine(){}});
    const run=(cmd,target)=>cli.hardware({dir,info:{part},opts:{cmd,target},ext:{storage:dir,tools:{}}});
    assert.match(panel.html(stm('stm32-devices').get(part)),/ST-LINK\/V2/);
    await assert.rejects(controller.run(dir,step,'probe'),/多个/);
    const {probes}=await run('probe list');
    assert.equal(probes.length,3);
    assert.equal(probes[2].target,'STLINK-374B-0123456789ABCDEF00000001');
    for(const p of probes){
      await controller.save(dir,{serial:p.target});
      const gui=await controller.run(dir,step,'probe'),agent=await run('params read',p.target);
      assert.equal(agent.target,gui.probe.serial+'@'+uid);
      assert.equal(agent.fields.dp.source,gui.probe.type+' SWD');
    }
    const removed=bus.pop();
    await assert.rejects(controller.run(dir,step,'probe'),/找不到/);
    await assert.rejects(run('params read',removed.target),/找不到/);
    await controller.save(dir,{serial:bus[1].target});
    bus.pop();
    await assert.rejects(controller.run(dir,step,'probe'),/找不到/);
  }finally{Object.assign(swd,original);}
}
async function until(fn,message){
  for(let n=0;n<120;n++){if(fn())return;await wait(80);}
  throw Error(message);
}
exports.run=async()=>{
  const status=here(fs.existsSync(here('work','测试工程'))?'return.txt':'status.txt');
  try{
    const ext=v.extensions.getExtension('lidranger.mcu-assistant'),core=await ext.activate();
    const commands=await v.commands.getCommands(true);
    for(const id of ['debugShared','debugReceive','debugOffer','debugRevoke','debugPoints'])
      assert(commands.includes('mcuAssistant.'+id),id);
    const dir=here('work','测试工程'),part='STC32F12K54';
    const start=!fs.existsSync(dir);
    if(start)await verifyProbeRouting();
    if(start)fs.mkdirSync(dir);
    if(start)await require(here('stc','extension','formats.js')).create(dir,part,'modular');
    const registry=here('user','User','globalStorage','lidranger.mcu-assistant','cli','cli.json');
    await until(()=>fs.existsSync(registry),'no local CLI');
    const reg=JSON.parse(fs.readFileSync(registry,'utf8'));
    assert(reg.exe.toLowerCase().startsWith(here('user').toLowerCase()+path.sep));
    assert(reg.components.stm&&reg.components.stc);
    async function cli(args,ticket){
      const data=await new Promise((ok,no)=>{
        const child=require('node:child_process').execFile(reg.exe,['--project',dir,'--format','json',...args],
          {windowsHide:true,timeout:10000},(error,out)=>error?no(Error(out||error.message)):ok(out));
        child.stdin.end(ticket||'');
      });
      const result=JSON.parse(data);assert(result.ok);return result.data;
    }
    const pipe=await new Promise((ok,no)=>{
      const c=require('node:net').connect('\\\\.\\pipe\\'+path.basename(__dirname),()=>ok(c));
      c.once('error',no);
    });
    const history=()=>fs.readFileSync(path.join(dir,'events.txt'),'utf8').trim().split(/\r?\n/);
    if(start){
      let adapter;
      await core.ui.launchShared(()=>core.ui.run('debug',dir,step=>{
        const bind=step.bindDebug;
        step.bindDebug=(s,a)=>{adapter=a;bind(s,a);};
        return step.share(operations=>require(here('stc','extension','debug-launch.js')).launch(
          here('fixture.cjs'),{platform:'stc',part,dir,operations},{step}));
      }));
      await until(()=>adapter?.configured&&v.debug.activeDebugSession?.type==='mcu-shared','DAP was not initialized');
      const original=v.debug.activeDebugSession;
      assert.equal((await original.customRequest('evaluate',{expression:'ticks'})).result,'1');
      await adapter.enqueue(()=>adapter.ask('watch monitor',{expr:'ticks'}));
      await adapter.enqueue(()=>adapter.ask('break add',{location:'src/main.c:5'}));
      const grant=await adapter.offer();
      const session=await cli(['debug','accept','--ticket','-','--approval','HANDOFF'],grant.ticket);
      assert.equal(session.owner,'cli');assert.equal(session.part,part);
      assert.notEqual(session.hostPid,process.pid);
      await until(()=>!v.debug.activeDebugSession&&!core.ui.busy(),'VS Code did not detach');
      assert.deepEqual(history(),['open '+session.hostPid]);
      pipe.end(JSON.stringify({...session,editor:process.pid})+'\n');
    }else{
      const reply=await new Promise((ok,no)=>{
        let text='';
        pipe.on('error',no).on('data',c=>{text+=c;if(text.includes('\n'))ok(JSON.parse(text));});
      });
      pipe.end();
      assert.notEqual(reply.editor,process.pid);
      const visible=await cli(['debug','list']);
      const live=visible.sessions.find(s=>s.job===reply.observationId);
      assert(live,'Reopened profile did not discover the live session');
      const view=await cli(['debug','observe','--job',live.job]);
      assert.equal(view.view.hostPid,reply.hostPid);
      assert.equal(view.view.transfer.to,'gui');
      assert(!JSON.stringify(view).includes(reply.ticket));
      await core.receiveDebug(dir,reply.ticket);
      await until(()=>v.debug.activeDebugSession?.type==='mcu-shared','Return to DAP failed');
      const received=v.debug.activeDebugSession;
      assert.equal((await received.customRequest('evaluate',{expression:'ticks'})).result,'2');
      assert.equal((await received.customRequest('variables',{variablesReference:3})).variables[0].value,'2');
      assert.equal((await received.customRequest('variables',{variablesReference:4})).variables.length,1);
      assert.deepEqual(history(),['open '+reply.hostPid]);
      await v.debug.stopDebugging(received);
      await until(()=>!v.debug.activeDebugSession&&!core.ui.busy(),'returned DAP did not close');
      assert.deepEqual(history(),['open '+reply.hostPid,'close '+reply.hostPid]);
    }
    fs.writeFileSync(status,'PASS');
  }catch(e){fs.writeFileSync(status,e.stack);throw e;}
};
