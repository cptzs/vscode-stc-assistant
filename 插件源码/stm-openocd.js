'use strict';
const net=require('node:net'),{spawn}=require('node:child_process');
async function freePort(){
  return new Promise((ok,fail)=>{
    const server=net.createServer();
    server.once('error',fail);
    server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>ok(port));});
  });
}
function start(exe,cwd,debug,log,timeoutMs,info,failure){
  const samples=new (require('node:events').EventEmitter)();
  const child=spawn(exe,['-f','session.cfg'],{cwd,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='',ready=false,done=false,finish;
  const closed=new Promise(r=>finish=r);
  const stop=()=>{if(!done)child.kill();return closed;};
  const started=new Promise((ok,fail)=>{
    const timeout=setTimeout(()=>{fail(Error('OpenOCD 等待超时，请先检查连接和目标状态。'));void stop();},timeoutMs);
    function complete(){
      if(ready)return;ready=true;clearTimeout(timeout);
      if(output.includes('MCU_READY')&&info(output)&&(!debug||!done))ok(info(output));
      else fail(Error(failure(output)));
    }
    child.once('error',e=>{output+=e.message;complete();});
    child.once('close',()=>{done=true;finish();complete();});
    for(const stream of [child.stderr,child.stdout]){
      stream.setEncoding('utf8');
      let carry='';
      stream.on('data',chunk=>{
        if(!ready)output=(output+chunk).slice(-32000);
        const lines=(carry+chunk).split(/\r?\n/);carry=lines.pop();
        for(const line of lines)if(line){
          if(stream===child.stdout&&line.startsWith('EVR_DATA '))samples.emit('words',line.slice(9));
          else log(line);
        }
        if(debug&&output.includes('MCU_READY'))complete();
      });
    }
  });
  return {started,stop,closed,samples};
}
module.exports={freePort,start};
