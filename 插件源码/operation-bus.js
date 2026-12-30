'use strict';
// Active operations expose only their progress. The ledger never contains source, CLI options or session tokens.
const fs=require('node:fs/promises'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto');
const valid=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);
const home=root=>path.join(root,'operations-v1');
function endpoint(root,id){
  const key=crypto.createHash('sha256').update(path.resolve(root).toLowerCase()+'#'+id).digest('hex');
  return (process.platform==='win32'?'\\\\.\\pipe\\':'\0')+'mcu-job-'+key;
}
function problem(message){throw Object.assign(Error(message),{exit:6,code:'JOB'});}
const pending=state=>['running','cancelling'].includes(state);
function withEvents(record,since=0){
  const events=record.events.filter(e=>e.seq>since);
  return {...record,events,dropped:Math.max(0,(events[0]?.seq||0)-since-1)};
}
async function start(root,command,{onCancel,notify=()=>{},part,project,kind='task',observe}={}){
  const job=crypto.randomBytes(16).toString('hex'),dir=home(root);
  await fs.mkdir(dir,{recursive:true});
  const data={job,command,part,project,kind,started:new Date().toISOString(),state:'running',cancellable:!!onCancel,events:[],seq:0};
  function emit(step,percent){
    const event={job,seq:++data.seq,time:new Date().toISOString(),step:String(step).slice(0,180),percent,state:data.state};
    data.events.push(event);
    if(data.events.length>128)data.events.shift();
    notify(event);
  }
  let finishing=false;
  const server=net.createServer(socket=>{
    let request='';
    socket.on('error',()=>{}).setTimeout(2000,()=>socket.destroy());
    socket.on('data',async chunk=>{
      request+=chunk;
      if(request.length>512)return socket.destroy();
      if(!request.includes('\n'))return;
      socket.removeAllListeners('data');
      try{
        const {action,id,since}=JSON.parse(request);
        if(id!==job||finishing)return socket.end();
        if(action==='cancel'){
          if(!onCancel||data.state!=='running')return socket.end(JSON.stringify({error:'任务不允许取消或已在收尾。'}));
          data.state='cancelling';data.cancellable=false;emit('正在取消');
          try{await onCancel();}catch(e){
            if(!finishing){data.state='running';data.cancellable=true;}
            return socket.end(JSON.stringify({error:e.message}));
          }
        }
        const view=action==='observe'&&observe?await observe():undefined;
        socket.end(JSON.stringify({...withEvents(data,since),view}));
      }catch{socket.end();}
    });
  });
  await new Promise((ok,no)=>server.once('error',no).listen(endpoint(root,job),ok));
  const file=path.join(dir,job+'.json');
  try{
    emit('已启动',0);
    await fs.writeFile(file,JSON.stringify(data),{flag:'wx'});
  }catch(e){server.close();throw e;}
  async function finish(state,summary={}){
    if(finishing)return;
    finishing=true;
    data.state=state;data.cancellable=false;data.finished=new Date().toISOString();
    data.summary=summary;emit('已结束',state==='succeeded'?100:undefined);
    const tmp=file+'.tmp';
    try{await fs.writeFile(tmp,JSON.stringify(data),{flag:'wx'});await fs.rename(tmp,file);}
    finally{server.close();}
  }
  return {job,emit,finish};
}
async function query(root,id,action='status',since=0){
  if(!valid(id))problem('请使用 job list 返回的 job。');
  const file=path.join(home(root),id+'.json');
  async function read(){
    const s=await fs.lstat(file).catch(()=>null);
    if(!s?.isFile()||s.size>524288)problem('未找到任务记录。');
    const data=JSON.parse(await fs.readFile(file,'utf8'));
    if(data.job!==id||!Array.isArray(data.events))problem('无效的任务记录。');
    return data;
  }
  let record=await read();
  if(pending(record.state)){
    const live=await new Promise(resolve=>{
      const s=net.connect(endpoint(root,id));
      let text='';
      s.setEncoding('utf8').setTimeout(2500,()=>s.destroy());
      s.on('error',()=>resolve(null)).on('close',()=>resolve(null));
      s.on('connect',()=>s.write(JSON.stringify({id,action,since})+'\n'));
      s.on('data',chunk=>{text+=chunk;if(text.length>1048576)s.destroy();});
      s.on('end',()=>{try{resolve(JSON.parse(text));}catch{resolve(null);}});
    });
    if(live?.error)problem(live.error);
    if(live?.job===id)return live;
    record=await read();
    if(pending(record.state)){record.state='unknown';record.cancellable=false;}
  }
  if(action==='cancel')problem('没有可确认的运行中任务，请核对状态。');
  return withEvents(record,since);
}
async function list(root,kind='task',limit=20){
  const dir=home(root);
  const files=await fs.readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
  const entries=[];
  for(const name of files){
    if(!/^[a-f0-9]{32}\.json$/.test(name))continue;
    const stat=await fs.lstat(path.join(dir,name)).catch(()=>null);
    if(stat?.isFile()&&stat.size<524288)entries.push({id:name.slice(0,-5),time:stat.mtimeMs});
  }
  entries.sort((a,b)=>b.time-a.time);
  const out=[];
  for(const {id} of entries){
    const rec=await fs.readFile(path.join(dir,id+'.json'),'utf8').then(JSON.parse).catch(()=>null);
    if(!rec||rec.kind!==kind||out.length>=limit&&!pending(rec.state)||kind==='debug'&&!pending(rec.state))continue;
    const live=await query(root,id).catch(()=>null);
    if(live&&(kind!=='debug'||pending(live.state))){
      const {events,...item}=live;
      out.push({...item,last:events.at(-1)});
    }
  }
  return out.sort((a,b)=>Number(pending(b.state))-Number(pending(a.state))).slice(0,limit);
}
module.exports={start,list,query};
