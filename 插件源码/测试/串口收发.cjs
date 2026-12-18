const cp=require('node:child_process'),assert=require('node:assert/strict');
const path=require('node:path'),dir=path.resolve(__dirname,'..');
const serial=require(path.join(dir,'serial.js')),src=require(path.join(dir,'serial-worker.js'));
const simulated=src.replace(/  \$serial=\[System.IO.Ports.SerialPort\].+/, '$$serial=[pscustomobject]@{Handshake=0;DtrEnable=0;RtsEnable=0;ReadTimeout=0;WriteTimeout=0;ReadBufferSize=0;IsOpen=$$true;BytesToRead=0;Buf=$$null}\n'+
' $serial|Add-Member ScriptMethod Open { }\n $serial|Add-Member ScriptMethod Dispose { }\n'+
' $serial|Add-Member ScriptMethod Read {param($b,$i,$n) [Array]::Copy($this.Buf,0,$b,$i,$n);$this.BytesToRead=0;return $n}\n'+
' $serial|Add-Member ScriptMethod Write {param($b,$i,$n) $this.Buf=$b;$this.BytesToRead=$n}');
assert(!simulated.includes('SerialPort]::new'));
for(const text of ['01 QQ','f f','0xa 0xb','  ','0x','00'.repeat(16385)])assert.throws(()=>serial.payload({mode:'hex',text}));
assert.equal(serial.payload({mode:'hex',text:'0x55, 0xAA 00ff'}).size,4);
for(const port of ['COM0','COM1;&','COM10\nOPEN','\\\\.\\COM2'])assert.throws(()=>serial.validate({port,bits:8,baud:115200,stop:'One',parity:'None'}));
assert.throws(()=>serial.payload({mode:'utf8',text:'字'.repeat(6000),eol:''}));
let step=0,log=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn){for(let i=0;i<120;i++){if(fn())return;await sleep(30);}throw Error('Timeout '+JSON.stringify(log).slice(0,1200));}
const s=serial.create(m=>{log.push(m);if(m.type==='data')s.ack(m.seq);},()=>{
 const save=cp.spawn;cp.spawn=(e,a,o)=>{a[a.length-1]=simulated;const c=save(e,a,o);c.stderr.on('data',x=>console.error(x.toString()));return c;};
 try{return serial.runWorker();}finally{cp.spawn=save;}
});
(async()=>{
 s.start({port:'COM3',bits:8,baud:115200,stop:'One',parity:'None'});
 await waitFor(()=>log.find(m=>m.phase==='open'));
 const records=()=>log.filter(x=>x.rows).flatMap(x=>x.rows).map(x=>[x.dir,Buffer.from(x.b64,'base64').toString('hex')]);
 for(const [mode,text,expected] of [['utf8','中文','e4b8ade69687'],['hex','00 55 AA FF','0055aaff'],['gbk','中文','d6d0cec4']]){
  s.write({mode,text,eol:''});
  await waitFor(()=>records().length>=step+2);
  assert.deepEqual(records().slice(step,step+2),[['TX',expected],['RX',expected]]);step+=2;
 }
 assert.throws(()=>s.write({mode:'hex',text:'01',interval:10}));
 s.write({mode:'gbk',text:'🎁',eol:''});await waitFor(()=>log.some(m=>m.error&&m.note.includes('GBK')));
 s.write({mode:'hex',text:'01',interval:120});await waitFor(()=>records().length>=step+4);
 s.visible(false);
 assert.throws(()=>s.write({mode:'hex',text:'01'}));assert(!log.at(-1).repeat);
 await sleep(190);s.visible(true);
 assert(!log.filter(m=>m.type==='state').at(-1).repeat);
 s.cancel();
 assert.equal(await s.releaseForDownload('COM4'),false);
 assert.equal(await s.releaseForDownload('COM3'),true);
 console.log('PASS PowerShell mock loopback, utf8, gbk, binary, periodic stop, port ownership and close',records().length);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>s.dispose());
