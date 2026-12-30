'use strict';
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream'),{setTimeout:sleep}=require('node:timers/promises');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const cli=require('../mcu-cli'),api=require('../serial-cli'),monitor=require('../serial-monitor');
const shared=require('../serial-session'),lock=require('../serial-lock');
const parse=(...args)=>cli.parse(['serial',...args]);
const run=(...args)=>api.execute(parse(...args),'registry','dev');
const text=Buffer.from('分包OK尾');
function simulated(){
  const p=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()});
  p.close=()=>p.emit('close',0);
  p.stdin.on('data',chunk=>{
    const s=chunk.toString();
    if(s.startsWith('OPEN'))setImmediate(()=>p.stdout.write('OPENED\n'));
    if(s.startsWith('SEND'))p.stdout.write('TX '+s.trim().split(' ')[2]+'\n');
    if(s.startsWith('CLOSE'))setImmediate(p.close);
  });
  p.rx=buf=>p.stdout.write('RX '+buf.toString('base64')+'\n');
  return p;
}
async function backend(){
  const config=monitor.configuration('COM9989',230400,'7E2');
  assert.deepEqual(config,shared.validate({port:'COM9989',baud:230400,bits:7,parity:'Even',stop:'Two'}));
  assert.throws(()=>monitor.configuration('COM1',128000));
  assert.throws(()=>monitor.configuration('COM1',9600,'8X0'));
  assert.throws(()=>monitor.packet({encoding:'hex',input:'F'}));
  assert.throws(()=>monitor.packet({encoding:'utf8',input:'x',count:3,interval:10}));
  assert.throws(()=>monitor.reader({duration:60001}));
  assert.throws(()=>monitor.reader({encoding:'hex',until:'ABC'}));
  assert.throws(()=>parse('send','--session','x','--input','x'));
  assert.throws(()=>parse('open','--port','COM3','--baud','115200'));
  await assert.rejects(run('open','--port','LOOP','--baud','115200','--approval','YES'),{exit:7});
  await assert.rejects(monitor.connect(config,{list:async()=>[],launch:()=>assert.fail()}),{code:'TARGET'});
  const p=simulated(),dev=await monitor.connect(config,{list:async()=>[config],launch:()=>p});
  try{
    assert.equal(await lock.owner(config.port),'CLI 串口助手');
    for(const kind of ['editor','isp'])await assert.rejects(lock.acquire(config.port,kind),{code:'BUSY'});
    const result=dev.read(monitor.reader({until:'包OK',duration:500}));
    p.rx(text.subarray(0,4));p.rx(text.subarray(4));
    assert.equal((await result).data,'分包OK');
    assert.equal((await dev.read(monitor.reader({duration:0}))).data,'尾');
    const bytes=Buffer.alloc(16384,0xff);
    for(let i=0;i<17;i++)p.rx(bytes);
    assert.equal(dev.status().unread,monitor.capacity);
    assert.equal(dev.status().dropped,bytes.length);
    assert.equal(dev.clear().discarded,monitor.capacity);
    const waiting=dev.read(monitor.reader({duration:1000}));
    assert.throws(()=>dev.read(monitor.reader({duration:0})),{code:'BUSY'});
    p.close();
    await assert.rejects(waiting,{code:'DISCONNECTED'});
    await dev.closed;
  }finally{await dev.stop();}
  for(const kind of ['editor','isp']){
    const release=await lock.acquire(config.port,kind);
    try{await assert.rejects(lock.acquire(config.port,'cli'),{code:'BUSY'});}finally{await release();}
  }
}
async function sessions(){
  const open=approval=>run('open','--port','LOOP','--baud','230400','--approval',approval);
  let session=(await open('READ')).session;
  const cmd=(name,...args)=>run(name,'--session',session,...args);
  try{
    await assert.rejects(cmd('send','--encoding','utf8','--input','PING'),{code:'APPROVAL'});
    await assert.rejects(open('TX'),{code:'BUSY'});
    assert.equal((await cmd('status')).writable,false);
    await assert.rejects(api.execute(parse('status','--session',session),'other','dev'),{code:'SESSION'});
  }finally{await cmd('close');}
  await assert.rejects(cmd('status'),{code:'SESSION'});
  session=(await open('TX')).session;
  let closed=false;
  try{
    const read=(...args)=>cmd('read','--duration-ms','500',...args);
    const send=(mode,s,...args)=>cmd('send','--encoding',mode,'--input',s,...args);
    await assert.rejects(cmd('exchange','--encoding','utf8','--input','X','--duration-ms','60001'),{code:'ARGUMENT'});
    assert.equal((await cmd('status')).tx,0);
    const result=await cmd('exchange','--encoding','utf8','--input','PONG','--eol','crlf','--until','PONG','--duration-ms','1000');
    assert(result.matched&&result.sentBytes===6&&result.data==='PONG');
    await assert.rejects(cmd('exchange','--encoding','utf8','--input','Y','--duration-ms','1000'),{code:'UNREAD'});
    const file=path.join(await fs.mkdtemp(path.join(os.tmpdir(),'serial-')),'rx.bin');
    assert.equal((await read('--until','0D0A','--encoding','hex','--out',file)).data,'0D0A');
    assert.deepEqual(await fs.readFile(file),Buffer.from('\r\n'));
    await assert.rejects(read('--out',file),{code:'OUTPUT'});
    await send('hex','00 55 AA FF');
    assert.equal((await read('--until','00 55 AA','--encoding','hex')).data,'0055AA');
    assert.equal((await read('--max-bytes','1','--encoding','hex')).data,'FF');
    await send('gbk','中文调试');
    assert.equal((await read('--until','文','--encoding','gbk')).data,'中文');
    assert.equal((await read('--until','试','--encoding','gbk')).data,'调试');
    await assert.rejects(send('gbk','🎁'),{code:'ENCODING'});
    const w=await cmd('read','--duration-ms','30','--until','none');
    assert(!w.matched&&w.reason==='timeout'&&!w.bytes);
    await cmd('clear');
    const pending=read('--until','ABAB');
    await send('utf8','AB','--count','2','--interval-ms','100');
    assert.equal((await pending).data,'ABAB');
    const stats=await cmd('status');
    assert(stats.rx===4&&stats.tx===4&&!stats.dropped);
    const waiting=assert.rejects(cmd('read','--duration-ms','60000'),{code:'DISCONNECTED'});
    for(let i=0;i<25&&!(await cmd('status')).reading;i++)await sleep(10);
    assert.equal((await cmd('close')).phase,'closed');
    closed=true;
    await waiting;
  }finally{if(!closed)await cmd('close');}
}
(async()=>{
  await backend();
  if(process.platform==='win32')await sessions();
  console.log('PASS serial CLI permissions, port owners, framing, workers, binary, encoding, replies, limits, disconnect');
})().catch(e=>{console.error(e);process.exitCode=1;});
