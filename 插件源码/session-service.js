'use strict';
// One process per target. Debug sessions bind to a project, serial sessions to a CLI registration.
const net=require('node:net'),crypto=require('node:crypto');
const random=()=>crypto.randomBytes(20).toString('hex');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const pipe=(id,serial)=>'\\\\.\\pipe\\mcu-'+(serial?'serial-':'debug-')+hash(serial?id:id.slice(0,16));
function reject(code,message,exit=6){throw Object.assign(Error(message),{code,exit});}
const error=e=>({message:e.message,exit:e.exit||8,code:e.exit?e.code:'DEBUG'});
function detached(entry){
  const {spawn}=require('node:child_process');
  return spawn(process.execPath,[entry],{windowsHide:true,detached:true,stdio:['ignore','ignore','ignore','ipc'],
      env:{...process.env,ELECTRON_RUN_AS_NODE:'1',NODE_OPTIONS:'',NODE_PATH:''}});
}
function request(dir,opts,serial=false,signal){
  const key=opts.cmd==='debug accept'?opts.ticket:opts.session;
  if(!require('./debug-handoff').valid(key))reject('SESSION','会话标识无效。');
  return new Promise((resolve,deny)=>{
    const socket=net.connect(pipe(key,serial));
    let text='';
    socket.setEncoding('utf8').setTimeout(90000,()=>socket.destroy(Error('会话响应超时。')));
    if(signal){
      const abort=()=>socket.destroy(Error('请求已取消。'));
      socket.once('close',()=>signal.removeEventListener('abort',abort));
      signal.addEventListener('abort',abort,{once:true});
      if(signal.aborted)abort();
    }
    socket.on('connect',()=>socket.write(JSON.stringify({dir,opts})+'\n'));
    socket.on('error',e=>deny(Object.assign(Error(serial?'串口会话不可用，可能已关闭、断开或过期。':'调试会话不可用。'+e.message),{exit:6,code:'SESSION'})));
    socket.on('data',chunk=>text+=chunk);
    socket.on('end',()=>{
      try{
        const reply=JSON.parse(text);
        if(reply.error)deny(Object.assign(Error(reply.error.message),reply.error));else resolve(reply);
      }catch(e){deny(e);}
    });
  });
}
async function serve(config,attach,controller,serial=false,callbacks={}){
  const host={hostPid:process.pid,origin:callbacks.owner||'cli',idleTimeoutSeconds:600};
  const id=random(),control=require('./debug-handoff').control(id,callbacks.owner);
  let active=0;
  const busy=()=>!!(active||jobs?.busy()||tests?.busy()||ctrl?.busy?.());
  let overview,snapshot;
  function remember(r){
    if(r?.targetState)snapshot={targetState:r.targetState,reason:r.reason,time:new Date().toISOString(),line:r.frame?.line,func:r.frame?.func};
  }
  let ctrl,device,stopping,timer,jobs,tests,chain=Promise.resolve();
  const server=net.createServer(socket=>{
    let line='';
    socket.setEncoding('utf8').setTimeout(85000,()=>socket.destroy());
    socket.on('error',()=>{});
    socket.on('data',function receive(chunk){
      line+=chunk;
      if(line.length>(serial?320000:65536))return socket.destroy();
      if(!line.includes('\n'))return;
      socket.off('data',receive);
      async function dispatch(){
        let counted=false;
        try{
          const {dir,opts}=JSON.parse(line);
          if(serial&&opts.session!==id||typeof dir!=='string'||dir.toLowerCase()!==config.dir.toLowerCase())reject('SESSION',serial?'会话与 CLI 配置不匹配。':'会话与工程不匹配。');
          if(stopping)reject('CLOSED','会话已结束。');
          if(!serial)control.check(opts);
          if(!serial&&['debug offer','debug accept','debug revoke'].includes(opts.cmd)){
            if(!ctrl)reject('CLOSED','会话已结束。');
            if(opts.cmd!=='debug revoke')await (config.fresh??device.fresh)?.();
            const r=await control.change(opts,ctrl,busy,()=>!socket.destroyed&&!stopping);
            if(opts.cmd==='debug accept'){
              Object.assign(r,{part:config.info?.part||config.part,artifact:config.artifact,observationId:overview?.job,
                live:!!config.live,swoSupported:!!device.hardware?.swo,verified:true,...host});
              remember(r);
            }
            refresh();socket.end(JSON.stringify(r));return;
          }
          refresh();
          if(socket.destroyed)return;
          if(!serial){active++;counted=true;}
          if(!serial&&opts.cmd==='debug binding'){
            socket.end(JSON.stringify({origin:callbacks.owner||'cli',part:config.info?.part||config.part,artifact:config.artifact}));return;
          }
          const test=opts.cmd.startsWith('test ');
          const workflow=!serial&&opts.cmd.startsWith('workflow ');
          if(!test&&tests?.busy())reject('BUSY','正在执行测试，请使用 test status 查询。');
          if(!workflow&&jobs?.busy())reject('BUSY','调试任务正在运行，请查询 workflow status。');
          const cancel=serial||workflow||test?new AbortController():null;
          if(cancel)socket.once('close',()=>cancel.abort());
          if(!serial&&opts.cmd==='debug resources'){
            const b=await ctrl.command({cmd:'break list'}),w=await ctrl.command({cmd:'watch list'});
            const used=b.points.filter(p=>p.access).length,capacity=device.hardware?.comparators??null;
            socket.end(JSON.stringify({points:b.points,monitors:w.monitors,breakpointLimit:b.limit??null,
              dataComparators:{capacity,used,available:capacity===null?null:Math.max(0,capacity-used)}}));return;
          }
          if(!serial&&callbacks.owner==='gui'&&['test run','workflow run','debug continue','debug step','break add','watch until'].includes(opts.cmd)){
            if(!config.fresh)reject('STALE','此会话无法核对工程。',4);
            await config.fresh();
          }
          const result=test?await tests.dispatch(opts,cancel.signal):workflow?await jobs.dispatch(opts,cancel.signal):await ctrl.command(opts,cancel?.signal);
          if(!serial&&opts.cmd==='debug status')Object.assign(result,control.view(),host);
          remember(result);
          socket.end(JSON.stringify(result));
        }catch(e){socket.end(JSON.stringify({error:serial&&!e.exit?{message:e.message,code:'SERIAL',exit:8}:error(e)}));}
        finally{if(counted)active--;}
      }
      // Serial reads must allow concurrent sends and close. Debug waits must allow pause.
      let waiting=false;
      try{waiting=['debug wait','watch stream','trace read','workflow status','workflow cancel','test status','test cancel'].includes(JSON.parse(line).opts.cmd);}catch{}
      if(serial||waiting||jobs?.busy()||tests?.busy())void dispatch();
      else chain=chain.then(dispatch,dispatch);
    });
  });
  function refresh(){
    clearTimeout(timer);
    timer=setTimeout(()=>void shutdown(),10*60*1000);
  }
  function shutdown(){
    if(!stopping)stopping=Promise.resolve().then(async()=>{
      clearTimeout(timer);if(server.listening)server.close();
      try{ctrl?.kill?.();await device?.stop();}
      finally{await overview?.finish('closed').catch(()=>{});callbacks.closed?.();}
    });
    return stopping;
  }
  callbacks.starting?.(shutdown);
  try{
    device=await attach(config);
    device.closed?.then(shutdown);
    if(stopping){await device.stop();throw Error('调试目标已断开。');}
    ctrl=await controller(config,id,device,shutdown);
    tests=require('./test-session').tests(config,ctrl,serial,request);
    if(!serial)jobs=require('./workflow-session').jobs(config,ctrl);
    const initial=await ctrl.status();
    remember(initial);
    if(!serial&&config.operations)overview=await require('./operation-bus').start(config.operations,'debug open',{
      kind:'debug',part:config.info?.part||config.part,project:require('node:path').basename(config.dir),
      observe:()=>({...host,...snapshot,busy:busy(),snapshotOnly:true,...control.view()})
    });
    if(stopping)throw Error('会话已断开。');
    await new Promise((ok,fail)=>server.once('error',fail).listen(pipe(id,serial),ok));
    refresh();
    if(serial)callbacks.ready({...initial,session:id,idleTimeoutSeconds:600});
    else callbacks.ready({...initial,...host,...control.view(),observationId:overview?.job,verified:true,artifact:config.artifact,comparators:device.hardware?.comparators,swoSupported:!!device.hardware?.swo,live:config.live});
  }catch(e){
    await shutdown();throw e;
  }
}
async function validateBuild(ctx,service,o){
  const binding=await request(ctx.dir,{cmd:'debug binding',session:o.session});
  if(binding.origin!=='gui')return service.current(ctx,o.artifact);
  if(!o.artifact||o.artifact!==binding.artifact||ctx.info?.part!==binding.part)
    reject('STALE','当前调试会话的目标或映像已变化。',4);
  // GUI-owned workers recheck their original build inputs immediately before execution.
}
module.exports={detached,validateBuild,request,serve,random,hash,reject,error};
