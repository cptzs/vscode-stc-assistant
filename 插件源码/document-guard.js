'use strict';
// A per-document, local exclusion signal. No document contents cross the pipe.
const crypto=require('node:crypto'),net=require('node:net'),path=require('node:path');
async function claim(file){
  const name='mcu-doc-'+crypto.createHash('sha256').update(path.resolve(file).toLowerCase()).digest('hex');
  const server=net.createServer(socket=>socket.destroy());
  const endpoint=process.platform==='win32'?'\\\\.\\pipe\\'+name:'\0'+name;
  return new Promise((resolve,reject)=>{
    server.once('error',e=>['EADDRINUSE','EACCES'].includes(e.code)?resolve(null):reject(e));
    server.listen(endpoint,()=>resolve(()=>server.close()));
  });
}
module.exports={claim};
