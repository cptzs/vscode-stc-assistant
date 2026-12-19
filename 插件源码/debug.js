'use strict';
// VS Code inline DAP. All wire operations are serialized, including the multi-breakpoint slow path.
const v=require('vscode'),path=require('node:path');
const swd=require('./swd'),flash=require('./flash'),project=require('./project');
const maps=require('./source-map'),{Watch}=require('./watch');
const {addr,base}=swd,type='stc-link1d';
async function fresh(map){
  const cfg=project.key(path.join(map.dir,'stc.json'));
  for(const doc of v.workspace.textDocuments){
    if(!doc.isDirty)continue;
    const f=project.key(doc.fileName);
    if(f===cfg||map.files.has(f))throw Error('源码或工程有未保存修改，请保存并重新启动调试。');
  }
  await maps.verify(map.dir,map.meta);
}

class Adapter {
  constructor(link,map,out,release){
    Object.assign(this,{link,map,out,release});
    this.emit=new v.EventEmitter();this.onDidSendMessage=this.emit.event;
    this.seq=1;this.chain=Promise.resolve();this.pc=base;this.running=false;
    this.watch=new Watch(link,map);this.points=new Map();this.nextID=1;
    this.bp=new Map();this.slow=false;
  }
  send(packet){this.emit.fire({...packet,seq:this.seq++});}
  event(event,body={}){this.send({type:'event',event,body});}
  queue(job){
    this.chain=this.chain.then(job).catch(e=>this.fatal(e));
    return this.chain;
  }
  handleMessage(r){
    if(r.type==='request'&&['terminate','disconnect'].includes(r.command))this.ending=true;
    if(r.type==='request')this.queue(async()=>{
      const reply={type:'response',request_seq:r.seq,command:r.command,success:true};
      try{
        const body=await this.request(r.command,r.arguments||{});
        this.send({...reply,body:body||{}});
        if(r.command==='initialize')this.event('initialized');
        if(r.command==='configurationDone'&&this.bp.size===0)this.stopped('entry');
        if(r.command==='stepIn'||r.command==='next')this.stopped(this.stepReason||'step');
        if(r.command==='continue'||(r.command==='configurationDone'&&this.bp.size)){
          this.onStatus?.('Link1D · 正在运行');
          this.event('continued',{threadId:1,allThreadsContinued:true});
          if(this.running)this.poll();else this.hit();
        }
        if(r.command==='pause')this.stopped('pause');
        if(r.command==='disconnect'||r.command==='terminate')this.event('terminated');
      }catch(e){
        this.send({...reply,success:false,message:e.message});
        if(e.message.startsWith('Link1D')||['disconnect','terminate','configurationDone'].includes(r.command))throw e;
      }
    });
  }
  async fatal(e){
    this.out.appendLine('Link1D 调试中断  '+e.message);
    this.fault=e;
    try{await this.finish();}catch{}
    this.event('terminated');
  }
  stopped(reason){
    clearTimeout(this.timer);
    const loc=this.map.byPc.get(this.pc),p=this.bp.get(this.pc);
    const where=(loc?loc.file+' 第 '+loc.line+' 行 · ':'')+'PC '+addr(this.pc);
    this.onStatus?.(({breakpoint:'命中断点',entry:'入口暂停',step:'单步',pause:'已暂停'})[reason]+' · '+where);
    this.out.appendLine('Link1D  '+reason+' · '+where);
    this.event('stopped',{threadId:1,reason,allThreadsStopped:true,description:where,
      ...(reason==='breakpoint'&&p?{hitBreakpointIds:[p.id]}:{})});
  }
  state(s){
    this.running=s.running;
    if(!s.running)this.pc=s.pc;
    this.bits=s.bits;
  }
  hit(){this.stopped(this.bp.has(this.pc)?'breakpoint':'pause');}
  poll(){
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.queue(async()=>{
      if(!this.running||this.closed||this.ending)return;
      if(this.slow){
        // Never patch flash to emulate extra breakpoints. Yield frequently for Pause / Stop.
        for(let i=0;i<8&&!this.ending;i++){
          await this.machine();
          if(this.bp.has(this.pc)){this.slow=false;this.hit();return;}
          this.running=true;
        }
      }else this.state(await this.link.ask('state'));
      if(this.running)this.poll();else this.hit();
    }),this.slow?1:90);
  }
  async machine(){
    this.state(await this.link.ask('step'));
    if(this.running)throw Error('Link1D 单步后 CPU 未暂停。');
  }
  async run(){
    if(this.running)throw Error('CPU 正在运行。');
    await fresh(this.map);
    await this.link.ask('clear');
    if(this.bp.size>1){
      this.out.appendLine('多个断点使用逐指令比对，速度较慢且会改变时序。只留一个断点可使用硬件全速运行。');
      this.slow=this.running=true;return;
    }
    this.slow=false;
    if(this.bp.has(this.pc))await this.machine();
    if(this.bp.size)await this.link.ask('break '+this.bp.keys().next().value);
    this.state(await this.link.ask('go'));
  }
  async halt(){
    clearTimeout(this.timer);
    if(this.slow)this.running=this.slow=false;
    else if(this.running)this.state(await this.link.ask('halt'));
  }
  async step(over,granularity){
    if(this.running)throw Error('请先暂停 CPU。');
    await fresh(this.map);
    this.stepReason='step';
    await this.link.ask('clear');
    const from=this.map.byPc.get(this.pc),start=this.pc,until=Date.now()+4000;
    let resume;
    for(let i=0;i<512&&Date.now()<until;i++){
      if(this.ending)return;
      const op=this.map.ops.get(this.pc);
      if(over&&resume===undefined&&op&&/^(A|L|E)?CALL$/.test(op.op))resume=this.pc+op.len;
      await this.machine();
      if(granularity==='instruction')return;
      if(this.bp.has(this.pc)){this.stepReason='breakpoint';return;}
      if(resume!==undefined){
        if(this.pc!==resume)continue;
        resume=undefined;
      }
      const now=this.map.byPc.get(this.pc);
      if(now&&(!from||now.file!==from.file||now.line!==from.line||this.pc===start))return;
    }
    this.out.appendLine('单步达到指令数或时间上限，已暂停在当前 PC。可在目标行设断点后按 F5。');
  }
  async finish(){
    if(this.closed)return;
    this.closed=true;clearTimeout(this.timer);
    try{
      await this.halt();
      await this.link.ask('clear');
      const r=await this.link.ask('go');
      if(!r.running)throw Error('退出时无法确认 CPU 运行。');
      this.out.appendLine('Link1D  已清除调试断点，CPU 报告运行。');
    }catch(e){this.fault=e;throw e;}
    finally{
      try{await this.link.end();}catch(e){this.fault=e;throw e;}
      finally{this.release();this.onClose?.(this.fault);}
    }
  }
  dispose(){this.ending=true;this.queue(()=>this.finish()).finally(()=>this.emit.dispose());}
  async breakpoints(a){
    const key=project.key(a.source?.path||''),f=this.map.files.get(key);
    const running=this.running;
    if(f&&a.breakpoints?.length)await fresh(this.map);
    if(f&&running)await this.halt();
    const points=[];
    const breakpoints=(a.breakpoints||[]).map(b=>{
      const p=f?.lines.get(b.line);
      let message;
      if(!f)message='当前工程没有编译此文件。';
      else if(b.condition||b.hitCondition||b.logMessage)message='仅支持无条件断点。';
      else if(p===undefined)message='这一行没有独立指令，请在可执行语句上设置断点。';
      if(message)return {verified:false,line:b.line,message};
      const id=this.nextID++;
      points.push([p,{id}]);
      return {verified:true,id,line:b.line,source:f.source,message:addr(p)};
    });
    if(f){
      this.points.set(key,points);this.bp=new Map([...this.points.values()].flat());
      if(running){
        try{await this.run();if(this.running)this.poll();else this.hit();}
        catch(e){this.stopped('pause');throw e;}
      }
    }
    return {breakpoints};
  }
  async request(command,a){
    switch(command){
      case 'initialize':return {supportsConfigurationDoneRequest:true,supportsTerminateRequest:true,
        supportsEvaluateForHovers:true,supportsSteppingGranularity:true,supportsBreakpointLocationsRequest:true};
      case 'launch':case 'setExceptionBreakpoints':return {};
      case 'configurationDone':
        if(this.bp.size)await this.run();
        else if(!this.map.byPc.has(this.pc))await this.step(false);
        return {};
      case 'threads':return {threads:[{id:1,name:this.link.target+' · 251'}]};
      case 'breakpointLocations':{
        const f=this.map.files.get(project.key(a.source?.path||''));
        return {breakpoints:[...(f?.lines.keys()||[])].filter(x=>x>=a.line&&x<=(a.endLine??a.line)).sort((a,b)=>a-b).map(line=>({line}))};
      }
      case 'setBreakpoints':return this.breakpoints(a);
      case 'stackTrace':{
        if(this.running)return {stackFrames:[],totalFrames:0};
        const loc=this.map.byPc.get(this.pc);
        return {stackFrames:[{id:1,name:'PC '+addr(this.pc),line:loc?.line||0,column:loc?1:0,
          ...(loc?{source:loc.source}:{})}],totalFrames:1};
      }
      case 'scopes':return {scopes:this.watch.scopes()};
      case 'variables':
        if(this.running)return {variables:[]};
        await fresh(this.map);
        return {variables:await this.watch.variables(a,this.pc)};
      case 'evaluate':{
        if(this.running)throw Error('请先暂停 CPU。');
        await fresh(this.map);
        const k=String(a.expression||'').trim();
        if(a.context==='repl'){
          const point=/^break\s+(0x[0-9a-f]{6})$/i.exec(k);
          if(point||k==='clear'){
            const p=point?Number(point[1]):undefined;
            if(point&&!this.map.ops.has(p))throw Error('地址不在当前固件的指令表内。');
            this.points.set(':raw',point?[[p,{id:this.nextID++}]]:[]);
            this.bp=new Map([...this.points.values()].flat());
            return {result:point?'下次继续时断在 '+addr(p):'已清除地址断点',variablesReference:0};
          }
        }
        return this.watch.evaluate(k,this.pc);
      }
      case 'continue':await this.run();return {allThreadsContinued:true};
      case 'pause':await this.halt();return {};
      case 'next':case 'stepIn':await this.step(command==='next',a.granularity);return {};
      case 'terminate':case 'disconnect':await this.finish();return {};
      default:throw Error('未支持的调试操作 '+command);
    }
  }
}

