'use strict';
// Real Arm GCC/GDB and session IPC, local deterministic Cortex-M3 RSP stub. No USB or OpenOCD.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{join}=path;
const {execFileSync,fork}=require('node:child_process'),assert=require('node:assert/strict'),net=require('node:net');
const bin=process.argv[2],profile=process.argv[3];
const root=profile&&fs.realpathSync(profile);
let exe,src=join(__dirname,'../插件源码');
if(root){
  assert.equal(path.dirname(root).toLowerCase(),path.resolve(os.tmpdir()).toLowerCase());
  assert.match(path.basename(root),/^mcu-cli-[a-f0-9]{32}$/);
  const home=join(root,'user/User/globalStorage/lidranger.mcu-assistant/cli');
  const reg=JSON.parse(fs.readFileSync(join(home,'cli.json'),'utf8'));
  src=reg.components.stm.dir;
  assert(path.resolve(src).toLowerCase().startsWith(join(root,'extensions').toLowerCase()+path.sep));
  exe=join(home,'bin/mcu-assistant.exe');
}
const io=require(join(src,'cli-host')),session=require(join(src,'stm32-session'));
async function target(config){
  const samples=new (require('node:events').EventEmitter)();
  const trace=net.createServer(socket=>{
    trace.close();
    let request='';
    socket.on('error',()=>{}).on('data',chunk=>{
      request+=chunk;
      if(!request.endsWith('\x1a'))return;
      const data=[1,2,2,0,0,8000000,1,1,1];
      const range=[...request.matchAll(/read_memory (0x\w+) 32 (\d+)/g)].map(m=>[+m[1],+m[2]]);
      if(range[0][0]===0x20000400){
        assert.deepEqual(range,[[0x20000400,9],[0xe0001000,2]]);
        data.push(0x40000001,999);
      }else{
        assert.deepEqual(range,[[0x20000500,8],[0x20000400,9]]);
        data.unshift(30,1,2,0x0b080101,60,3,4,0x0b000101);
      }
      samples.emit('words',data.join(' '));socket.write('\x1a');request='';
    });
  });
  await new Promise((ok,deny)=>trace.once('error',deny).listen(0,'127.0.0.1',ok));
  const tracePort=trace.address().port;
  const ram=Buffer.alloc(49152),scb=Buffer.alloc(256),flash=Buffer.alloc(262144);
  fs.readFileSync(config.bin||join(config.dir,'text.bin')).copy(flash);
  const nvic=Buffer.alloc(0x400);
  nvic[3]=0x10;nvic[0x103]=0x10;nvic[0x300+28]=0x50;
  scb.writeUInt32LE(0x08000200,8);
  if(!config.bin)flash.writeUInt32LE(config.handler|1,0x200+44*4);
  if(!config.bin)[0x01010001,8,0x20000500,0,0x20000400,0].forEach((v,i)=>flash.writeUInt32LE(v,0x400+i*4));
  const names=[...Array.from({length:13},(_,i)=>'r'+i),'sp','lr','pc','xpsr'];
  const xml='<?xml version="1.0"?><!DOCTYPE target SYSTEM "gdb-target.dtd"><target><architecture>armv7-m</architecture>'+
    '<feature name="org.gnu.gdb.arm.m-profile">'+names.map((n,i)=>'<reg name="'+n+'" bitsize="32" regnum="'+(i===16?25:i)+'" type="'+(i===15?'code_ptr':i===13?'data_ptr':'uint32')+'"/>').join('')+'</feature></target>';
  const regs=Buffer.alloc(68);
  const pc=v=>regs.writeUInt32LE(v,60);
  pc(config.main);regs.writeUInt32LE(0x20000100,52);regs.writeUInt32LE(0xfffffff9,56);regs.writeUInt32LE(0x01000003,64);
  ram.writeUInt32LE(config.main,0x118);ram.writeUInt32LE(0x01000000,0x11c);
  scb.writeUInt32LE(3,4);scb.writeUInt32LE(0x40000000,0x2c);scb.writeUInt32LE(0x02000000,0x28);
  let bp,visits=0;
  function reply(q){
    if(process.env.MCU_RSP_LOG)console.error(q);
    if(q.startsWith('qSupported'))return 'PacketSize=4000;qXfer:features:read+;qXfer:memory-map:read+;hwbreak+';
    if(q.startsWith('qXfer:features:read:target.xml:'))return 'l'+xml;
    if(q.startsWith('qXfer:memory-map:read:'))return 'l<memory-map><memory type="flash" start="0x08000000" length="0x40000"><property name="blocksize">0x800</property></memory><memory type="ram" start="0x20000000" length="0xc000"/></memory-map>';
    if(q==='?')return 'T05thread:1;';
    if(q==='qC')return 'QC1';
    if(q==='qAttached')return '1';
    if(q==='qfThreadInfo')return 'm1';
    if(q==='qsThreadInfo')return 'l';
    if(q==='g')return regs.toString('hex');
    if(q.startsWith('m')){
      const [a,n]=q.slice(1).split(',').map(h=>parseInt(h,16));
      for(const [base,buf] of [[0x08000000,flash],[0x20000000,ram],[0xe000ed00,scb],[0xe000e100,nvic]])
        if(a>=base&&a+n<=base+buf.length)return buf.subarray(a-base,a-base+n).toString('hex');
      return 'E01';
    }
    if(q.startsWith('Z1,')){bp=parseInt(q.split(',')[1],16);return 'OK';}
    if(q.startsWith('z1,')){bp=undefined;return 'OK';}
    if(q==='c'&&!bp&&config.bin){ram.writeUInt32LE(++visits,config.slot);return null;}
    if(q==='c'&&bp&&visits<6){
      pc(bp);ram.writeUInt32LE(++visits,config.slot||0);
      return 'T05hwbreak:;thread:1;';
    }
    if(q==='s'){pc(regs.readUInt32LE(60)+2);return 'T05thread:1;';}
    if(/^[!HTDzZ]/.test(q))return 'OK';
    return '';
  }
  return new Promise((ok,deny)=>{
    const server=net.createServer(sock=>{
      server.close();let text='';
      sock.on('error',()=>{});
      sock.on('data',chunk=>{
        if(chunk.includes(3)){
          const msg='T02thread:1;',sum=Buffer.from(msg).reduce((a,c)=>(a+c)&255,0);
          sock.write('$'+msg+'#'+sum.toString(16).padStart(2,'0'));
          return;
        }
        text+=chunk.toString('ascii');
        while(true){
          const m=/\$([^#]*)#[0-9a-f]{2}/i.exec(text);
          if(!m)return;
          text=text.slice(m.index+m[0].length);
          const out=reply(m[1]);
          if(out===null){sock.write('+');continue;}
          const sum=Buffer.from(out).reduce((a,c)=>(a+c)&255,0);
          sock.write('+$'+out+'#'+sum.toString(16).padStart(2,'0'));
        }
      });
    });
    server.once('error',deny).listen(0,'127.0.0.1',()=>ok({tracePort,samples,image:flash,port:server.address().port,hardware:{comparators:4},stop(){if(server.listening)server.close();}}));
  });
}
async function workflow(dir,part,tool,build){
  const source=join(dir,'Core','Src','main.c');
  fs.writeFileSync(source,'#include <stdint.h>\nvolatile uint32_t ticks;\n__attribute__((noinline)) void tick(void){ticks++;}\nint main(void){for(;;)tick();}\n');
  const image=build('build');
  assert(image.downloadable);
  const {elf,bin:firmware}=image.files;
  const symbols=tool('nm',['--defined-only',elf]);
  const addr=name=>parseInt(symbols.split(/\r?\n/).find(r=>r.endsWith(' '+name)).split(' ')[0],16);
  const child=fork(__filename,process.argv.slice(2),{windowsHide:true});
  try{
    const initial=await new Promise((ok,deny)=>{
      child.once('message',m=>m.error?deny(Error(m.error.message)):ok(m));
      child.once('exit',()=>deny(Error('workflow stub closed')));
      child.send({dir,part,main:addr('main'),slot:addr('ticks')-0x20000000,elf,bin:firmware,
        artifact:image.artifactId,gdb:join(bin,'arm-none-eabi-gdb.exe')});
    });
    const file=join(dir,'steps.json'),out=join(dir,'result.json');
    const step=value=>({points:[{id:'tick',function:'tick'}],timeoutMs:4000,capture:['ticks'],assert:[{expr:'ticks',op:'==',value}]});
    const write=steps=>fs.writeFileSync(file,JSON.stringify({version:1,steps}));
    const preview=()=>build('workflow','check','--file',file).planId;
    const args=(plan,stop)=>['run','--session',initial.session,'--artifact',image.artifactId,'--file',file,'--stop',stop,'--approval','RUN','--plan',plan];
    const error=(exit,...argv)=>{
      try{build('workflow',...argv);}catch(e){
        assert.equal(e.status,exit,e.stdout);return JSON.parse(e.stdout).error;
      }
      assert.fail('expected workflow rejection');
    };
    write([step(1)]);
    const stale=preview();
    write([step(1),step(2)]);
    assert.equal(error(4,...args(stale,initial.stopId)).code,'STALE');
    const first=args(preview(),initial.stopId);
    const success=build('workflow',...first,'--out',out);
    assert(success.passed&&success.steps.length===2);
    assert(success.steps.every(s=>s.points[0].removed&&s.hit==='tick'));
    assert.equal(JSON.parse(fs.readFileSync(out)).job,success.job);
    assert.equal(error(6,...first).code,'STALE_STOP');
    write([step(7),step(4)]);
    const incorrect=args(preview(),success.stopId);
    assert.equal(error(4,...incorrect,'--out',out).code,'OUTPUT');
    const bad=error(11,...incorrect,'--out',join(dir,'failed.json')).details.workflow;
    assert.equal(bad.steps.length,1);
    assert.equal(bad.steps[0].assertions[0].actual,'3');
    assert.equal(bad.state,'failed');assert.equal(bad.targetState,'halted');
    assert.equal(build('workflow','status','--session',initial.session).job,bad.job);
    assert.deepEqual(build('break','list','--session',initial.session).points,[]);
    const legacy=join(dir,'legacy.html');
    assert(build('test','report','--file',out,'--out',legacy).bytes>1000);
    const suiteFile=join(dir,'suite.json');
    const serial=build('serial','open','--port','LOOP','--baud','230400','--approval','TX');
    let finalStop;
    try{
      const input={version:1,name:'固件联测 · 模拟目标',serial:{port:'LOOP',baud:230400},cases:[
        {name:'运行心跳',runMs:850,changed:['ticks'],assert:[{expr:'ticks',op:'>=',value:4}],
          serial:{send:'PING',until:'PING',timeoutMs:550,expect:{equals:'PING'}}},
        {name:'函数断点',steps:[step(5)]}
      ]};
      fs.writeFileSync(suiteFile,JSON.stringify(input));
      const plan=build('test','check','--file',suiteFile);
      assert.equal(plan.approval,'RUN_TX');
      const html=join(dir,'suite.html'),json=join(dir,'suite-result.json');
      const result=build('test','run','--session',initial.session,'--stop',bad.stopId,'--serial',serial.session,
        '--artifact',image.artifactId,'--file',suiteFile,'--plan',plan.planId,'--approval','RUN_TX','--html',html,'--out',json);
      assert.equal(result.totals.passed,2);
      assert.equal(result.cases[0].changes[0].actual,'4');
      assert.equal(result.cases[0].serial.data,'PING');
      assert.equal(result.cases[1].steps[0].hit,'tick');
      assert.equal(result.targetState,'halted');
      assert.equal(build('test','status','--session',initial.session).job,result.job);
      assert.equal(JSON.parse(fs.readFileSync(json)).job,result.job);
      assert(fs.readFileSync(html,'utf8').includes('运行心跳'));
      finalStop=result.stopId;
      console.log('PASS packaged firmware suite: running/interrupt, serial + variable, breakpoint, status and two report formats',html);
    }finally{build('serial','close','--session',serial.session);}
    fs.appendFileSync(source,'\n/* modified */\n');
    assert.equal(error(4,...args(preview(),bad.stopId)).code,'STALE');
    build('debug','close','--session',initial.session,'--stop',finalStop,'--leave','halt');
    console.log('PASS packaged workflow: compiled RCT6 ELF, real GDB, simulated RSP, two stops, fail-fast, report, stale inputs and cleanup');
  }finally{if(child.connected)child.disconnect();child.kill();}
}
async function test(){
  const dir=fs.mkdtempSync(join(root||os.tmpdir(),'arm-debug-')),part='STM32F103RCT6';
  await require(join(src,'stm32-project')).create(dir,'cmsis',undefined,part);
  const tool=(name,args)=>execFileSync(join(bin,'arm-none-eabi-'+name+'.exe'),args,{cwd:dir,windowsHide:true,encoding:'utf8'});
  if(exe){
    const build=(cmd,...args)=>{
      const r=JSON.parse(execFileSync(exe,[cmd,'--project',dir,'--format','json',...args],{encoding:'utf8',windowsHide:true,timeout:120000}));
      assert(r.ok);return r.data;
    };
    const preview=build('check','--events','on');
    const traced=build('build','--events','on');
    assert(traced.events&&traced.downloadable&&preview.events);
    const symbols=tool('nm',['--defined-only',traced.files.elf]);
    const addr=parseInt(/^(\w+) \w EventRecorderInfo$/m.exec(symbols)[1],16);
    assert.equal(require(join(src,'stm32-trace')).descriptor(fs.readFileSync(traced.files.bin),addr,part).count,64);
    const clean=build('build');
    assert(clean.downloadable&&!tool('nm',['--defined-only',clean.files.elf]).includes('EventRecorderInfo'));
    assert.notEqual(traced.artifactId,clean.artifactId);
    await workflow(dir,part,tool,build);
    console.log('PASS RCT6 Debug Event Recorder and regular build, Flash bytes',traced.bytes,clean.bytes);
  }
  fs.writeFileSync(join(dir,'test.c'),'volatile unsigned ticks=1;\nvoid tick(void){ticks++;}\nint main(void){for(;;)tick();}\nvoid TIM2_IRQHandler(void){ticks++;}\n');
  tool('gcc',['-g3','-O0','-mthumb','-mcpu=cortex-m3','-nostdlib','-Wl,--defsym,EventRecorderInfo=0x08000400,-Ttext=0x08000000,-Tdata=0x20000000,-e,main','test.c','-o','test.elf']);
  tool('objcopy',['-O','binary','-j','.text','test.elf','text.bin']);
  const main=parseInt(/^(\w+) T main$/m.exec(tool('nm',['test.elf']))[1],16);
  const handler=parseInt(/^(\w+) T TIM2_IRQHandler$/m.exec(tool('nm',['test.elf']))[1],16);
  const child=fork(__filename,process.argv.slice(2),{windowsHide:true});
  try{
    const initial=await new Promise((ok,deny)=>{
      child.once('message',m=>m.error?deny(Error(m.error.message)):ok(m));
      child.once('exit',()=>deny(Error('stub closed')));
      child.send({dir,part,main,handler,live:true,elf:join(dir,'test.elf'),gdb:join(bin,'arm-none-eabi-gdb.exe')});
    });
    const {session}=initial;
    let stop=initial.stopId;
    async function run(cmd,args={},halted=true){
      const opts={session,...(halted?{stop}:{}),...args};
      if(!exe)return io.request(dir,{cmd,...opts});
      const argv=[...cmd.split(' '),'--project',dir,'--format','json',...Object.entries(opts).flatMap(([k,v])=>['--'+k,v])];
      try{return JSON.parse(execFileSync(exe,argv,{encoding:'utf8',windowsHide:true,timeout:30000})).data;}
      catch(e){throw Object.assign(e,JSON.parse(e.stdout).error);}
    }
    const r=await run('debug registers',{fields:'pc,lr,sp,xpsr'});
    assert.equal(Number(r.registers.pc),main);
    assert.equal((await run('debug memory',{address:'0x20000000',bytes:'4'})).hex,'00000000');
    await assert.rejects(run('debug memory',{address:'0xe000ed28',bytes:'4'}),e=>e.code==='ADDRESS');
    assert.equal((await run('debug disassemble',{address:r.registers.pc,count:'3'})).instructions.length,3);
    const fault=await run('debug fault');
    assert.equal(fault.exception,'HardFault');assert.equal(fault.frame.registers.pc,r.registers.pc);
    assert.deepEqual(fault.causes.map(v=>v.code),['FORCED','DIVBYZERO']);
    const irq=(await run('irq list')).interrupts.find(r=>r.irq===28);
    assert(irq.enabled&&irq.pending&&!irq.active&&irq.priority===5&&irq.valid);
    const ib=await run('irq add',{handler:'TIM2_IRQHandler',once:'on',condition:'ticks > 0'});
    assert.equal(Number(ib.resolved.addr),handler);
    await run('break remove',{point:ib.pointId});
    const {streamId:stream}=await run('trace start',{source:'events'});
    const output=join(dir,'capture.json');
    const capture=await run('trace read',{stream,'duration-ms':'0',...(exe?{out:output}:{})},false);
    if(exe){
      const result=JSON.parse(execFileSync(exe,['trace','report','--file',output,'--format','json'],{encoding:'utf8',windowsHide:true}));
      assert.equal(capture.records,2);assert.equal(result.data.irqRecords,1);assert.equal(result.data.events[0].count,2);
    }else assert.equal(capture.rows[1].delta,30);
    assert.equal((await run('trace read',{stream,'duration-ms':'60'},false)).rows.length,0);
    await run('trace stop',{stream},false);
    await assert.rejects(run('trace read',{stream,'duration-ms':'0'},false),e=>e.code==='STREAM');
    const w=await run('watch add',{expr:'ticks',access:'change',condition:'ticks >= 3'});
    await run('watch remove',{point:w.pointId});
    const b=await run('break add',{location:'test.c:2',condition:'ticks == 4'});
    await run('break remove',{point:b.pointId});
    const point=await run('call add',{function:'tick',condition:'ticks >= 3',hits:'2',once:'on'});
    assert.equal(point.resolved.cond,'ticks >= 3');assert.equal(point.resolved.ignore,'1');assert.equal(point.resolved.disp,'del');
    await run('debug continue');
    const hit=await run('debug wait',{'timeout-ms':'5000'},false);
    assert.notEqual(hit.stopId,stop);assert.equal(hit.reason,'breakpoint-hit');
    await assert.rejects(run('debug registers'),e=>e.code==='STALE_STOP');
    stop=hit.stopId;
    assert.equal((await run('debug eval',{expr:'ticks'})).value,'4');
    assert.deepEqual((await run('break list',{},false)).points,[]);
    await run('debug close',{leave:'halt'});
    console.log('PASS real Arm GCC/GDB, simulated M3, '+(exe?'packaged CLI':'source IPC')+', IRQ/NVIC, Event Recorder, SCB/stack, memory, registers, Thumb, conditional watch/source/function, second qualifying hit and stale stop');
  }finally{if(child.connected)child.disconnect();child.kill();}
}
if(process.send)process.once('message',config=>io.host(config,target,session.controller));
else test().catch(e=>{console.error(e);process.exitCode=1;});
