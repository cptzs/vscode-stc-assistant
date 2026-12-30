'use strict';
const v=require('vscode'),path=require('node:path'),swd=require('./stm32-swd');
const p=require('./stm32-project'),builder=require('./stm32-build');
const key=dir=>'stm32.swd.'+path.resolve(dir).toLowerCase();
const get=(ctx,dir)=>swd.settings(ctx.workspaceState.get(key(dir)));
function debugConfig(dir,gdb,program,port,c,part){
  const d=p.devices.get(part),hex=require('./stm32-firmware').hex;
  const cmds=['set code-cache '+(c.cacheCode?'on':'off'),'set stack-cache '+(c.cacheMemory?'on':'off'),
    'set breakpoint auto-hw on','set remotetimeout 10'];
  if(c.cacheMemory)cmds.push('set mem inaccessible-by-default off','mem '+hex(d.flashBase)+' '+hex(d.flashEnd)+' ro nocache','mem '+hex(d.ramBase)+' '+hex(d.ramEnd)+' rw cache');
  return {name:d.part+' · SWD',request:'launch',type:'cppdbg',cwd:dir,program,
    MIMode:'gdb',miDebuggerPath:gdb,miDebuggerArgs:'-nx -q',miDebuggerServerAddress:'127.0.0.1:'+port,
    useExtendedRemote:true,targetArchitecture:'arm',stopAtEntry:true,externalConsole:false,avoidWindowsConsoleRedirection:true,
    launchCompleteCommand:'exec-continue',hardwareBreakpoints:{require:true,limit:6},
    postRemoteConnectCommands:cmds.map(text=>({text,ignoreFailures:false}))};
}
const {attachGdb}=require('./stm-gdb');
function controller(ctx,out,build,options,traces){
  const archive=part=>require('./stm32-firmware').forPart(part).store(path.join(ctx.globalStorageUri.fsPath,'firmware',part));
  const log=s=>out.appendLine(s);
  const openocd=()=>require('./stm-config').current().get('openocd');
  async function run(dir,step,kind){
    const m=await p.read(dir),d=p.devices.get(m.part);
    const c=get(ctx,dir),debug=kind==='debug',write=debug||kind==='flash';
    let fullConfirmed=false,gdb,result,entry,desc,artifact;
    if(debug){
      if(m.build.profile!=='Debug')throw Error('请在 mcu.json 中选择 Debug 后再启动源码调试。');
      const cpp=v.extensions.getExtension('ms-vscode.cpptools');
      if(!step.share&&!cpp)throw Error('需要安装 Microsoft C/C++ 扩展以使用 GDB 调试。');
      if(!step.share)await cpp.activate();
      gdb=path.join(path.dirname((await builder.tools(options())).gcc),'arm-none-eabi-gdb.exe');
      if(!await p.file(gdb))throw Error('Arm 工具链缺少 arm-none-eabi-gdb.exe。');
    }
    if(write&&c.program&&c.erase==='full'){
      if(!c.serial)throw Error('整片擦除需要先在下载设置中绑定探针序列号。');
      fullConfirmed=(await v.window.showWarningMessage('清除 '+c.serial+' 连接的 '+d.part+' 整片 '+d.flashKiB+' KiB 主 Flash？',
        {modal:true,detail:'会删除程序以外的页，包括引导程序和用户数据。不会改写选项字节。'},'确认整片擦除'))==='确认整片擦除';
      if(!fullConfirmed)return;
    }
    if(debug&&!c.program)c.verify=true;
    if(write){
      result=await build(dir,step,false);
      if(result.target!==d.part||(await p.read(dir)).part!==d.part)throw Error('编译期间目标器件已改变，请重新构建。');
      step.check();
    }
    if(debug){
      if(step.share)artifact=await require('./arm-inputs').snapshot(dir,result);
      const nm=path.join(path.dirname(gdb),'arm-none-eabi-nm.exe');
      const exec=require('node:util').promisify(require('node:child_process').execFile);
      const symbols=await exec(nm,['--defined-only','--format=posix',path.basename(result.elf)],{cwd:path.dirname(result.elf),windowsHide:true,timeout:15000,maxBuffer:8388608});
      if(c.events){
        const addr=parseInt(symbols.stdout.match(/^EventRecorderInfo \w ([a-fA-F\d]+)\b/m)?.[1],16);
        desc=require('./stm32-trace').descriptor(await require('node:fs/promises').readFile(result.bin),addr,d.part);
      }
      entry=parseInt(symbols.stdout.match(/^main [TW] ([a-fA-F\d]+)\b/m)?.[1],16);
      if(!Number.isInteger(entry))throw Error('在本次 ELF 中找不到 main 函数。');
    }
    step(swd.identity(c.serial).type+' · 核对目标',write?95:10);
    if(debug&&step.share){
      const summary=await step.share(operations=>require('./debug-launch').launch(path.join(__dirname,'stm-debug-worker.js'),{
        dir,part:d.part,platform:'stm32',operations,settings:c,openocd:openocd(),entry,gdb,fullConfirmed,
        archiveDir:path.join(ctx.globalStorageUri.fsPath,'firmware',d.part),
        artifact,elf:result.elf,bin:result.bin,flashLimit:result.flashLimit
      },{step,log}));
      return {...result,...summary};
    }
    const r=await swd.operate(kind,c,{bin:result?.bin,openocd:openocd(),step,fullConfirmed,entry,part:d.part,flashLimit:result?.flashLimit,archive:archive(d.part),log:line=>{
      log(line);
      if(line==='MCU_PROGRAM')step('写入片内 Flash',97);
      if(line==='MCU_VERIFIED')step('读回校验',99);
    }});
    try{
      step.check();
      const detail=r.probe.type+' · '+r.probe.usbSerial+' · '+r.hardware.clock+' · '+r.hardware.dp;
      log(detail);
      if(debug){
        step('连接 Arm GDB',100);
        let program=result.elf,work=dir;
        // Windows Arm GDB can reject non-ASCII -environment-cd and -file-exec-and-symbols.
        if(/[^\x00-\x7f]/.test(program)){
          work=r.cwd;program=path.join(work,'firmware.elf');
          await require('node:fs/promises').copyFile(result.elf,program);
        }
        await attachGdb(ctx,dir,debugConfig(work,gdb,program,r.port,c,d.part),r,step,traces,c,desc);
      }
      return {...result,probe:r.probe,hardware:r.hardware,summary:kind==='flash'?
        (c.program?'写入完成':'仅校验')+(c.verify?' · 读回一致':' · 未校验')+(c.run?' · 已复位运行':' · 已暂停'):detail};
    }catch(e){await r.stop();throw e;}
  }
  const firmware=(part,m,c,step)=>require('./stm32-firmware-panel').execute(archive(part),m,c,step,{part,openocd:openocd(),log});
  return {run,firmware,history:part=>archive(part).list(),get:dir=>get(ctx,dir),save:(dir,value)=>ctx.workspaceState.update(key(dir),swd.settings(value))};
}
module.exports={controller,get,debugConfig};
