'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {join}=path;
const project=require('./project'),flash=require('./flash'),swd=require('./swd'),ports=require('./ports');
const maps=require('./source-map');
const io=require('./cli-host'),dbg=require('./cli-embedded'),pub=require('./cli-publish');
const {hash,reject}=io;
const param=require('./stc-parameters'),plans=require('./operation-plan');
const diagnostics=require('./uart-diagnostics');
function features(m){
  const commands=['project.info','check.project','check.file','check.stdin','build','probe.list','flash.plan','flash.apply','params.list','params.read','params.plan','params.apply'];
  if(swd.supported(m.part))commands.push('target.inspect','flash.verify',...require('./program-archive').features,...dbg.features);
  else if(require('./layout').supported(m.part))commands.push('firmware.list','firmware.export');
  return commands;
}
const debugRestriction=part=>flash.accessBlock(part,'swd');
function checkAccess(part,method){
  const reason=flash.accessBlock(part,method);
  if(reason)reject('UNSUPPORTED',reason,3);
}
function checkTarget(part,target){
  if(typeof target!=='string')return;
  if(/^link1d(?:@|$)/i.test(target))checkAccess(part,'swd');
  if(/^usb(?:[:@]|$)/i.test(target))checkAccess(part,'usb');
}
async function checkSession(dir){
  // Old session tokens and handoff tickets must not skip the active project policy.
  const {target}=await project.config(dir,{allowEmpty:true});
  checkAccess(target,'swd');
}
function digest(snap){
  return hash(JSON.stringify([snap.config.raw,snap.files.map(f=>[f.path,hash(f.content)]),snap.libs.map(f=>[f.path,hash(f.data)])]));
}
const signature=async dir=>digest(await project.snapshot(dir));
const record=(ctx,info,r,result)=>pub.record(ctx,info,result,r.inputHash);
const {linkList}=require('./link');
const usbId=h=>'usb:'+hash(h.path).slice(0,24);
async function settings(dir,part,target){
  checkTarget(part,target);
  const c=await flash.read(dir,part);
  checkAccess(part,c.method);
  const configured=await fs.lstat(join(dir,flash.file)).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false;});
  const method=/^COM[1-9]\d{0,3}$/.test(target)?'uart':/^usb:[a-f0-9]{24}$/.test(target)?'usb':
    /^link1d(?:@[a-f0-9]{14}@[1-9]\d{0,6})?$/.test(target)?'swd':null;
  if(!flash.methods(part).includes(method))reject('TARGET','下载目标无效或芯片不支持该接口。');
  if(configured&&c.method!==method)reject('CONFLICT','接口与 stc.download.json 不符，请先核对下载模式。',4);
  c.method=method;
  if(method==='uart'){
    if(c.port&&c.port!==target)reject('CONFLICT','串口与工程设置不符。',4);
    c.port=target;
  }
  if(method==='usb'&&c.usbPath&&usbId({path:c.usbPath})!==target)reject('CONFLICT','USB 设备与工程设置不符。',4);
  return flash.validate(c,part);
}
function identity(t){
  const [,uid,n]=t.split('@');
  if(!uid||!n)reject('TARGET','请先用 target inspect 确认 Link1D 的实际芯片和分区。');
  return {uid,limit:Number(n)};
}
function verify(link,id){
  if(link.info.uid!==id.uid||link.info.limit!==id.limit)reject('TARGET','目标身份或程序分区已变化。');
}
async function input(ctx,request){
  checkTarget(ctx.info.part,request.target);
  const state=await pub.current(ctx,request.artifact,signature);
  const c=await settings(ctx.dir,ctx.info.part,request.target);
  const hex=state.data.hex.toString('utf8'),top=flash.preflight(hex,c,c.target);
  flash.assertWritable(c.target,c.method);
  const reserve=(await project.config(ctx.dir)).raw.ide?.eepromSize??0;
  const im=c.method==='swd'?swd.image(hex,c,reserve):null;
  if(im){
    const {uid,limit}=identity(request.target),layout=require('./layout'),p=layout.profile(c.target);
    if(uid.slice(0,4).toUpperCase()!==p.id||limit>p.rom-(p.low?p.step:0)||limit%p.partitionUnit||limit%layout.unit)
      reject('TARGET','Link1D 身份或分区与型号不符。');
    const range=layout.bounds(c.target,p.rom-limit);
    if(im.pages.some(([a])=>a<range.begin||a+layout.unit>range.end))reject('PROTECTED','下载范围与目标分区冲突。',7);
  }
  return {state,c,hex,top,reserve,im};
}
function archives(ctx){
  const part=ctx.info.part,layout=require('./layout');
  if(!layout.supported(part))reject('UNSUPPORTED','仅 STC32 Link1D 支持程序备份。',3);
  return require('./program-archive').execute(ctx,{
    current:async id=>(await pub.current(ctx,id,signature)).generation,
    async bind(target){
      const c=await settings(ctx.dir,part,target);
      if(c.method!=='swd')reject('TARGET','备份和恢复需要 Link1D。');
      const id=identity(target),p=layout.profile(part);
      if(id.uid.slice(0,4).toUpperCase()!==p.id||id.limit>p.rom-(p.low?p.step:0)||id.limit%p.partitionUnit||id.limit%layout.unit)
        reject('TARGET','型号或程序分区无效。');
      const reserve=(await project.config(ctx.dir)).raw.ide?.eepromSize??0;
      const {begin,end}=layout.bounds(part,Math.max(reserve,p.rom-id.limit,1024*c.swdReserveKiB||0));
      return {identity:'chip-uid-and-partition',address:begin,length:end-begin,after:['run'],
        async read(){
          const link=await swd.connect(c,false,()=>{},ctx.log);
          try{
            verify(link,id);
            const pages=[];
            for(let k=begin;k<end;k+=layout.unit){
              const data=await link.read(k);
              if(data.length!==layout.unit||!data.equals(await link.read(k)))reject('VERIFY','程序区两次读取不一致。',8);
              pages.push(data);
            }
            return Buffer.concat(pages);
          }finally{await link.end();}
        },
        async restore(data,baseline){
          const hex=require('./intel-hex').intel(p.low?begin:0,data);
          await swd.program({...c,swdMode:'diff'},hex,()=>{},ctx.log,reserve,{...id,baseline,begin});
        }
      };
    },
    relative:!layout.profile(part).low
  });
}
async function hardware(ctx){
  const {opts,dir,info,ext,log}=ctx;
  if(opts.session){
    if(info)checkAccess(info.part,'swd');
    await checkSession(dir);
    return io.request(dir,opts);
  }
  require('./isp-state').setPaused(ext.systemPortsOnly===true);
  const cmd=opts.cmd;
  if(cmd==='probe list'){
    const d=await ports.scan(undefined,info.part);
    const reason=flash.writeBlock(info.part,'usb');
    return {ports:d.ports,usb:flash.methods(info.part).includes('usb')?d.hid.map(h=>({target:usbId(h),name:h.name,...(reason?{readOnly:true,reason}:{})})):[],
      link:swd.supported(info.part)?await linkList():undefined,ispUnavailable:d.ispUnavailable};
  }
  if(!['firmware list','firmware export','params read','params apply','params plan','flash plan','flash apply'].includes(cmd))
    checkAccess(info.part,'swd');
  if(cmd.startsWith('firmware '))return archives(ctx);
  if(cmd.startsWith('params '))return parameters(ctx);
  const request=await pub.loadPlan(ctx);
  const {target,artifact,after}=request;
  if(cmd==='target inspect'){
    if(target!=='link1d')reject('TARGET','请指定 link1d。');
    const c=await settings(dir,info.part,target);
    const {uid,limit,khz,id,partition,begin,end,timing,temporaryMHz,temporaryTrim,clkSel,clkDiv,ircBand,irTrim}=await swd.inspect(info.part,c.swdKHz);
    return {target:'link1d@'+uid+'@'+limit,part:info.part,id,limit,khz,reset:true,
      partition,begin,endExclusive:end,eepromBytes:require('./layout').profile(info.part).rom-limit,
      timing,clkSel,clkDiv,ircBand,irTrim,
      writeTiming:timing?'matched':temporaryMHz?'temporary-'+temporaryMHz+'mhz-check-required':'blocked',
      ...(temporaryMHz?{requiredSwdKHz:100,temporaryMHz,temporaryTrim}:{})};
  }
  const {state,c,hex,top,reserve,im}=await input(ctx,request);
  if(cmd==='debug open'){
    if(!im||!state.data.debugFile)reject('UNSUPPORTED','需要 STC32 Link1D 和本次构建生成的调试映射。',3);
    return io.open(__filename,{operations:ctx.operations,dir,artifact,target,info,ext,generation:state.generation});
  }
  if(cmd==='flash verify'){
    if(!im)reject('UNSUPPORTED','串口和 USB ISP 不支持独立读回。',3);
    const link=await swd.connect(c,false,()=>{},log);
    try{verify(link,identity(target));await swd.compare(link,im);return {target,artifact,verified:true,bytes:im.bytes,reset:true};}
    finally{await link.end();}
  }
  if(!im)require('./isp-state').check();
  if(after!=='run')reject('ARGUMENT','STC 下载后只支持 --after run。',2);
  const detail={target,part:c.target,artifact,after,method:c.method,config:c,summary:flash.description(c),
    endExclusive:top,verification:im?'sector-readback':'isp-result',sectors:im?.pages.map(([address])=>swd.addr(address)),
    reserve:im?.reserve,warning:im?'连接会复位，写入前双读并保留扇区未覆盖字节。预览不检查写入时序。':c.target==='STC8A8K64D4'?'串口 ISP 会覆盖程序。请按提示复位或冷启动。':'普通 ISP 会覆盖程序，可能退出仿真。串口下载需按提示冷启动。'};
  const preview=await pub.prepare(ctx,request,state,detail);
  if(preview)return preview;
  if(im){
    const result=await swd.program(c,hex,()=>{},log,reserve,identity(target));
    return {...detail,verified:true,result};
  }
  const uart=await burn(c,target,hex,ext,log);
  return {...detail,verified:null,programmed:true,...(uart?{uart}:{})};
}
async function selectIsp(c,target){
  checkAccess(c.target,c.method);
  const devices=await ports.forWrite(undefined,c.target);
  const live={...c};
  if(c.method==='uart'){
    if(!devices.ports.some(p=>p.port===target))reject('TARGET','指定串口不在设备列表中。');
  }else{
    const match=devices.hid.filter(h=>usbId(h)===target);
    if(match.length!==1)reject('TARGET','指定 USB Writer 不存在或不唯一。');
    live.usbPath=match[0].path;
  }
  return live;
}
async function burn(c,target,hex,ext,log,mode){
  flash.assertWritable(c.target,c.method,mode);
  const live=await selectIsp(c,target);
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(Error('等待 ISP 超时，未允许擦除。')),90000);
  const update=Object.assign(s=>log(s),{signal:abort.signal,protect:()=>clearTimeout(timer)});
  const uart=c.method==='uart'?diagnostics.observe(log):null;
  try{
    const text=await flash.local(join(ext.storage,'cli-isp'),live,hex,uart?.push||log,false,update,mode);
    return uart?.finish(text);
  }
  finally{clearTimeout(timer);}
}
function transport(target,part){
  checkTarget(part,target);
  const method=/^COM[1-9]\d{0,3}$/.test(target)?'uart':/^usb:[a-f0-9]{24}$/.test(target)?'usb':target==='link1d'?'swd':'';
  if(!flash.methods(part).includes(method))reject('TARGET','当前型号不支持此接口或链路标识无效。',2);
  return method;
}
async function parameters(ctx){
  const {dir,opts:o,ext,log,info:{part}}=ctx;
  const saved=flash.validate(await flash.read(dir,part),part,true);
  if(o.cmd==='params read'){
    const target=o.target,method=transport(target,part);
    if(o.approval!=='RESET')reject('APPROVAL','可能复位目标或改变运行状态，需要 --approval RESET。',7);
    if(method==='swd'){
      const r=await swd.inspect(part,saved.swdKHz);
      return {part,target:'link1d@'+r.uid+'@'+r.limit,...param.fromLink(part,r)};
    }
    const uart=method==='uart';
    const c=await selectIsp({target:part,method},target);
    const release=uart?await require('./serial-lock').acquire(target,'isp'):null;
    try{
      if(uart)log(diagnostics.preparing(part,target,process.env.MCU_ASSISTANT_RESET_PIPE!==undefined));
      const update=Object.assign(s=>log(s),{signal:AbortSignal.timeout(90000)});
      const events=uart?diagnostics.observe(log):null;
      let fallback='';
      const output=s=>{fallback=(fallback+s).slice(-65536);events?.push(s);};
      if(events)output.stderr=events.push.stderr;
      const args=uart?['detect','-s','-d',target,'-output','normal']:['detect','-h','-d',c.usbPath];
      const text=await flash.invoke(args,part,output,undefined,update)??fallback;
      const summary=events?.finish(text);
      return {part,target,...param.fromIsp(part,method,text),...(summary?{uart:summary}:{})};
    }finally{await release?.();}
  }
  const apply=o.cmd==='params apply';
  if(apply&&o.approval!=='OPTIONS')reject('APPROVAL','写程序与选项须 --approval OPTIONS。',7);
  let request;
  if(apply)request=plans.unpack('params',o.plan).request;
  else{
    let changes;
    try{changes=JSON.parse(o.input);}catch{reject('ARGUMENT','--input 需要一个 JSON 对象。',2);}
    request={target:o.target,artifact:o.artifact,changes};
  }
  const {target,artifact,changes}=request,method=transport(target,part);
  const state=await pub.current(ctx,artifact,signature);
  const hex=state.data.hex.toString('utf8');
  const file=join(dir,flash.file),stamp=await param.fingerprint(file);
  let detail;
  try{detail=param.prepare(saved,method,target,changes,hex);}catch(e){reject('ARGUMENT',e.message,2);}
  Object.assign(detail,{part,target,artifact,stamp,generation:state.generation});
  if(!apply)return plans.preview('params',request,detail);
  await plans.consume(pub.root(ctx),'params',o.plan,request,detail);
  const {config,route}=detail;
  const uart=await burn(config,target,hex,ext,log,route?.mode);
  const result={part,target,artifact,programmed:true,verified:null,settingsSaved:false,changes,next:route?.next,...(uart?{uart}:{})};
  if(route){
    try{
      if(await param.fingerprint(file)!==stamp)throw Error('工程设置已变化。');
      await fs.writeFile(file,JSON.stringify(route.after,null,2)+'\n',{flag:stamp?'w':'wx'});
      result.settingsSaved=true;
    }catch(e){result.warning='芯片已应答，请勿重复写入。工程设置未同步。'+e.message;}
  }
  return result;
}
const {adapter,inspection}=require('./link-control');
async function attach(config){
  const {dir,target}=config;
  checkAccess(config.info.part,'swd');
  const {c,im,state}=await input(config,config);
  if(!im||state.generation!==config.generation)reject('STALE','固件或接口已改变。',4);
  const map=await maps.bind(dir,im,JSON.parse(state.data.debugFile.toString('utf8')));
  const link=await require('./stc-debug-service').connect({config:c,image:im,expected:identity(target)})
    .catch(e=>{if(e.code==='TARGET')reject('TARGET',e.message);throw e;});
  try{return adapter(link,map);}catch(e){await link.end();throw e;}
}
if(require.main===module&&process.send)process.once('message',config=>io.host(config,attach,dbg.controller));
module.exports={inspection,current:(ctx,id)=>pub.current(ctx,id,signature),hardware,features,digest,record,invalidate:pub.invalidate,adapter,settings,usbId,debugRestriction,checkSession,checkTarget};
