'use strict';
// Packaged CLI only. All traffic stays in the isolated profile's LOOP worker.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync,execFile}=require('node:child_process'),assert=require('node:assert/strict');
const root=fs.realpathSync(process.argv[2]);
assert.equal(path.dirname(root).toLowerCase(),path.resolve(os.tmpdir()).toLowerCase());
assert.match(path.basename(root),/^mcu-cli-[a-f0-9]{32}$/);
const exe=path.join(root,'user/User/globalStorage/lidranger.mcu-assistant/cli/bin/mcu-assistant.exe');
const dir=fs.mkdtempSync(path.join(root,'suite-')),file=path.join(dir,'batch.json');
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../docs/3.0.0/cli/test-serial.example.json')));
assert.equal(data.serial.port,'LOOP');
const save=()=>fs.writeFileSync(file,JSON.stringify(data));
const opts={encoding:'utf8',windowsHide:true,timeout:30000};
const call=(args,status=0)=>{
  let raw;
  try{raw=execFileSync(exe,['--format','json',...args],opts);}
  catch(e){assert.equal(e.status,status,e.stdout||e.message);raw=e.stdout;}
  const result=JSON.parse(raw);
  assert.equal(result.ok,!status,raw);
  return status?result.error:result.data;
};
async function main(){
  save();
  const session=call(['serial','open','--port','LOOP','--baud','230400','--approval','TX']).session;
  try{
    const preview=()=>call(['test','check','--file',file]);
    const run=p=>['test','run','--serial',session,'--file',file,'--plan',p.planId,'--approval',p.approval];
    const plan=preview(),html=path.join(dir,'serial.html'),json=path.join(dir,'serial.json');
    assert.equal(plan.approval,'TX');
    assert.equal(call(run({...plan,approval:'READ'}),7).code,'APPROVAL');
    const ok=call([...run(plan),'--html',html,'--out',json]);
    assert.deepEqual(ok.totals,{total:4,passed:4,failed:0,skipped:0});
    assert.equal(ok.cases[2].serial.sentBytes,4);
    assert.equal(call(['test','status','--serial',session]).job,ok.job);
    assert.equal(call([...run(plan),'--html',html],4).code,'OUTPUT');
    const copied=path.join(dir,'copy.html');
    call(['test','report','--file',json,'--out',copied]);
    assert.equal(fs.readFileSync(copied,'utf8'),fs.readFileSync(html,'utf8'));
    data.serial.baud=9600;save();
    assert.equal(call(run(plan),4).code,'STALE');
    assert.equal(call(run(preview()),6).code,'TARGET');
    data.serial.baud=230400;data.serial.framing='8E1';save();
    assert.equal(call(run(preview()),6).code,'TARGET');
    delete data.serial.framing;
    data.cases[0].serial.expect.equals='不匹配';
    save();
    const failed=path.join(dir,'failed.html'),bad=path.join(dir,'failed.json');
    const e=call([...run(preview()),'--out',bad,'--html',failed],11);
    assert.equal(e.code,'ASSERTION');
    assert.deepEqual(e.details.suite.totals,{total:4,passed:2,failed:2,skipped:0});
    assert.equal(JSON.parse(fs.readFileSync(bad)).state,'failed');
    assert(fs.readFileSync(failed,'utf8').includes('不匹配'));
    data.cases=[{name:'等待',serial:{timeoutMs:8000,until:'HELLO',expect:{contains:'HELLO'}}}];
    save();
    const read=preview();
    assert.equal(read.approval,'READ');
    const pending=new Promise(resolve=>execFile(exe,['--format','json',...run(read)],opts,(err,raw)=>resolve({err,raw})));
    let job;
    for(let i=0;i<10&&!job;i++){
      await new Promise(r=>setTimeout(r,120));
      const r=call(['test','status','--serial',session]);
      if(r.state==='running')job=r.job;
    }
    assert(job);
    assert.equal(call(['test','cancel','--serial',session,'--job','wrong'],6).code,'JOB');
    assert(call(['test','cancel','--serial',session,'--job',job]).cancelling);
    const end=await pending;
    assert.equal(end.err?.code,9,end.raw);
    assert.equal(JSON.parse(end.raw).error.details.suite.state,'cancelled');
    assert.equal(call(['serial','status','--session',session]).reading,false);
    console.log('PASS packaged serial suite, UTF8/GBK/HEX, stale, approval, JSON, HTML, cancellation',dir);
  }finally{call(['serial','close','--session',session]);}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
