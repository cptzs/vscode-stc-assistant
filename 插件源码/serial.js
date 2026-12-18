'use strict';
const path=require('node:path'),cp=require('node:child_process');
const windows=require('./system-ports'),worker=require('./serial-worker');
const {rates}=require('./baud-rates');
const MAX=16384;
function validate(c){
  if(!c||typeof c.port!=='string'||!/^COM[1-9]\d{0,3}$/.test(c.port)||
    !rates.includes(c.baud)||![7,8].includes(c.bits)||
    !['None','Even','Odd'].includes(c.parity)||!['One','Two'].includes(c.stop))throw Error('请核对串口和通信参数。');
  return {port:c.port,baud:c.baud,bits:c.bits,parity:c.parity,stop:c.stop};
}
function payload(m){
  if(typeof m.text!=='string'||!m.text.length||m.text.length>50000)throw Error('请先输入发送内容，单次最多 16 KiB。');
  let data;
  if(m.mode==='hex'){
    const tokens=m.text.trim().split(/[\s,]+/).map(n=>n.replace(/^0x/i,''));
    if(tokens.some(n=>!n.length||n.length%2!==0||/[^a-f\d]/i.test(n)))throw Error('HEX 需要成对的十六进制数字，例如 55 AA 01。');
    data=Buffer.from(tokens.join(''),'hex');
  }else{
    if(!['utf8','gbk'].includes(m.mode)||!['','\r','\n','\r\n'].includes(m.eol))throw Error('发送格式无效。');
    data=Buffer.from(m.text+m.eol,'utf8');
  }
  if(data.length>MAX)throw Error('单次发送不能超过 16 KiB。');
  return {cmd:'SEND '+(m.mode==='gbk'?'GBK':'RAW')+' '+data.toString('base64')+'\n',size:data.length};
}
function runWorker(){
  if(process.platform!=='win32')throw Error('串口助手需要 Windows。');
  const exe=path.win32.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  return cp.spawn(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',worker],
    {shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
}
function create(send,launch=runWorker){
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
  function start(input){
    const config=validate(input);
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
    proc.once('close',()=>{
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
  return {start,write,close,cancel,clear,ack,visible,releaseForDownload,report,get config(){return live?.config;},
    dispose(){disposed=true;clearTimeout(timer);queue=[];return close();}};
}
function attach(ctx,ui,out){
  const v=require('vscode');
  let panel,session,closing;
  const stateKey='stc.serial.options';
  async function open(){
    if(panel){panel.reveal();return;}
    if(closing)await closing;
    if(panel||!v.workspace.isTrusted)return;
    const win=panel=v.window.createWebviewPanel('stcAssistant.serial','串口助手',v.ViewColumn.Active,
      {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[],enableCommandUris:false});
    const post=m=>{if(win===panel)void win.webview.postMessage(m).then(undefined,()=>{});};
    const active=session=create(m=>{
      post(m);
      if(m.type==='state'&&m.phase==='open'&&m.note.startsWith('已连接'))void ctx.globalState.update(stateKey,active.config);
    });
    let scanning=false,opening=false;
    async function scan(){
      if(scanning)return;
      scanning=true;
      try{post({type:'ports',ports:await windows.list(),saved:ctx.globalState.get(stateKey)});}
      catch{post({type:'ports',ports:[],saved:ctx.globalState.get(stateKey),message:'系统未返回串口。请检查设备连接和端口权限。'});}
      finally{scanning=false;}
    }
    const receiver=win.webview.onDidReceiveMessage(async m=>{
      if(!v.workspace.isTrusted||panel!==win||!m)return;
      try{
        if(m.action==='ready'){active.report();return await scan();}
        if(m.action==='scan')return await scan();
        if(m.action==='close')return await active.close();
        if(m.action==='stop')return active.cancel();
        if(m.action==='clear')return active.clear();
        if(m.action==='ack')return active.ack(m.seq);
        if(m.action==='open'){
          if(opening||active.config||ui.busy()||!win.visible)throw Error('请等待当前任务结束再打开串口。');
          const c=validate(m.config);
          opening=true;
          try{
            const list=await windows.list();
            if(!list.some(d=>d.port===c.port))throw Error('所选串口已断开，请刷新列表。');
            if(!win.visible||panel!==win||ui.busy()||!v.workspace.isTrusted)throw Error('连接已取消。');
            active.start(c);
          }finally{opening=false;}
        }
        if(m.action==='send'&&win.visible)active.write(m);
        if(m.action==='copy'&&win.visible&&typeof m.text==='string'&&m.text.length<=3500000){
          await v.env.clipboard.writeText(m.text);active.report('已复制当前显示的记录。');
        }
      }catch(e){active.report(e.message||'操作失败',true);}
    });
    const visibility=win.onDidChangeViewState(()=>active.visible(win.visible));
    win.onDidDispose(()=>{receiver.dispose();visibility.dispose();if(panel===win){panel=undefined;closing=active.dispose();}});
    win.webview.html=require('./serial-panel').html();
  }
  ctx.subscriptions.push({dispose(){panel?.dispose();}});
  return {open,releaseForDownload:async(port,step)=>{
    if(!session||!await session.releaseForDownload(port,step))return false;
    out.appendLine('已关闭串口助手的 '+port+'，下载后不会自动打开。');
    return true;
  }};
}
module.exports={attach,create,validate,payload,runWorker};

