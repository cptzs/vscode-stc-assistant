'use strict';
// Run in its own process against the staged JS and the I/O-free test peer.
const {strict:assert}=require('node:assert'),cp=require('node:child_process'),net=require('node:net');
const {randomBytes}=require('node:crypto'),{once}=require('node:events'),path=require('node:path');
const [stage,peer]=process.argv.slice(2);
const spawn=cp.spawn;
let child;
cp.spawn=(exe,argv,opts)=>{
  assert.equal(path.basename(exe),'newisp.exe');
  assert.equal(path.basename(peer),'reset-peer.exe');
  assert.equal(opts.env.STC_ASSISTANT_RESET_SYNC,'1');
  assert.equal(opts.env.MCU_ASSISTANT_RESET_PIPE,undefined);
  return child=spawn(peer,[argv[0]],opts);
};
const flash=require(path.join(stage,'flash.js'));
cp.spawn=spawn;
async function run(op){
  const id=randomBytes(16).toString('hex'),received=[];
  process.env.MCU_ASSISTANT_RESET_PIPE=id;
  const server=net.createServer(socket=>{
    let text='';
    socket.on('data',b=>{
      text+=b;
      if(!text.endsWith('\n'))return;
      const msg=JSON.parse(text);
      assert.equal(msg.pid,child.pid);
      assert.equal(msg.op,op);
      assert.equal(msg.event,'reset-request');
      assert.match(msg.nonce,/^[0-9a-f]{32}$/);
      received.push(msg);
      setTimeout(()=>socket.end(JSON.stringify({event:'reset-released',nonce:msg.nonce})+'\n'),150);
    });
  });
  server.listen('\\\\.\\pipe\\mcu-reset-'+id);
  await once(server,'listening');
  try{
    const transcript=await flash.invoke([op,'-s','-d','COM123'],'STC8A8K64D4');
    assert.equal(received.length,1);
    assert.match(transcript,/RELEASE_SEEN/);
    assert.equal(transcript.includes('SEPARATE_ERASE_SEEN'),op==='burn');
  }finally{server.close();}
}
(async()=>{
  for(const op of ['detect','burn'])await run(op);
  console.log('PASS real Windows pipes, Node controller, native release and independent erase gates, no device');
})().catch(e=>{console.error(e);process.exitCode=1;});
