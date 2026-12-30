'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const probes=require('./stm32-probes');
const {enumerate,choose,identity}=probes;
const {file}=require('./stm32-project');
const devices=require('./stm32-devices'),firmware=require('./stm32-firmware');
const defaults={serial:'',khz:1000,reset:'auto',erase:'pages',program:true,verify:true,run:true,cacheCode:true,cacheMemory:false,
  events:false,swo:false,traceMHz:8,swoKHz:1000,autoBackup:false};
const speeds=[100,250,500,1000,2000,4000,5000,8000,10000];
function settings(raw={}){
  const c={...defaults};
  for(const k of Object.keys(c))if(Object.hasOwn(raw,k))c[k]=raw[k];
  if(![8,16,24,32,36,48,56,64,72].includes(c.traceMHz)||![500,1000,2000].includes(c.swoKHz)||
     !speeds.includes(c.khz)||!['auto','sysresetreq','srst'].includes(c.reset)||!['pages','full','none'].includes(c.erase)||
     typeof c.serial!=='string'||!/^[\w.-]{0,120}$/.test(c.serial)||Object.keys(defaults).some(k=>typeof c[k]!==typeof defaults[k]))throw Error('无效的 SWD 参数。');
  return c;
}
async function executable(custom){
  const dirs=(process.env.PATH||'').split(path.delimiter).filter(d=>path.isAbsolute(d));
  for(const candidate of custom?[custom]:dirs.map(d=>path.join(d,'openocd.exe'))){
    if(path.isAbsolute(candidate)&&await file(candidate))return candidate;
  }
  throw Error('找不到 OpenOCD。请在开发环境管理中心安装 OpenOCD，或指定带 scripts 的本机发行版。');
}
function validate(data,part){
  const d=devices.get(part);
  if(!Buffer.isBuffer(data)||data.length<8||data.length>d.flashSize)throw Error('映像大小不符合 '+d.flashKiB+' KiB Flash。');
  const sp=data.readUInt32LE(),pc=data.readUInt32LE(4);
  if(sp<=d.ramBase||sp>d.ramEnd||sp%4||!(pc&1)||pc<0x08000001||pc>=0x08000000+data.length)
    throw Error('初始栈或复位向量异常。当前只支持从 0x08000000 启动的 '+d.part+' 固件。');
}
function script(c,probe,kind,size,port,fullConfirmed,entry,tracePort,job={}){
  const d=devices.get(job.part),fw=firmware.forPart(d.part);
  const attach=kind==='attach',debug=kind==='debug'||attach,write=kind==='flash'||debug;
  if(attach&&(c.program||!c.verify||!['halt','reset-halt'].includes(job.mode)))throw Error('附加调试必须只读校验。');
  const capture=kind==='capture',restore=kind==='restore';
  if(!['debug','attach','flash','reset','probe','capture','restore'].includes(kind)||!Number.isInteger(port)||port<0||port>65535)throw Error('无效的任务。');
  if(c.serial&&c.serial.toLowerCase()!==probe.serial.toLowerCase())throw Error('已选择的探针与实际探针不符。');
  if(write&&(!Number.isSafeInteger(size)||size<8||size>fw.SIZE))throw Error('无效的文件长度。');
  if(write&&!c.program&&!c.verify)throw Error('写入与校验至少选择一项。');
  if(write&&c.program&&c.erase==='full'&&(!fullConfirmed||!c.serial||c.serial.toLowerCase()!==probe.serial.toLowerCase()))throw Error('整片擦除必须绑定探针并单独确认。');
  const lines=['bindto 127.0.0.1','tcl port disabled','telnet port disabled','gdb port '+(debug?port:'disabled'),
    ...probes.adapter(probe),'set WORKAREASIZE 0x1000',
    'source [find target/stm32f1x.cfg]',
    ...(d.banks.length>1?['flash bank stm32f1x.flash1 stm32f1x 0x08080000 0 0 0 stm32f1x.cpu']:[]),
    'adapter speed '+c.khz,
    c.reset==='srst'?'reset_config srst_only srst_nogate':'reset_config none','cortex_m reset_config sysresetreq',
    ...(capture||attach?['stm32f1x.cpu configure -event examine-end {}']:[]),
    ...(attach?['stm32f1x.cpu configure -event gdb-detach {}']:[]),'init',
    'set dp [lindex [stm32f1x.dap dpreg 0] 0]',
    'set chip [lindex [read_memory 0xe0042000 32 1] 0]',
    'set kb [lindex [read_memory 0x1ffff7e0 16 1] 0]',
    'set cpu [lindex [read_memory 0xe000ed00 32 1] 0]',
    'echo [format "MCU_ID %08X %08X %u %08X" $dp $chip $kb $cpu]',
    'if {($chip & 0xfff) != 0x'+d.id.toString(16)+' || $kb != '+d.flashKiB+' || (($cpu >> 4) & 0xfff) != 0xc23 || $dp != 0x1ba01477} {error TARGET_MISMATCH}',
  ];
  if(capture||restore||write)lines.push(
    'if {[catch {set obr [lindex [read_memory 0x4002201c 32 1] 0]}]} {error RDP_UNKNOWN}',
    'if {$obr & 2} {error READ_PROTECTED}');
  if(!capture)d.banks.forEach((_,i)=>lines.push('flash probe '+i));
  const guarded=restore||(write&&c.program&&c.autoBackup);
  const boundReset=kind==='reset'&&job.uid!==undefined;
  if(capture||guarded||attach||boundReset){
    lines.push('set uid [read_memory 0x1ffff7e8 32 3]',
      'set key [format "%08X%08X%08X" [lindex $uid 0] [lindex $uid 1] [lindex $uid 2]]','echo "MCU_UID $key"');
    if(guarded||attach||boundReset){
      if(!fw.validUid(job.uid))throw Error('缺少经过校验的目标备份。');
      lines.push('if {$key ne "'+job.uid+'"} {error UID_CHANGED}');
    }
  }
  if(capture){
    const {address,length}=fw.range(job.address,job.length);
    lines.push('dump_image capture.bin '+fw.hex(address)+' '+length,'echo MCU_REREAD','dump_image second.bin '+fw.hex(address)+' '+length);
  }
  if(guarded)lines.push('reset halt','wait_halt 3000',
    'if {[catch {verify_image previous.bin 0x08000000 bin}]} {error FLASH_CHANGED}');
  if(restore){
    if(!Array.isArray(job.pages)||!job.pages.length||job.pages.length>fw.SIZE/fw.PAGE)throw Error('恢复页列表为空或越界。');
    for(const off of job.pages){
      if(!Number.isSafeInteger(off)||off<0||off>=fw.SIZE||off%fw.PAGE)throw Error('恢复页偏移无效。');
      lines.push('echo MCU_PAGE_'+off,'flash write_image erase page'+off+'.bin '+fw.hex(fw.BASE+off)+' bin');
    }
    lines.push('echo MCU_CHECK_FULL','verify_image expected.bin 0x08000000 bin','dump_image restored.bin 0x08000000 '+fw.SIZE,job.after==='halt'?'reset halt':'reset run');
  }
  if(debug&&(c.events||c.swo)){
    if(!Number.isInteger(tracePort)||tracePort<1024||tracePort>65535||tracePort===port)throw Error('无效的本机跟踪端口。');
    lines[1]='tcl port '+tracePort;
  }
  if(kind==='probe'||debug)lines.push('echo [format "MCU_TRACE %08X %08X" [lindex [read_memory 0xe0001000 32 1] 0] [lindex [read_memory 0xe0040fc8 32 1] 0]]');
  if(kind==='reset'){
    if(boundReset&&job.mode==='halt')lines.push('reset halt','wait_halt 3000');
    else lines.push('reset run');
  }
  if(write){
    if(!guarded)lines.push(attach&&job.mode==='halt'?'halt':'reset halt','wait_halt 3000');
    if(c.program){
      if(c.erase==='full')d.banks.forEach((_,i)=>lines.push('stm32f1x mass_erase '+i));
      if(c.erase==='none')lines.push('dump_image blank.bin 0x08000000 '+size,
        'set fd [open blank.bin rb]','set buf [read $fd]','close $fd',
        'if {$buf ne [string repeat "\\xff" '+size+']} {error NOT_BLANK}');
      lines.push('echo MCU_PROGRAM','flash write_image '+(c.erase==='pages'?'erase ':'')+'firmware.bin 0x08000000 bin');
    }
    if(!attach&&(c.verify||debug))lines.push('verify_image firmware.bin 0x08000000 bin');
    if(c.verify||debug)lines.push('dump_image readback.bin 0x08000000 '+size,'echo MCU_VERIFIED');
    if(!attach)lines.push(!debug&&c.run?'reset run':'reset halt');
  }
  if(debug&&!attach){
    if(!Number.isInteger(entry)||entry%2||entry<0x08000000||entry>=0x08000000+size)throw Error('main 不在固件代码区内。');
    const address='0x'+entry.toString(16);
    lines.push('bp '+address+' 2 hw','resume','wait_halt 6000','rbp '+address,
      'if {[dict get [get_reg pc] pc] != '+address+'} {error NO_MAIN_STOP}');
  }
  lines.push('echo MCU_READY');
  if(!debug)lines.push('shutdown');
  return lines.join('\n')+'\n';
}
const {freePort,start:launch}=require('./stm-openocd');
function info(text){
  const match=text.match(/MCU_ID ([A-F0-9]+) ([A-F0-9]+) (\d+) ([A-F0-9]+)/i);
  if(!match)return;
  const [,dp,id,kb,cpu]=match;
  const trace=text.match(/MCU_TRACE (\w+) (\w+)/);
  const st=text.match(/STLINK\s+(V2J(\d+)(?:S\d+|M\d+)?)/i);
  // Native ST-Link SWD needs J24+. Check the connected probe and target,
  // never infer wiring or receipt of SWO bytes from a USB device name.
  const stTrace=Number(st?.[2])>=24&&/VID:PID\s+0483:374[8B]/i.test(text);
  const dwt=parseInt(trace?.[1],16),tpiu=parseInt(trace?.[2],16);
  return {dp:'0x'+dp,id:'0x'+id,kb:Number(kb),cpu:'0x'+cpu,uid:text.match(/MCU_UID ([A-F0-9]{24})/)?.[1],fw:text.match(/FW Version = ([^\r\n]+)/)?.[1]||st?.[1],
    comparators:dwt>>>28,cycles:!!dwt&&!(dwt&0x2000000),swo:!!(tpiu&2048)&&(stTrace||/SWO-UART supported/i.test(text)),
    resources:text.match(/target has ([^\r\n]+)/)?.[1],clock:text.match(/clock speed (\d+ kHz)/)?.[1]};
}
const start=(...args)=>launch(...args,info,output=>/NATIVE_STLINK_REQUIRED|can't find interface\/stlink\.cfg/i.test(output)?'请在开发环境管理中心安装含原生 st-link 驱动的 OpenOCD。':
        /ST-?LINK.*(?:firmware.*(?:old|upgrade)|does not support.*DAP|API v1)/i.test(output)?'请检查 ST-LINK/V2 固件是否支持原生 SWD（V2J24 或更新）。':
        /TARGET_MISMATCH/.test(output)?'芯片型号或容量不匹配，已在擦除前停止。':
        /READ_PROTECTED/.test(output)?'芯片已开启读保护，无法备份或写入。未解除保护。':
        /RDP_UNKNOWN/.test(output)?'无法核实读保护状态，操作已停止。':
        /UID_CHANGED/.test(output)?'目标芯片已更换，未执行擦写。':
        /FLASH_CHANGED/.test(output)?'芯片内容已变化或复核失败，未执行擦写。':
        /NOT_BLANK/.test(output)?'目标区域非空，已停止免擦写入。':output.slice(-1300)||'OpenOCD 未正常完成。');
