'use strict';
// Windows / Node 24. Exercise the real named pipe, with only in-memory ISP streams.
const assert=require('node:assert/strict'),fs=require('node:fs'),net=require('node:net');
const cp=require('node:child_process'),{basename}=require('node:path'),{randomBytes}=require('node:crypto');
const {EventEmitter,once}=require('node:events'),{PassThrough}=require('node:stream');
const {setImmediate:tick}=require('node:timers/promises');
const part='STC8A8K64D4',port='COM3',pid=42123;
const request='STC_RESET_REQUEST\n',release='STC_RESET_RELEASED\n';
const erase='STC_CONFIRM_ERASE\n',permit='STC_ERASE_OK\n';
const variable='MCU_ASSISTANT_RESET_PIPE',previous=process.env[variable];
const key=()=>randomBytes(16).toString('hex');
const fixture=Buffer.from('in-memory ISP reset fixture'),dist=require('../distribution');
const checksum=fs.readFileSync(require.resolve('../flash'),'utf8').match(/const checksum='([a-f0-9]{64})'/)[1];
const {readFile}=fs.promises,{spawn}=cp,{sha}=dist;
let child,spawns=0;
cp.spawn=(exe,argv,options)=>{
  assert.equal(basename(exe),'newisp.exe');
  ++spawns;
  const proc=Object.assign(new EventEmitter(),{pid,argv,options,exitCode:null,writes:[],
    stdin:options.stdio[0]==='pipe'?new PassThrough():null,
    stdout:new PassThrough(),stderr:new PassThrough()});
  proc.stdin?.on('data',b=>{proc.writes.push(b.toString());proc.emit('input');});
  proc.close=code=>{
    assert.equal(proc.exitCode,null);
    proc.exitCode=code;
    proc.stdout.end();proc.stderr.end();proc.emit('close',code);
  };
  proc.kill=()=>{proc.killed=true;setImmediate(()=>proc.close(1));};
  child=proc;
  queueMicrotask(()=>proc.emit('spawn'));
  return proc;
};
dist.sha=b=>b===fixture?checksum:sha(b);
const flash=require('../flash');
cp.spawn=spawn;dist.sha=sha;
fs.promises.readFile=async file=>{assert.equal(basename(file),'newisp.exe');return fixture;};