async function connect(dir,c,original,res,im,map,reserve,out,step){
  const check=async()=>{
    step.check?.();await fresh(map);
    if(JSON.stringify(await flash.read(dir,c.target))!==original||
       v.workspace.textDocuments.some(d=>d.isDirty&&project.key(d.fileName)===project.key(path.join(dir,flash.file))))
      throw Error('下载参数有更改，请保存后重试。');
  };
  await check();
  step('通过 Link1D 复位目标并核对已烧录程序');
  let link=await swd.connect(c,false,step,s=>out.appendLine(s));
  try{
    try{await swd.compare(link,im,step);}
    catch(e){
      if(e.code!=='STC_FIRMWARE_MISMATCH')throw e;
      const expected=link.info;
      await link.end();link=null;step.check?.();
      const result=await v.window.showWarningMessage(e.message+' 要下载并调试本次编译结果吗？',
        {modal:true,detail:c.target+' · '+dir+'\n'+flash.description(c)+'\n'+
          (c.target.startsWith('STC32G')?'G 系列尚未实板验证，请先备份并核对分区。\n':'')+
          '将覆盖涉及的程序区，保留硬件选项。取消不会写入 Flash。'},'下载并开始调试');
      if(result!=='下载并开始调试')return;
      await check();
      await swd.program(c,res.firmware,step,s=>out.appendLine(s),reserve,expected);
      await check();
      step.check?.();link=await swd.connect(c,false,step,s=>out.appendLine(s));
      if(link.info.uid!==expected.uid||link.info.limit!==expected.limit)throw Error('下载后芯片或分区变化。');
      await swd.compare(link,im,step);
    }
    step.check?.();
    const r=await link.ask('state');
    if(r.running||r.pc!==base)throw Error('CPU 未停在复位入口。');
    return link;
  }catch(e){if(link)await link.end().catch(()=>{});throw e;}
}
function attach(ctx,out,register,compile){
  let active,pending;
  ctx.subscriptions.push(v.debug.registerDebugAdapterDescriptorFactory(type,{
    createDebugAdapterDescriptor(session){
      if(!pending||session.configuration.ticket!==pending.ticket)throw Error('请从“STC助手：启动 Link1D 源码调试”启动。');
      active=pending.adapter;
      pending.step.bindDebug(session,active);pending=null;
      return new v.DebugAdapterInlineImplementation(active);
    }
  }),{dispose(){active?.dispose();}},v.commands.registerCommand('stcAssistant.instructionStep',async()=>{
    const live=v.debug.activeDebugSession;
    if(live?.type===type)await live.customRequest('stepIn',{threadId:1,granularity:'instruction'});
  }));
  register('linkDebug',async(dir,step)=>{
    if(active||pending)throw Error('已有 Link1D 调试会话。');
    const target=(await project.config(dir)).target;
    if(!swd.supported(target))throw Error('Link1D 源码调试仅适用于 支持的 STC32 型号。');
    let c=await flash.read(dir,target);
    const original=JSON.stringify(c);
    flash.validate(c,target,true);
    step.check();
    if(c.method!=='swd'){
      step('等待确认本次使用 SWD 调试');
      const opt=await v.window.showWarningMessage('本次使用 Link1D SWD 调试 '+target+'？',
        {modal:true,detail:'需已启用 SWD 仿真并连接 Link1D。本次将复位目标，忽略 ISP 硬件选项，保留工程设置。未开启仿真时，请先在「下载模式 → 初始化芯片」选择 SWD。'},'继续调试');
      if(!opt)return;
      c={...flash.defaults(target),method:'swd',swdKHz:c.swdKHz,swdMode:c.swdMode,swdReserveKiB:c.swdReserveKiB};
    }
    step.check();const res=await compile(dir,step);step.check();
    if(!res?.firmware||res.target!==target)throw Error('编译不完整。');
    if(!res.debugMeta)throw Error(res.mapError||'未生成源码调试信息，请使用配套 CLI 与编辑器。');
    const reserve=res.snap?.config?.raw?.ide?.eepromSize??0;
    const im=swd.image(res.firmware,c,reserve),map=await maps.bind(dir,im,res.debugMeta);
    if(!map.byPc.size)throw Error('没有可用的源码行。请检查工程源文件和编译优化。');
    let link;
    try{link=await connect(dir,c,original,res,im,map,reserve,out,step);}
    catch(e){if(e.code!=='STC_STOP')out.swdResult?.(dir,c,e);throw e;}
    if(link)out.swdResult?.(dir,c);
    if(!link)return;
    let adapter;
    try{
      step('打开 VS Code 源码调试面板');
      const ticket=require('node:crypto').randomUUID();
      adapter=new Adapter(link,map,out,()=>{if(active===adapter)active=null;});
      pending={ticket,adapter,step};
      const ok=await v.debug.startDebugging(v.workspace.getWorkspaceFolder(v.Uri.file(dir)),
        {name:target+' · Link1D',type,request:'launch',internalConsoleOptions:'neverOpen',ticket});
      if(!ok||pending)throw Error('调试面板启动失败。');
      return {id:link.info.id,bytes:im.bytes,watches:map.symbols.map(s=>s.name),lines:map.meta.lines.length};
    }catch(e){
      pending=null;
      if(adapter){adapter.fault=e;await adapter.queue(()=>adapter.finish());}
      else await link.end().catch(()=>{});
      throw e;
    }
  });
}
module.exports={attach,Adapter,connect};

