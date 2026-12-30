'use strict';
// Inline DAP frontend. Target state and all breakpoint identities belong to the broker.
const path=require('node:path');
const {request}=require('./session-service');
class Adapter{
  constructor(v,dir,connect,end){
    this.dir=dir;this.connect=connect;this.end=end;
    this.emitter=new v.EventEmitter();this.onDidSendMessage=this.emitter.event;
    this.seq=0;this.tail=Promise.resolve();this.owned=new Map();
  }
  enqueue(fn){
    const task=this.tail.then(fn);
    this.tail=task.catch(()=>{});
    return task;
  }
  send(data){this.emitter.fire({...data,seq:++this.seq});}
  event(event,body={}){this.send({type:'event',event,body});}
  async ask(cmd,args={}){
    if(this.ended||!this.session)throw Error('调试控制已结束。');
    const r=await request(this.dir,{session:this.session,stop:this.stop,cmd,...args});
    if(r.targetState){this.state=r;this.stop=r.stopId;}
    return r;
  }
  stopped(reason){
    this.event('stopped',{threadId:1,reason:reason||(/breakpoint/.test(this.state.reason)?'breakpoint':'pause'),allThreadsStopped:true});
  }
  poll(){
    clearTimeout(this.timer);
    if(this.ended||!this.configured)return;
    this.timer=setTimeout(()=>this.enqueue(async()=>{
      if(this.ended)return;
      const before=this.stop,pending=this.pending;
      try{
        const r=await this.ask('debug status');
        this.pending=!!r.transfer;
        if(pending&&!this.pending)this.onStatus?.('移交已过期，控制权仍在 VS Code');
        if(r.stopId&&before!==r.stopId)this.stopped();
        this.poll();
      }catch(e){
        this.finish(e.code==='TRANSFERRED'?undefined:e,e.code==='TRANSFERRED'?'调试控制已移交给 CLI，保留当前窗口':'');
      }
    }),this.stop?(this.pending?350:8000):220);
  }
  async setPoints(a){
    const source=a.source?.path;
    if(!source)throw Error('断点缺少文件名。');
    const file=path.relative(this.dir,source).replaceAll('\\','/');
    if(!file||file.startsWith('../')||path.isAbsolute(file))throw Error('请选择当前工程的文件。');
    const desired=a.breakpoints||[],key=file.toLowerCase(),old=this.owned.get(key)||new Map();
    const id=p=>JSON.stringify([p.line,p.condition,p.hitCondition,p.logMessage]);
    const keep=new Set(desired.map(id));
    if(!this.stop||this.pending)throw Error('请在暂停且拥有控制权时修改断点。');
    const {points}=await this.ask('break list');
    for(const [k,p] of old){
      if(!points.some(x=>x.pointId===p.pointId))old.delete(k);
      else if(!keep.has(k)){await this.ask('break remove',{point:p.pointId});old.delete(k);}
    }
    this.owned.set(key,old);
    const breakpoints=[];
    for(const b of desired){
      try{
        if(b.logMessage!=null||!Number.isInteger(b.line)||b.line<1)throw Error('不支持日志点或非法行号。');
        if(b.hitCondition!==undefined&&!/^[1-9]\d*$/.test(b.hitCondition))throw Error('命中次数需要正整数。');
        let p=old.get(id(b));
        const location=file+':'+b.line;
        if(!p){
          // Inherited CLI points are never deleted on DAP configuration or detach.
          p=points.find(x=>x.location?.toLowerCase()===location.toLowerCase()&&!x.once&&
            (x.condition||'')===(b.condition||'')&&Number(x.hits||1)===Number(b.hitCondition||1));
          if(!p){
            if(this.inherited&&!this.configured)throw Error('接管时保留原会话断点。要启用此断点，请重新勾选。');
            p=await this.ask('break add',{location,condition:b.condition,hits:b.hitCondition});
            old.set(id(b),p);
          }
        }
        breakpoints.push({verified:true,line:Number(p.resolved?.line)||b.line});
      }catch(e){breakpoints.push({verified:false,line:b.line,message:e.message});}
    }
    return {breakpoints};
  }
  async variables(ref){
    const row=(name,value,type)=>({name:String(name),value:String(value??'—'),type,variablesReference:0});
    if(ref===1)return (await this.ask('debug locals')).variables.map(x=>row(x.name,x.value,x.type));
    if(ref===2)return Object.entries((await this.ask('debug registers')).registers).map(([k,v])=>row(k,v));
    if(ref===3)return ((await this.ask('debug status')).values||[]).map(x=>row(x.expr,x.error??x.value,x.type));
    if(ref===4)return (await this.ask('break list')).points.map(x=>row('#'+x.pointId,x.location||x.expr||x.address));
    return [];
  }
  async dispatch(cmd,a){
    switch(cmd){
      case 'initialize':return {supportsConfigurationDoneRequest:true,supportsConditionalBreakpoints:true,supportsHitConditionalBreakpoints:true};
      case 'attach':case 'launch':{
        const s=await this.connect();
        this.session=s.session;this.state=s;this.stop=s.stopId;this.part=s.part;
        this.inherited=!!s.origin;this.connected=true;
        return {};
      }
      case 'configurationDone':this.configured=true;return {};
      case 'threads':return {threads:[{id:1,name:this.part||'MCU'}]};
      case 'setBreakpoints':return this.setPoints(a);
      case 'setExceptionBreakpoints':return {};
      case 'stackTrace':{
        const r=await this.ask('debug stack');
        const frames=r.frames.map((f,i)=>{
          const file=f.fullname||f.file,full=file&&path.resolve(this.dir,file);
          const rel=full&&path.relative(this.dir,full);
          const source=rel&&!path.isAbsolute(rel)&&!rel.startsWith('..'+path.sep)?{path:full,name:path.basename(full)}:undefined;
          return {id:i+1,name:f.func||f.addr||'MCU',source,line:Number(f.line)||1,column:1,instructionPointerReference:f.addr};
        });
        const first=a.startFrame||0;
        return {stackFrames:frames.slice(first,a.levels?first+a.levels:undefined),totalFrames:frames.length};
      }
      case 'scopes':{
        const list=[['共享监视',3],['断点与观察点',4],['寄存器',2]];
        if(a.frameId===1&&this.part.startsWith('STM32'))list.unshift(['局部变量',1]);
        return {scopes:list.map(([name,variablesReference])=>({name,variablesReference,expensive:false}))};
      }
      case 'variables':return {variables:await this.variables(a.variablesReference)};
      case 'evaluate':{
        if(a.frameId&&a.frameId!==1)throw Error('只支持当前栈帧求值。');
        const r=await this.ask('debug eval',{expr:a.expression});
        return {result:String(r.value),type:r.type,variablesReference:0};
      }
      case 'continue':await this.ask('debug continue');return {allThreadsContinued:true};
      case 'pause':await this.ask('debug pause');return {};
      case 'stepIn':case 'next':case 'stepOut':
        await this.ask('debug step',{kind:a.granularity==='instruction'?'instruction':({stepIn:'into',next:'over',stepOut:'out'})[cmd]});return {};
      case 'disconnect':case 'terminate':await this.stopSession();return {};
      default:throw Error('共享调试不支持 '+cmd);
    }
  }
  handleMessage(m){
    if(m.type!=='request')return;
    void this.enqueue(async()=>{
      const cmd=m.command,reply={type:'response',request_seq:m.seq,command:cmd};
      try{
        const body=await this.dispatch(cmd,m.arguments||{});
        this.send({...reply,success:true,body});
        if(cmd==='attach'||cmd==='launch')this.event('initialized');
        if(['configurationDone','stepIn','stepOut','next','pause','continue'].includes(cmd)){
          if(cmd==='continue')this.event('continued',{threadId:1,allThreadsContinued:true});
          if(this.stop)this.stopped(cmd==='configurationDone'?'entry':cmd==='pause'?'pause':cmd==='continue'?undefined:'step');
          this.poll();
        }
        if(cmd==='disconnect'||cmd==='terminate')this.finish();
      }catch(e){
        this.send({...reply,success:false,message:e.message});
        if(cmd==='attach'||cmd==='launch'||cmd==='disconnect'||cmd==='terminate')this.finish(e);
        else if(['stepIn','stepOut','next','continue'].includes(cmd))this.poll();
      }
    });
  }
  offer(){return this.enqueue(async()=>{
    const r=await this.ask('debug offer',{to:'cli',approval:'HANDOFF'});
    this.pending=true;this.poll();this.onStatus?.('等待 CLI 接收 · 60 秒');
    return r;
  });}
  revoke(){return this.enqueue(async()=>{
    await this.ask('debug revoke');this.pending=false;this.poll();this.onStatus?.('控制权在 VS Code');
  });}
  async stopSession(){
    if(this.ended||!this.session)return;
    if(this.pending)await this.ask('debug revoke');
    const r=await this.ask('debug status');
    if(r.targetState==='running')await this.ask('debug pause');
    await this.ask('debug close',{leave:'halt'});
  }
  finish(error,message){
    if(this.ended)return;
    this.ended=true;clearTimeout(this.timer);this.session=undefined;
    this.event('terminated');this.end(this);this.onClose?.(error,message||'共享调试已结束');
  }
  dispose(){
    void this.enqueue(async()=>{
      try{await this.stopSession();this.finish();}catch(e){this.finish(e);}
      this.emitter.dispose();
    });
  }
}
module.exports={Adapter};
