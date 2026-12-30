'use strict';
// No vscode dependency. The launcher supplies a registration created from installed extensions.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net');
const catalog=require('./platforms.json');
const history=require('./artifact-history');
const spec=require('./cli-spec'),management=require('./project-cli'),serial=require('./serial-cli');
const {protocol,names:commands}=spec,hardware=spec.syntax('hardware');
const fail=(exit,code,message)=>{throw Object.assign(Error(message),{exit,code});};
function parse(argv){
  const flags=Object.create(null),words=[];
  for(let i=0;i<argv.length;i++){
    const s=argv[i];
    if(s==='--help'||s==='--version'){words.push(s.slice(2));continue;}
    if(!s.startsWith('--')){words.push(s);continue;}
    const k=s.slice(2),value=argv[++i];
    if(!/^\w[\w-]*$/.test(k)||Object.hasOwn(flags,k)||!value||value.startsWith('--'))
      fail(2,'ARGUMENT','未知、重复或缺值的参数 '+s);
    flags[k]=value;
  }
  const cmd=words.join(' ')||'help';
  spec.validate(cmd,flags,fail);
  return {cmd,...flags};
}
async function project(from){
  try{return await require('./mcu-projects').identify(from,{parents:true});}
  catch(e){fail(4,e.projectCode||'PROJECT',e.message);}
}
const {diagnostic}=require('./build-diagnostics');
async function lock(dir){
  const id=crypto.createHash('sha256').update(dir.toLowerCase()).digest('hex');
  const server=net.createServer(c=>c.destroy());
  const endpoint=process.platform==='win32'?'\\\\.\\pipe\\mcu-cli-'+id:'\0mcu-cli-'+id;
  await new Promise((ok,reject)=>server.once('error',reject).listen(endpoint,ok)).catch(e=>{
    if(e.code==='EADDRINUSE'||e.code==='EACCES')fail(6,'BUSY','该工程已有 CLI 任务。');
    throw e;
  });
  return ()=>server.close();
}
async function analysis(ctx,service){
  const {opts:o,info,dir,ext,fail}=ctx;
  if(o.cmd==='stack set'){
    if(info.platform!=='stm32')fail(3,'UNSUPPORTED','只有 STM32 工程可调整栈预留。');
    const opts={cmd:'project set',key:'stack',value:o.bytes,project:o.project,apply:o.apply};
    return management.execute({...ctx,opts},service,false);
  }
  const entries=await history.load(history.location(ext.storage,dir));
  if(o.cmd==='artifact list')return history.list(entries,o.limit===undefined?undefined:Number(o.limit));
  const entry=history.select(entries,o.artifact),meta=entry.meta;
  if(o.cmd==='artifact compare')return history.compare(meta,history.select(entries,o.other).meta);
  if(o.cmd==='artifact export'){
    if(o.approval!=='EXPORT')fail(7,'APPROVAL','请确认导出映像并使用 --approval EXPORT。');
    return history.exportImage(entry,o.out);
  }
  const {buildId,artifactId,part,profile,createdAt,memory,generation,...extra}=meta;
  const status={buildId,artifactId,part,profile,createdAt,current:false,reason:null};
  if(entry!==entries[0])status.reason='HISTORICAL';
  else if(!generation)status.reason='UNVERIFIED';
  else if(info.part!==part||info.platform!==meta.platform)status.reason='TARGET_CHANGED';
  else{
    try{
      const state=await service.current(ctx,artifactId);
      status.current=state.generation===generation;
      if(!status.current)status.reason='REBUILT';
    }catch(e){status.reason='STALE';status.detail=e.message;}
  }
  if(o.cmd==='memory report')return {...status,...memory};
  if(o.cmd==='stack get')return {...status,unit:memory.unit,stack:memory.stack};
  return {...status,...extra,memory};
}
async function stdinSource(fail){
  if(process.stdin.isTTY)fail(2,'INPUT','--input - 需要管道输入完整的 C 源码。');
  let text='';
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){
    text+=chunk;
    if(text.length>4*1024*1024)fail(2,'INPUT','输入源码过长。');
  }
  if(!text.trim())fail(2,'INPUT','未收到 UTF-8 源码。');
  return text;
}
async function execute(opts,registry,log,runtime={}){
  if(opts.cmd==='help')return {commands,hardware,management:management.syntax,serial:serial.syntax,usage:[
    ...serial.help,
    '工程操作默认只预览。核对变更后重复原命令并追加 --apply <planId>。只读取磁盘，请先保存编辑。',
    'project init 和官方工程导入必须指定 --project 目标目录。读取已有助手工程只需 project import --source 根目录或清单。',
    '硬件操作先运行 capabilities --project .，先确认目标并自行备份，核对 flash plan 后再授权写入。firmware backup 仅适用于支持它的设备。',
    ...Object.values(spec.commands).map(c=>c.usage+'  '+c.title+(c.effectsByInterface||c.effectNote?'  '+spec.describeEffects(c):'')),
    'check / build 会执行工程构建脚本，仅用于可信工程。--input - 接受完整 UTF-8 C 源码。']};
  const reg=JSON.parse(await fs.readFile(registry,'utf8'));
  const pkg=JSON.parse(await fs.readFile(path.join(__dirname,'package.json'),'utf8'));
  if(pkg.name!=='mcu-assistant'||pkg.version!==reg.version||reg.protocol!==protocol)
    fail(3,'VERSION','CLI 注册信息过期，请重载 VS Code。');
  const bus=require('./operation-bus');
  if(opts.cmd==='report export')return require('./test-cli').execute({...opts,cmd:'test report'},{fail});
  if(opts.cmd==='debug list')return {sessions:await bus.list(reg.storage,'debug')};
  if(opts.cmd==='debug observe')return bus.query(reg.storage,opts.job,'observe');
  if(opts.cmd==='job list')return {jobs:await bus.list(reg.storage,'task',Number(opts.limit||20))};
  if(opts.cmd==='job status'||opts.cmd==='job cancel')return bus.query(reg.storage,opts.job,opts.cmd==='job cancel'?'cancel':'status',Number(opts.since||0));
  if(spec.tracked.includes(opts.cmd)&&runtime.begin)await runtime.begin(reg.storage);
  if(opts.cmd==='version')return {version:reg.version,runtime:process.versions.node};
  if(opts.cmd==='schema')return spec.schema(reg.version,opts.command,fail);
  if(opts.cmd==='trace report')return require('./trace-report').report(opts.file);
  async function component(key){
    const ext=reg.components[key],name=catalog[key].extension;
    if(!ext||ext.version!==reg.version)fail(3,'COMPONENT','请安装同版本 '+name+' 并重载 VS Code。');
    const meta=JSON.parse(await fs.readFile(path.join(ext.dir,'package.json'),'utf8'));
    if(meta.publisher+'.'+meta.name!==name||meta.version!==reg.version)fail(3,'COMPONENT','组件版本或标识不匹配。');
    const service=require(path.join(ext.dir,key+'-cli.js'));
    return {id:key,service,ext};
  }
  if(opts.cmd==='params list'&&opts.part){
    const part=opts.part.toUpperCase();
    if(opts.project)fail(2,'ARGUMENT','params list 请单独指定 --part 或 --project。');
    if(!/^ST[CM]/.test(part))fail(2,'ARGUMENT','请指定完整型号。');
    const {service}=await component(part.startsWith('STC')?'stc':'stm');
    try{return service.parameters(service.identify(part).part);}catch(e){fail(2,'ARGUMENT',e.message);}
  }
  if(['core','env'].includes(spec.commands[opts.cmd].group)){
    const components=[],summary=[];
    for(const id of Object.keys(catalog)){
      const item={id,version:reg.components[id]?.version||null,compatible:false};
      try{components.push(await component(id));item.compatible=true;}
      catch(e){item.reason=e.message;}
      summary.push(item);
    }
    function identify(input){
      const part=input.toUpperCase(),key=part.startsWith('STC')?'stc':part.startsWith('STM')?'stm':null;
      if(!key)fail(2,'ARGUMENT','请提供完整的 STC 或 STM 型号。');
      const active=components.find(c=>c.id===key);
      if(!active)fail(3,'COMPONENT','请安装同版本 '+catalog[key].extension+'。');
      try{return active.service.identify(part);}catch(e){fail(2,'ARGUMENT',e.message);}
    }
    const ctx={reg,registry,components,summary,identify,lock,opts,log,fail};
    if(spec.commands[opts.cmd].group==='env')return require('./environment-cli').execute(ctx);
    return require('./agent-cli').inspect(ctx);
  }
  if(spec.commands[opts.cmd].group==='test'){
    const loadProject=async()=>{
      const {dir,key}=await project(opts.project||process.cwd());
      const {ext,service}=await component(key);
      return {dir,service,ext:service.selected?{...ext,tools:service.selected(ext)}:ext,log,fail};
    };
    return require('./test-cli').execute(opts,{registry,version:reg.version,loadProject,lock,fail});
  }
  if(Object.hasOwn(serial.syntax,opts.cmd))return serial.execute(opts,registry,reg.version);
  const dest=management.destination(opts,fail);
  const {dir,key}=dest?.fresh?dest:await (dest?.native?require('./mcu-projects').identify(opts.source):project(opts.project||process.cwd())).catch(e=>{
    if(e.exit)throw e;
    fail(4,'PROJECT',e.message);
  });
  const loaded=await component(key),service=loaded.service;
  const ext=service.selected?{...loaded.ext,tools:service.selected(loaded.ext)}:loaded.ext;
  const context={dir,ext,opts,log,fail,operations:reg.storage};
  if(Object.hasOwn(management.syntax,opts.cmd)&&!dest?.native){
    const release=await lock(dir);
    try{return await management.execute(context,service,!!dest?.fresh);}
    finally{release();}
  }
  if(opts.cmd==='workflow check'||opts.cmd==='workflow run'){
    const release=opts.cmd==='workflow run'?await lock(dir):null;
    try{return await require('./workflow-cli').execute(context,service);}
    finally{release?.();}
  }
  if(opts.cmd==='debug accept'||opts.cmd==='debug offer'||opts.cmd==='debug revoke'){
    await service.checkSession?.(dir);
    const request={...opts,to:opts.cmd==='debug accept'?'cli':'gui'};
    if(opts.cmd==='debug accept'&&opts.ticket==='-')request.ticket=(await stdinSource(fail)).trim();
    return require('./session-service').request(dir,request);
  }
  if(opts.session){
    if(!service.hardware)fail(3,'UNSUPPORTED','该组件不提供调试会话。');
    if(opts.cmd==='trace read'&&opts.out)return require('./trace-report').capture(opts.out,()=>service.hardware(context));
    return service.hardware(context);
  }
  const info=await service.info(dir).catch(e=>fail(4,'PROJECT',e.message));
  if(spec.commands[opts.cmd].group==='pipeline'){
    const invoke=(command,args={})=>execute({cmd:command,project:dir,...args},registry,log,{step:runtime.step});
    return require('./pipeline-cli').execute({...context,info,invoke,step:runtime.step},service);
  }
  if(opts.cmd==='params list')return service.parameters(info.part);
  if(opts.cmd==='project info'||dest?.native)return {dir,...info,...await service.describe?.(dir,info)};
  if(opts.profile&&opts.profile!==info.profile)fail(4,'PROFILE','指定配置与工程不符，当前配置 '+(info.profile||'无'));
  if(opts.events&&(info.platform!=='stm32'||info.profile!=='Debug'||opts.file))
    fail(3,'UNSUPPORTED','--events 仅支持 STM32 Debug 整工程检查和构建。');
  if(spec.commands[opts.cmd].group==='source'){
    const release=await lock(dir);
    try{return await require('./source-cli').execute({...context,info},service);}
    finally{release();}
  }
  if(opts.file&&!service.features(info).includes('check.file'))fail(3,'UNSUPPORTED','该平台只支持整工程检查。');
  const release=await lock(dir);
  try{
    if(spec.commands[opts.cmd].group==='analysis')return await analysis({...context,info},service);
    if(Object.hasOwn(hardware,opts.cmd)){
      if(!service.hardware||!service.features(info).includes(opts.cmd.replace(' ','.')))
        fail(3,'UNSUPPORTED',service.debugRestriction?.(info.part)||'当前平台不支持该硬件操作。');
      return await service.hardware({...context,info});
    }
    if(opts.cmd==='configure'&&!service.features(info).includes('configure'))fail(3,'UNSUPPORTED','仅 STM32 工程使用 CMake。');
    const diagnostics=[];
    const report=line=>{
      log(line);
      for(const part of line.split(/\r?\n/)){
        const d=service.diagnostic?.(part)??diagnostic(part,dir);
        if(d&&diagnostics.length<1000)diagnostics.push(d);
      }
    };
    if(opts.cmd==='build')await service.invalidate?.(context,info);
    const runOptions=opts.cmd==='check'&&opts.input?{...opts,sourceText:await stdinSource(fail)}:opts;
    const r=await service.run(dir,info,ext,runOptions,report,fail,runtime.step).catch(e=>{e.diagnostics??=diagnostics;throw e;});
    if(opts.cmd==='configure')return r;
    const result={dir,part:info.part,profile:info.profile,scope:opts.scope,validation:r.validation,diagnostics:r.diagnostics??diagnostics,notices:r.notices,bytes:r.bytes,memory:r.memory?.rows};
    if(opts.events)result.events=opts.events==='on';
    if(opts.cmd==='build'){
      const hash=crypto.createHash('sha256').update(info.part);
      const outputs={};
      result.files={};
      for(const key of ['elf','hex','bin','debugFile'])if(r[key]){
        result.files[key]=r[key];
        outputs[key]=await fs.readFile(r[key]);
        hash.update(key).update(outputs[key]);
      }
      if(r.mapError)result.mapError=r.mapError;
      if(!Object.keys(result.files).length)fail(5,'OUTPUT','未生成可用产物。');
      result.artifactId='sha256:'+hash.digest('hex');
      const state=await service.record?.(context,info,r,result);
      try{
        const entry=history.snapshot(info,result,state,outputs,r.layout,reg.version);
        await history.append(history.location(ext.storage,dir),entry);
        result.buildId=entry.meta.buildId;
      }catch(e){
        // A full or damaged history store must not change successful build or download semantics.
        result.historyIssue=e.message;
        log?.('构建历史未记录。'+e.message);
      }
    }
    return result;
  }finally{release();}
}
async function main(registry,argv){
  const jsonl=argv.some((s,i)=>s==='--format'&&argv[i+1]==='jsonl');
  const json=jsonl||argv.some((s,i)=>s==='--format'&&argv[i+1]==='json');
  let handle,seq=0,stop;
  const runtime={async begin(root){
    const cancellable=['check','build','configure','pipeline run'].includes(stage);
    const step=require('./task').createTask((msg,pct)=>handle?.emit(msg,pct));
    if(cancellable)runtime.step=step;
    handle=await require('./operation-bus').start(root,stage,{
      project:path.basename(path.resolve(opts.project||process.cwd())),
      onCancel:cancellable?step.stop:undefined,
      notify:event=>{seq=event.seq;if(jsonl)process.stdout.write(JSON.stringify({protocol,event:'progress',...event})+'\n');}
    });
    if(cancellable){stop=step.stop;process.once('SIGINT',stop);}
  }};
  let opts,reply,tail='',stage='arguments';
  const log=line=>{
    tail=(tail+line+'\n').slice(-8192);
    if(!json)process.stderr.write(line+'\n');
  };
  try{
    opts=parse(argv);stage=opts.cmd;
    const data=await execute(opts,registry,log,runtime);
    reply={protocol,ok:true,command:stage,data};
  }catch(e){
    if(runtime.step?.stopping()&&!e.pipeline)e=Object.assign(Error('已停止任务。'),{exit:9,code:'CANCELLED'});
    const building=['build','check','configure'].includes(stage);
    const hw=Object.hasOwn(hardware,stage)||Object.hasOwn(serial.syntax,stage);
    const exit=e.exit||(hw?8:building?5:4);
    process.exitCode=exit;
    reply={protocol,ok:false,command:stage,error:{code:e.exit?e.code:hw?'DEVICE':building?'BUILD_FAILED':'PROJECT',message:e.message,stage,
      details:{diagnostics:e.diagnostics||[],log:tail,...(e.workflow?{workflow:e.workflow}:{}),...(e.suite?{suite:e.suite}:{}),...(e.pipeline?{pipeline:e.pipeline}:{}),...(e.recovery?{recovery:e.recovery}:{})}}};
  }
  if(stop)process.off('SIGINT',stop);
  if(handle){
    reply.operationId=handle.job;
    const d=reply.data||reply.error?.details?.pipeline||reply.error?.details?.suite||reply.error?.details?.workflow;
    await handle.finish(reply.ok?'succeeded':reply.error?.code==='CANCELLED'?'cancelled':'failed',{
      code:reply.error?.code,part:d?.part,bytes:d?.bytes,verified:d?.verified,totals:d?.totals,targetState:d?.targetState,artifact:d?.artifactId
    }).catch(()=>{reply.historyIssue='任务终态记录失败，请核对本次结果。';});
  }
  if(jsonl)Object.assign(reply,{event:'result',seq:seq+1,time:new Date().toISOString()});
  if(json)process.stdout.write(JSON.stringify(reply)+'\n');
  else if(!reply.ok)process.stderr.write(reply.error.code+'  '+reply.error.message+'\n');
  else if(stage==='help')process.stdout.write(reply.data.usage.join('\n')+'\n');
  else process.stdout.write(JSON.stringify(reply.data,null,2)+'\n');
}
if(require.main===module)main(process.argv[2],process.argv.slice(3));
module.exports={parse,project,execute,diagnostic};
