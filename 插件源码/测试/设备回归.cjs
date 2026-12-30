'use strict';
// Exercise the actual probe-list entry. No process or device is opened.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const cp=require('node:child_process'),util=require('node:util');
const syntax=require('../stm32-syntax'),mi=require('../stm32-mi');
const file=path.resolve('中文目录/main.c'),dir=path.dirname(file),gcc=path.join(dir,'gcc.exe');
const flags=syntax.syntaxArgs({directory:dir,arguments:[gcc,'-c',file]},file,gcc,true);
assert(flags.includes('-fno-diagnostics-show-caret'));
const excerpt=syntax.snapshotExcerpt(file,'\uFEFF// x\r\n\r\nint changed_unsaved = ;');
assert.match(excerpt(file+':3:23: error: bad'),/3 \| int changed_unsaved = ;/);
assert.equal(excerpt('other.c:3:23: error: bad'),'other.c:3:23: error: bad');
for(const encoded of ['\\326\\320\\316\\304','\\344\\270\\255\\346\\226\\207']){
  assert.equal(mi.decode('*stopped,frame={fullname="D:/'+encoded+'/startup.s"}').data.frame.fullname,'D:/中文/startup.s');
}
async function checkBuffer(){
  const project=require('../stm32-project'),build=require('../stm32-build');
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'MCU 未保存 '));
  const m=await project.create(dir,'cmsis',undefined,'STM32F103RCT6');
  const source=path.join(dir,m.main),saved=await fs.readFile(source,'utf8');
  const {elf}=await build.build(dir);
  const output=cp.execFileSync('arm-none-eabi-gdb.exe',['-nx','-nh','-q','--interpreter=mi2','-iex','set auto-load off',path.basename(elf)],{
    cwd:path.dirname(elf),encoding:'utf8',timeout:30000,windowsHide:true,
    input:'1-break-insert Reset_Handler\n2-break-insert main\n3-gdb-exit\n'
  });
  const paths=output.split(/\r?\n/).filter(line=>/^[12]\^done,/.test(line)).map(line=>mi.decode(line).data.bkpt.fullname);
  assert.equal(paths.length,2);
  for(const file of paths){assert.equal(path.relative(dir,file).startsWith('..'),false);await fs.access(file);}
  assert.match(paths[0],/startup_stm32f103xe\.s$/i);assert.equal(path.normalize(paths[1]),source);
  const logs=[];
  const check=text=>syntax.syntax(dir,m.main,{log:l=>logs.push(l)},text);
  for(const line of ['#include "EventRecorder.h"','int saved_only = 71;']){
    await fs.writeFile(source,'\n\n'+line+'\n');
    for(const input of ['int changed_unsaved = ;','#include "absent_acceptance.h"']){
      logs.length=0;
      await assert.rejects(check('\n\n'+input+'\n'),e=>{
        for(const text of [e.message,logs.join('\n')]){
          assert.match(text,/main\.c:3:\d+:/);assert(text.includes('3 | '+input),text);
          assert(!text.includes(line),text);
        }
        return true;
      });
    }
    await check(saved);
  }
  await fs.writeFile(source,saved);
  console.log('PASS Arm GCC CMake build, unsaved syntax and include diagnostics, changed disk, recovery',dir);
}
async function run(){
  if(process.argv.includes('--compile'))await checkBuffer();
  const flash=require('../flash'),ports=require('../ports'),dist=require('../distribution');
  assert.equal(require('../stc-parameters').catalog('STC32G144K246').interfaces.usb.readOnly,true);
  assert.match(require('../quick').form('.', {...flash.defaults('STC32G144K246'),method:'usb'},{}).writeBlock,/擦除前/);
  assert.match(flash.writeBlock('STC32G12K128','usb'),/暂停/);
  assert.throws(()=>flash.args({...flash.defaults('STC32G144K246'),method:'usb'},'image.hex'),/擦除前/);
  const orig={read:fs.readFile,exec:cp.execFile,scan:ports.scan,sha:dist.sha};
  let plugged=false,calls=0;
  try{
    const mock=()=>{throw Error('unexpected subprocess');};
    mock[util.promisify.custom]=async(exe,args)=>{
      assert.equal(path.basename(exe),'Link1D.exe');assert.deepEqual(args,['--list']);calls++;
      if(!plugged)throw Object.assign(Error('unplugged'),{stdout:'{"reason":"no-link1d"}'});
      return {stdout:'{"event":"link","id":"34BF:1005"}\n'};
    };
    cp.execFile=mock;
    const fixture=Buffer.from('simulated Link1D');
    fs.readFile=async(name,...a)=>path.basename(name)==='Link1D.exe'?fixture:orig.read(name,...a);
    const link=require('../link');
    dist.sha=data=>data===fixture?link.expected:orig.sha(data);
    delete require.cache[require.resolve('../link')];
    delete require.cache[require.resolve('../stc-device')];
    ports.scan=async()=>({ports:['COM10'],hid:[{path:'usb1',name:'Writer'}]});
    const {hardware}=require('../stc-device');
    for(const part of ['STC32G12K128','STC32F12K54','STC32G144K246']){
      for(plugged of [false,true,false]){
        const r=await hardware({info:{part},opts:{cmd:'probe list'},ext:{}});
        assert.deepEqual(r.ports,['COM10']);
        if(part==='STC32G12K128'){
          assert.deepEqual(r.usb,[]);assert.equal(r.link,undefined);assert.equal(calls,0);
          continue;
        }
        assert.equal(r.usb[0].name,'Writer');
        if(part==='STC32G144K246'){
          assert.equal(r.usb[0].readOnly,true);assert.equal(r.usb[0].reason,flash.writeBlock(part,'usb'));
        }else assert.equal(r.usb[0].readOnly,undefined);
        assert.equal(r.link.available,plugged);
        if(!plugged)assert.equal(r.link.reason,'no-link1d');
      }
    }
    assert.equal(calls,6);
  }finally{fs.readFile=orig.read;cp.execFile=orig.exec;ports.scan=orig.scan;dist.sha=orig.sha;}
  console.log('PASS G12/G144 CLI probe list, USB guard, stdin excerpts, UTF-8/GBK MI paths');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
