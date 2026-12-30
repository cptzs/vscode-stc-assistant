'use strict';
// Opt-in for a trusted local controller, never selected by a project file.
// No probe is opened here. Each native process has one bounded request.
const net=require('node:net'),{randomBytes}=require('node:crypto');
function configuration(key,part,params){
  const op=params[0];
  if(key===undefined||!['detect','burn'].includes(op))return;
  const i=params.indexOf('-d'),port=params[i+1];
  if(!/^[a-f0-9]{32}$/.test(key)||part!=='STC8A8K64D4'||i<0||
     !/^COM[1-9]\d{0,3}$/.test(port)||!params.includes('-s')||params.includes('-h'))
    throw Error('外部复位同步仅用于指定的 STC8A8K64D4 串口和本机临时管道。');
  return {part,port,op,path:'\\\\.\\pipe\\mcu-reset-'+key};
}
function waitForRelease(cfg,pid,signal){
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    if(!Number.isSafeInteger(pid)||pid<=0)throw Error('无法绑定下载器进程。');
    const nonce=randomBytes(16).toString('hex');
    const client=net.createConnection(cfg.path);
    let line='',finished=false;
    const timer=setTimeout(()=>finish('等待外部复位释放超时'),3000);
    function cancel(){finish('外部复位同步已取消');}
    function finish(reason){
      if(finished)return;
      finished=true;
      clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
      client.destroy();
      if(reason)reject(Error(reason+'，已停止，未授予擦除许可。'));
      else resolve();
    }
    signal.addEventListener('abort',cancel,{once:true});
    client.once('connect',()=>{
      if(!finished)client.write(JSON.stringify({event:'reset-request',nonce,part:cfg.part,
        port:cfg.port,op:cfg.op,pid})+'\n');
    });
    client.on('error',()=>finish('无法连接外部复位控制器'));
    client.once('close',()=>finish('外部复位控制器未确认释放'));
    client.setEncoding('utf8');
    client.on('data',s=>{
      line+=s;
      if(line.length>256)return finish('外部复位回复超长');
      const pos=line.indexOf('\n');
      if(pos<0)return;
      let reply;
      try{reply=JSON.parse(line);}catch{}
      if(pos!==line.length-1||reply?.event!=='reset-released'||reply.nonce!==nonce||
         Object.keys(reply).length!==2)return finish('外部复位确认不匹配');
      finish();
    });
  });
}
module.exports={configuration,waitForRelease};