async function operate(kind,raw,options={}){
  const probe=choose(await enumerate(),settings(raw).serial);
  const server=require('node:net').createServer(socket=>socket.destroy());
  const pipe='\\\\.\\pipe\\mcu-swd-'+probe.serial.toLowerCase();
  await new Promise((resolve,reject)=>server.once('error',reject).listen(pipe,resolve))
    .catch(()=>{throw Object.assign(Error('探针已被其他调试或下载会话占用。'),{exit:6,code:'BUSY'});});
  try{
    const result=await operateLocked(kind,raw,options,probe);
    if(kind==='debug'||kind==='attach')result.closed.finally(()=>server.close());
    else server.close();
    return result;
  }catch(e){server.close();throw e;}
}
async function operateLocked(kind,raw,options,probe){
  const d=devices.get(options.part),fw=firmware.forPart(d.part);
  const c=settings(raw),{log=()=>{},step,bin,fullConfirmed=false}=options;
  const debug=kind==='debug'||kind==='attach',write=kind==='flash'||debug;
  const capture=kind==='capture',restore=kind==='restore';
  const exe=await executable(options.openocd);

  const data=write?(options.image||await fs.readFile(bin)):null;
  if(write){
    validate(data,d.part);
    if(options.flashLimit!==undefined&&(!options.flashLimit||data.length>options.flashLimit||
        c.program&&c.erase==='full'&&options.flashLimit!==fw.SIZE))
      throw Error('无法确认链接脚本的完整写入范围，或擦写会超出工程 Flash 区域。');
  }
  const job={part:d.part,mode:options.mode,uid:options.expectedUid};
  let snapshot;
  if(capture)Object.assign(job,fw.range(options.address,options.length));
  if(restore||write&&c.program&&c.autoBackup){
    if(!options.archive||options.archive.part!==d.part)throw Error('没有可用的备份位置，已取消写入。');
    if(restore){
      job.after=options.after??'run';
      if(!['run','halt'].includes(job.after))throw Error('未知恢复后状态。');
      snapshot=options.snapshot;
      if(!snapshot||snapshot.part!==d.part||snapshot.serial!==probe.serial||snapshot.address!==fw.BASE||snapshot.data.length!==fw.SIZE)
        throw Error('恢复前必须在同一探针上读取整片 Flash。');
      const change=fw.diff(snapshot.data,options.spans);
      job.pages=change.pages;job.next=change.next;
    }else{
      step?.('下载前 · 整片读取并复核',94);
      snapshot=(await operateLocked('capture',{...c,serial:probe.serial},{step,log,openocd:exe,automatic:true,part:d.part},probe)).snapshot;
    }
    step?.check();
    if(options.expectedUid&&snapshot.uid!==options.expectedUid)throw Error('目标 UID 已变化，未执行擦写。');
    const meta=await options.archive.save(kind,snapshot);
    job.backup=meta;
    if(meta.sha256!==fw.sha(snapshot.data)||snapshot.uid!==meta.uid)throw Error('备份校验失败，未执行擦写。');
    log('整片备份已保存并复核 · '+meta.id+' · SHA-256 '+meta.sha256);
    job.uid=snapshot.uid;
  }
  const cwd=await fs.mkdtemp(path.join(os.tmpdir(),'stm32-swd-'));
  const port=debug?await freePort():0;
  const tracePort=debug&&(c.events||c.swo)?await freePort():0;
  if(data)await fs.writeFile(path.join(cwd,'firmware.bin'),data,{flag:'wx'});
  const scratch=[];
  const temp=filename=>{const name=path.join(cwd,filename);scratch.push(name);return name;};
  try{
  if(capture){temp('capture.bin');temp('second.bin');}
  if(snapshot)await fs.writeFile(temp('previous.bin'),snapshot.data,{flag:'wx'});
  if(restore){
    temp('restored.bin');
    await fs.writeFile(temp('expected.bin'),job.next,{flag:'wx'});
    for(const off of job.pages)await fs.writeFile(temp('page'+off+'.bin'),job.next.subarray(off,off+fw.PAGE),{flag:'wx'});
  }
  let task;
  const st=probe.type?.startsWith('ST-LINK/V2');
  log('SWD · '+probe.type+' · '+probe.usbSerial);
  for(const serial of st?[probe.serial]:new Set([probe.serial.toLowerCase(),probe.serial])){
    step?.check();
    const cfg=script(c,{...probe,serial},kind,data?.length,port,fullConfirmed,options.entry,tracePort,job);
    await fs.writeFile(path.join(cwd,'session.cfg'),cfg);
    step?.check();
    if(write&&c.program||restore)step?.protect();
    // Cover both full reads and slow 100 kHz SWD. Do not time out a long
    // multi-page restore merely because the default connection timeout elapsed.
    const timeoutMs=90000+(capture||snapshot?Math.ceil(30000000/c.khz*Math.max(1,d.flashKiB/256)):0)+(restore?job.pages.length*3000:0);
    task=start(exe,cwd,debug,line=>{
      log(line);
      if(capture&&line==='MCU_REREAD'&&!step?.signal?.aborted)step?.('第二次读取 · 逐字节复核',options.automatic?95:35);
      if(restore&&line.startsWith('MCU_PAGE_')){
        const n=job.pages.indexOf(Number(line.slice(9)))+1;
        step?.('恢复差异页 '+n+' / '+job.pages.length,55+Math.floor(n*34/job.pages.length));
      }
      if(restore&&line==='MCU_CHECK_FULL')step?.('整片校验并读回',92);
    },timeoutMs);
    const cancel=()=>void task.stop();
    if(capture)step?.signal?.addEventListener('abort',cancel,{once:true});
    try{
      const hardware=await task.started;
      if(capture){
        const first=await fs.readFile(path.join(cwd,'capture.bin')),second=await fs.readFile(path.join(cwd,'second.bin'));
        if(!fw.validUid(hardware.uid)||first.length!==job.length||!first.equals(second))throw Error('设备标识异常或两次 Flash 读取不一致，未保存。');
        return {hardware,probe,snapshot:{part:d.part,uid:hardware.uid,serial:probe.serial,address:job.address,data:first}};
      }
      if(restore){
        if(!job.next.equals(await fs.readFile(path.join(cwd,'restored.bin'))))throw Error('恢复后整片 Flash 读回不一致，请保留恢复前备份。');
        step?.written();
        return {hardware,probe,backup:job.backup,summary:'已恢复 '+job.pages.length+' 页 · '+d.flashKiB+' KiB 逐字节校验一致 · 已复位'+(job.after==='halt'?'暂停':'运行')};
      }
      if(write&&(c.verify||debug)){
        const back=await fs.readFile(path.join(cwd,'readback.bin'));
        if(!data.equals(back))throw Error('读回与固件逐字节比较失败。');
        log('读回一致 · '+back.length+' B');
      }
      if(write&&c.program)step?.written();
      return {hardware,probe,port,tracePort,cwd,backup:job.backup,samples:task.samples,stop:task.stop,closed:task.closed};
    }catch(e){
      await task.stop();
      step?.check();
      if(st&&/libusb|unable to open|open failed|no device found|ST-Link USB open|init mode failed/i.test(e.message))
        throw Error('ST-LINK/V2 连接失败，请核对序列号、USB 驱动、探针占用与目标供电。\n'+e.message);
      if(!e.message.includes('unable to find a matching CMSIS-DAP device')||serial===probe.serial)throw e;
    }finally{if(capture)step?.signal?.removeEventListener('abort',cancel);}
  }
  }finally{
    for(const name of scratch)await fs.unlink(name).catch(e=>{if(e.code!=='ENOENT')log('临时映像未能清除 · '+name);});
  }
}
module.exports={defaults,speeds,settings,enumerate,choose,identity,validate,script,operate,info,freePort};
