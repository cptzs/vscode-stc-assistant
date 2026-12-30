'use strict';
// Decode nested GDB/MI tuples and both forms of lists (values and named results).
const {spawn}=require('node:child_process'),readline=require('node:readline');
// GCC assembly paths from Chinese Windows toolchains can be GBK octets
// inside an otherwise UTF-8 MI record. Never reinterpret valid UTF-8.
function pathBytes(bytes){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{
    try{return new TextDecoder('gbk',{fatal:true}).decode(bytes);}
    catch{return bytes.toString('utf8');}
  }
}
function decode(line){
  const header=/^(\d*)([\^*])([\w-]+)(?:,|$)/.exec(line);
  if(!header)return;
  let i=header[0].length;
  function value(depth=0,key){
    if(depth>40)throw Error('MI nesting');
    const ch=line[i++];
    if(ch==='"'){
      let out='';
      while(i<line.length){
        const c=line[i++];
        if(c==='"')return out;
        if(c!=='\\'){out+=c;continue;}
        const oct=/^(?:\\[0-7]{3})+/.exec(line.slice(i-1));
        if(oct){
          const bytes=Buffer.from(oct[0].split('\\').slice(1).map(s=>parseInt(s,8)));
          out+=key==='fullname'||key==='file'?pathBytes(bytes):bytes.toString('utf8');
          i+=oct[0].length-1;
        }else{
          const special={n:'\n',r:'\r',t:'\t'};
          out+=special[line[i]]||line[i];i++;
        }
      }
      throw Error('MI string');
    }
    if(ch!=='{'&&ch!=='[')throw Error('MI value');
    return fields(ch==='['?']':'}',depth+1);
  }
  function fields(end,depth){
    const list=end===']',result=list?[]:Object.create(null);
    while(i<line.length&&line[i]!==end){
      const name=/^([\w-]+)=/.exec(line.slice(i));
      if(name)i+=name[0].length;
      if(list)result.push(value(depth));
      else if(name)result[name[1]]=value(depth,name[1]);
      else throw Error('MI field');
      if(line[i]!==',')break;
      i++;
    }
    if(end&&line[i++]!==end)throw Error('MI delimiter');
    return result;
  }
  return {id:header[1],type:header[2],kind:header[3],data:fields('',0)};
}
function connect(gdb,cwd,notify,closed){
  const proc=spawn(gdb,['-nx','-nh','-q','--interpreter=mi2','-iex','set auto-load off'],{cwd,windowsHide:true,
    env:{...process.env,LC_ALL:'C',LANG:'C',DEBUGINFOD_URLS:''},stdio:['pipe','pipe','pipe']});
  let seq=0,dead=false,tail='';
  const pending=new Map();
  const quit=e=>{
    if(dead)return;dead=true;
    for(const {reject} of pending.values())reject(e);
    pending.clear();closed(e);
  };
  proc.once('error',quit);
  proc.once('close',()=>quit(Error('GDB 已退出。'+tail)));
  proc.stdin.on('error',quit);
  proc.stderr.on('data',b=>tail=(tail+b).slice(-500));
  readline.createInterface({input:proc.stdout}).on('line',line=>{
    try{
      const msg=decode(line);
      if(!msg)return;
      if(msg.type==='*'){notify(msg);return;}
      const p=pending.get(msg.id);
      if(!p)return;
      if(msg.kind==='error')p.reject(Error(msg.data.msg||'GDB 无法执行该操作。'));
      else p.resolve(msg.data);
    }catch(e){quit(e);proc.kill();}
  });
  function send(command){
    if(dead)return Promise.reject(Error('GDB 已断开。'));
    if(/[\r\n]/.test(command))return Promise.reject(Error('无效的 GDB 命令。'));
    return new Promise((resolve,reject)=>{
      const id=String(++seq);
      const timer=setTimeout(()=>{quit(Error('GDB 等待超时。'));proc.kill();},15000);
      const finish=fn=>v=>{clearTimeout(timer);pending.delete(id);fn(v);};
      pending.set(id,{resolve:finish(resolve),reject:finish(reject)});
      proc.stdin.write(id+command+'\n');
    });
  }
  return {send,kill:()=>proc.kill()};
}
module.exports={decode,connect};