async function exercise(op,mode){
  const sync=mode!=='default'&&mode!=='unsolicited'&&mode!=='late',burn=op==='burn';
  const id=key(),pipe='\\\\.\\pipe\\mcu-reset-'+id;
  const sockets=new Set(),received=Promise.withResolvers(),controller=new AbortController();
  let buffer='',connections=0,protectedCount=0,written=0,timer;
  const server=net.createServer(socket=>{
    sockets.add(socket);connections++;
    socket.setEncoding('utf8');
    socket.on('error',e=>received.reject(e));
    socket.on('data',chunk=>{
      buffer+=chunk;
      if(buffer.includes('\n'))received.resolve(socket);
    });
  });
  const timeout=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error(op+' '+mode+' exceeded test deadline')),6500);
  });
  const wait=p=>Promise.race([p,timeout]);
  try{
    if(sync)process.env[variable]=id;else delete process.env[variable];
    if(sync&&mode!=='missing'){
      server.listen(pipe);await wait(once(server,'listening'));
    }
    const messages=[];
    const update=Object.assign((s,n)=>messages.push([s,n]),{signal:controller.signal,
      protect:()=>protectedCount++,written:()=>written++});
    const args=burn?flash.args({...flash.defaults(part),port},'fixture.hex'):['detect','-s','-d',port];
    child=null;
    const outcome=flash.invoke(args,part,()=>{},__dirname,update);
    outcome.catch(()=>{}); // A failure may arrive while waiting for the request.
    await tick();
    const proc=child;
    assert(proc,op+' '+mode+' did not spawn');
    const {env,stdio}=proc.options;
    assert.deepEqual(proc.argv,args);
    assert.equal(env.STC_ASSISTANT_RESET_SYNC,sync?'1':undefined);
    assert.equal(env.STC_ASSISTANT_ERASE_GATE,burn?'1':undefined);
    assert.equal(env[variable],undefined);
    assert.equal(stdio[0],burn||sync?'pipe':'ignore');
    const emit=s=>proc.stderr.write(s);
    async function denied(pattern,expected=[]){
      await assert.rejects(wait(outcome),pattern);
      await tick();
      assert.deepEqual(proc.writes,expected,mode);
      assert.equal(protectedCount,0);assert.equal(written,0);
    }
    assert.equal(messages.length,0);
    const wake='STC_UART t=100 wake_tx=1 round=1 wait_ms=30\n';
    if(mode==='default'){
      proc.stdout.write('STC_UART t=90 purge_rx=0\n'+wake.trim());
      assert.equal(messages.length,0);
      emit('STC_UART t=91 line_check stage=open-verify result=ok\n');
      proc.stdout.write('\nSTC_UART t=135 wake_tx=2 round=1\n');
      assert.equal(messages.length,1);
      assert.match(messages[0][0],/COM3 已就绪.*一次复位键/);
      proc.stdout.write('STC_UART t=160 status_chunk=1 buffered=0 round=1\nSTC_UART t=280 status_chunk=29 buffered=1 round=1\n');
      assert.equal(messages.length,2);
      assert.match(messages[1][0],/正在核对握手/);
      assert.deepEqual(proc.writes,[]);
      assert.equal(protectedCount,0);
    }else if(mode==='late'){
      emit('STC_PROGRESS 5\n');
      proc.stdout.write(wake);
      assert.equal(messages.length,1);
      assert.equal(messages[0][1],5);
    }else if(sync){
      proc.stdout.write(wake);
      assert.equal(messages.length,0);
    }
    if(mode==='unsolicited'){emit(request);return await denied(/非预期/);}
    if(mode==='early'){emit(erase);return await denied(/拒绝擦除/);}
    if(sync){
      proc.stdout.write(request+erase);
      emit(' '+request);
      emit('x'.repeat(4097));emit(request);
      emit('log '+request+'STC_RESET_RE');
      await tick();
      assert.equal(connections,0);assert.deepEqual(proc.writes,[]);
      emit('QUEST\n');
      if(mode==='missing')return await denied(/无法连接/);
      const peer=await wait(Promise.race([received.promise,outcome.then(()=>assert.fail('premature success'))]));
      assert.equal(buffer.indexOf('\n'),buffer.length-1);
      const data=JSON.parse(buffer);
      assert.match(data.nonce,/^[a-f0-9]{32}$/);assert.notEqual(data.nonce,id);
      assert.deepEqual(data,{event:'reset-request',nonce:data.nonce,part,port,op,pid});
      assert.deepEqual(proc.writes,[]);
      const answer={event:'reset-released',nonce:data.nonce},line=JSON.stringify(answer);
      if(mode==='timeout')return await denied(/超时/);
      if(mode==='cancel'){
        controller.abort(Error('cancelled by test'));peer.write(line+'\n');
        return await denied(/cancelled by test/);
      }
      if(mode==='peer-close'){peer.end(line);return await denied(/未确认释放|无法连接/);}
      if(mode==='child-close'){proc.close(0);return await denied(/未完成外部复位同步/);}
      if(mode==='wrong-nonce'){
        peer.end(JSON.stringify({...answer,nonce:id})+'\n');
        return await denied(/不匹配/);
      }
      if(mode==='invalid'){peer.end('bad JSON\n');return await denied(/不匹配/);}
      if(mode==='long'){peer.end('X'.repeat(257));return await denied(/超长/);}
      if(mode==='extra'){peer.end(JSON.stringify({...answer,erase:true})+'\n');return await denied(/不匹配/);}
      if(mode==='duplicate'){emit(request);return await denied(/非预期/);}
      if(mode==='race'){emit(erase);return await denied(/拒绝擦除/);}
      const token=once(proc,'input');
      peer.write(line.slice(0,15));await tick();
      peer.write(line.slice(15));await tick();
      assert.deepEqual(proc.writes,[]);
      peer.write('\n');await wait(token);
      assert.deepEqual(proc.writes,[release]);assert.equal(protectedCount,0);
      assert.equal(connections,1);
      if(mode==='repeat-after'){emit(request);return await denied(/非预期/,[release]);}
      if(mode==='truncated'){
        emit(erase.trim());proc.close(0);
        return await denied(/下载器返回|擦除/,[release]);
      }
    }
    if(!burn){
      emit(erase);assert.equal(protectedCount,0);
    }else{
      assert(proc.stdin.writable);
      emit(' '+erase);
      emit('x'.repeat(4097));emit(erase);
      emit('STC_CONFIRM_');assert.equal(protectedCount,0);emit('ERASE\n');
      assert.equal(protectedCount,1);assert(proc.stdin.writableEnded);
      controller.abort();assert(!proc.killed);
    }
    proc.close(0);await wait(outcome);
    assert.deepEqual(proc.writes,[...(sync?[release]:[]),...(burn?[permit]:[])]);
    assert.equal(written,burn?1:0);
    assert.equal(connections,sync?1:0);
  }finally{
    clearTimeout(timer);controller.abort();
    for(const socket of sockets)socket.destroy();
    if(server.listening)await new Promise(resolve=>server.close(resolve));
  }
}

(async()=>{
  process.env[variable]='invalid';
  await assert.rejects(flash.invoke(['detect','-s','-d',port],part),/外部复位同步/);
  process.env[variable]=key();
  await assert.rejects(flash.invoke(['detect','-h','-d',''],part),/外部复位同步/);
  await assert.rejects(flash.invoke(['detect','-s','-d',port],'STC32G12K128'),/外部复位同步/);
  assert.equal(spawns,0);
  for(const op of ['detect','burn']){
    for(const mode of ['default','success','cancel','child-close'])await exercise(op,mode);
  }
  await exercise('burn','late');
  for(const mode of ['unsolicited','early','missing','peer-close','wrong-nonce','invalid','long','extra',
    'duplicate','race','repeat-after','truncated','timeout'])await exercise('burn',mode);
  console.log('PASS local reset pipe, split tokens, nonce, cancellation, timeout, disconnect and independent erase gate');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  fs.promises.readFile=readFile;
  if(previous===undefined)delete process.env[variable];else process.env[variable]=previous;
});
