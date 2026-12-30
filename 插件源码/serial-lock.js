'use strict';
// The OS owns this pipe for the lifetime of the holder. No persistent lock files.
const net=require('node:net');
const labels={cli:'CLI 串口助手',editor:'VS Code 串口助手',isp:'STC 串口下载'};
function pipe(port){
  if(!/^(COM[1-9]\d{0,3}|LOOP)$/.test(port))throw Error('串口名称无效。');
  return '\\\\.\\pipe\\mcu-assistant-port-'+port;
}
function owner(port){
  const name=pipe(port);
  return new Promise(resolve=>{
    const socket=net.connect(name);
    function finish(s){socket.destroy();resolve(Object.hasOwn(labels,s)?labels[s]:null);}
    socket.setTimeout(350,()=>finish(''));
    socket.once('data',b=>finish(b.toString()));
    socket.once('error',()=>finish(''));
    socket.once('close',()=>finish(''));
  });
}
async function acquire(port,kind){
  if(!Object.hasOwn(labels,kind))throw Error('串口用途无效。');
  const server=net.createServer(s=>{s.on('error',()=>{});s.setTimeout(500,()=>s.destroy());s.end(kind,()=>s.destroy());});
  try{
    await new Promise((ok,no)=>server.once('error',no).listen(pipe(port),ok));
  }catch(e){
    if(!['EADDRINUSE','EACCES'].includes(e.code))throw e;
    const held=await owner(port);
    throw Object.assign(Error(port+' 已被占用或不可访问'+(held?' · '+held:'')+'，请先释放端口。'),{exit:6,code:'BUSY'});
  }
  return ()=>server.listening?new Promise(resolve=>server.close(resolve)):Promise.resolve();
}
module.exports={acquire,owner};
