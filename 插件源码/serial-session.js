'use strict';
const path=require('node:path'),cp=require('node:child_process');
const worker=require('./serial-worker');
const {rates}=require('./baud-rates');
const {payload}=require('./serial-codec');
function validate(c,simulation=false){
  if(!c||typeof c.port!=='string'||(!/^COM[1-9]\d{0,3}$/.test(c.port)&&!(simulation&&c.port==='LOOP'))||
    !rates.includes(c.baud)||![7,8].includes(c.bits)||
    !['None','Even','Odd'].includes(c.parity)||!['One','Two'].includes(c.stop))throw Error('请核对串口和通信参数。');
  return {port:c.port,baud:c.baud,bits:c.bits,parity:c.parity,stop:c.stop};
}
function runWorker(){
  if(process.platform!=='win32')throw Error('串口助手需要 Windows。');
  const exe=path.win32.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  return cp.spawn(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',worker],
    {shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
}
function create(send,launch=runWorker,onRecord){
  let lastNotice='',lastError=false;
  let live,periodic,rx=0,tx=0,queue=[],bytes=0,dropped=0,timer,inflight=0,sequence=0,disposed=false,hidden=false,lastBatch;
  const post=m=>{if(!disposed)send(m);};
  const report=(note='',error=false)=>{lastNotice=note;lastError=error;post({type:'state',phase:live?.phase||'closed',port:live?.config.port||'',repeat:!!periodic,note,error});};
  function flush(){
    clearTimeout(timer);timer=undefined;
    if(inflight||!queue.length||disposed||hidden)return;
    inflight=++sequence;
    const rows=queue;queue=[];bytes=0;
    lastBatch={type:'data',rows,rx,tx,dropped,seq:inflight};
    post(lastBatch);
  }
  function record(dir,b64){
    const size=Buffer.byteLength(b64,'base64');
    if(dir==='RX')rx+=size;else tx+=size;
    const row={dir,b64,time:Date.now(),size};
    if(onRecord){onRecord(row);return;}
    queue.push(row);bytes+=size;
    while(bytes>262144||queue.length>512){const lost=queue.shift();dropped+=lost.size;bytes-=lost.size;}
    if(!timer&&!inflight&&!hidden)timer=setTimeout(flush,45);
  }
  function stop(){clearInterval(periodic);periodic=undefined;}
  function close(note='已断开'){
    stop();
    const s=live;
    if(!s)return Promise.resolve();
    if(s.phase==='closing')return s.done;
    clearTimeout(s.openTimeout);clearTimeout(s.writeTimeout);
    s.phase='closing';s.note=note;report('正在释放 '+s.config.port);
    s.closeTimeout=setTimeout(()=>s.proc.kill(),2200);
    if(s.proc.stdin.writable)s.proc.stdin.end('CLOSE\n');
    return s.done;
  }
  async function connect(input,kind,check){
    const config=validate(input,kind==='cli');
    const release=await require('./serial-lock').acquire(config.port,kind);
    try{
      check?.();
      start(config,release);
    }catch(e){await release();throw e;}
  }
  function start(input,release){
    const config=validate(input,!!release&&input.port==='LOOP');
    if(live||disposed)throw Error('请先关闭当前串口。');
    const proc=launch();
    const s=live={config,proc,phase:'opening',partial:'',pending:false};
    s.done=new Promise(done=>s.doneResolve=done);
    const failed=note=>{
      if(live!==s||s.phase==='closing')return;
      s.failed=true;void close(note);
    };
    function line(line){
      if(live!==s)return;
      if(line.startsWith('ERR '))return failed('串口错误 · '+Buffer.from(line.slice(4),'base64').toString('utf8').slice(0,300));
      if(line==='OPENED'&&s.phase==='opening'){
        clearTimeout(s.openTimeout);s.phase='open';report('已连接 '+config.port);return;
      }
      if(line==='CLOSED')return;
      if(s.phase!=='open'&&s.phase!=='closing')return;
      if(line==='ENCODING'){
        stop();s.pending=false;clearTimeout(s.writeTimeout);report('含 GBK 无法表示的字符，本次未发送。',true);return;
      }
      const m=/^(TX|RX) ([A-Za-z0-9+/]{2,21848}={0,2})$/.exec(line);
      if(!m)return failed('串口数据帧异常，已停止。');
      if(m[1]==='TX'){clearTimeout(s.writeTimeout);s.pending=false;}
      record(m[1],m[2]);
    }
    proc.stdout.setEncoding('ascii');
    proc.stdout.on('data',data=>{
      s.partial+=data;
      let i;
      while((i=s.partial.indexOf('\n'))!==-1){
        const row=s.partial.slice(0,i).trim();s.partial=s.partial.slice(i+1);if(row)line(row);
      }
      if(s.partial.length>24000)failed('串口响应过长。');
    });
    proc.stderr.on('data',()=>{s.stderr=true;});
    for(const stream of [proc.stdin,proc.stdout,proc.stderr])stream.on('error',()=>failed('串口服务管道已断开。'));
    proc.once('error',e=>failed('启动串口服务失败 · '+(e.code||'未知错误')+'。请检查系统权限。'));
    proc.once('close',async()=>{
      if(release)await release();
      stop();for(const id of [s.openTimeout,s.closeTimeout,s.writeTimeout])clearTimeout(id);
      if(live===s){
        live=undefined;flush();
        report(s.note||(s.stderr?'系统串口服务不可用，请核查 PowerShell 和设备权限。':'串口连接已中断。'),!!s.failed||!s.note);
      }
      s.doneResolve();
    });
    s.openTimeout=setTimeout(()=>failed('连接超时。请检查端口是否已占用或已断开。'),8000);
    proc.stdin.write(['OPEN',config.port,config.baud,config.bits,config.parity,config.stop].join(' ')+'\n');
    report('正在打开 '+config.port+'…');
  }
  function write(m){
    if(hidden||live?.phase!=='open')throw Error('请先打开串口。');
    if(periodic)throw Error('请先停止循环发送。');
    const s=live,packet=payload(m),ms=m.interval??0;
    if(!Number.isInteger(ms)||ms<0||ms>60000||ms!==0&&ms<100)throw Error('循环间隔范围 100～60000 ms。');
    function once(){
      if(live!==s||s.phase!=='open'||s.pending||!s.proc.stdin.writable)throw Error('串口正忙，已停止发送。请降低发送频率。');
      s.pending=true;
      s.writeTimeout=setTimeout(()=>{s.failed=true;void close('写入超时，已断开。');},3800);
      s.proc.stdin.write(packet.cmd);
    }
    once();
    if(ms){
      periodic=setInterval(()=>{try{once();}catch(e){stop();report(e.message,true);}},ms);
      report('循环发送中 · '+ms+' ms');
    }else report();
  }
  function cancel(){if(periodic){stop();report('已停止循环发送');}}
  function clear(){queue=[];lastBatch=undefined;rx=tx=dropped=bytes=inflight=0;post({type:'cleared',seq:sequence});}
  function ack(seq){if(inflight&&seq===inflight){lastBatch=undefined;inflight=0;flush();}}
  function visible(on){
    if(hidden===!on)return;
    hidden=!on;
    if(hidden){cancel();return;}
    // A hidden VS Code webview may drop its last delivery. The client ignores duplicate sequences.
    report(lastNotice,lastError);
    if(lastBatch)post(lastBatch);else flush();
  }
  async function releaseForDownload(port,step){
    if(live?.config.port!==port)return false;
    step?.('关闭串口助手并释放 '+port);
    let t;
    try{await Promise.race([close('已释放 '+port+' 供下载使用，完成后请手动打开。'),
      new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('串口尚未释放，已停止下载。')),4200);})]);}
    finally{clearTimeout(t);}
    return true;
  }
  return {start,connect,write,close,cancel,clear,ack,visible,releaseForDownload,report,get config(){return live?.config;},
    dispose(){disposed=true;clearTimeout(timer);queue=[];return close();}};
}
module.exports={create,validate,payload,runWorker};
