'use strict';
const path=require('node:path'),fs=require('node:fs/promises');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const downloads=require('./stm-downloads.json'),{file}=require('./stm32-project');
const {join,dirname}=path;
const specs=[
  ['gcc','Arm GNU 14.2.Rel1','编译器、链接器与 GDB','stm32','bin/arm-none-eabi-gcc.exe'],
  ['cmake','CMake 3.31.8','工程配置','stm32','bin/cmake.exe'],
  ['ninja','Ninja 1.12.1','增量构建','stm32','ninja.exe'],
  ['firmware','STM32CubeF1 1.8.6','新建 CMSIS / HAL 工程','stm32','',['core','device','hal']],
  ['openocd','OpenOCD 0.12.0-7','CMSIS-DAP、ST-LINK/V2 · SWD','stm32','bin/openocd.exe']
];
async function scripts(exe,arch){
  if(!['stm32','stlink-v2',undefined].includes(arch)||!exe||!await file(exe))return false;
  const root=dirname(dirname(exe));
  const names=[arch==='stlink-v2'?'interface/stlink.cfg':'interface/cmsis-dap.cfg','target/stm32f1x.cfg'];
  for(const base of ['openocd/scripts','share/openocd/scripts','scripts','bin/scripts']){
    if((await Promise.all(names.map(n=>file(join(root,base,n))))).every(Boolean))return true;
  }
  return false;
}
async function check(id,f,arch){
  if(!specs.some(([key])=>key===id)||!f||!path.isAbsolute(f))return false;
  if(id==='openocd')return scripts(f,arch);
  const files=id==='firmware'?['Drivers/CMSIS/Include/core_cm3.h','Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f1xx.h',
    'Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c'].map(n=>join(f,n)):[f];
  if(id==='gcc')for(const k of ['gdb','objcopy','nm'])files.push(join(dirname(f),'arm-none-eabi-'+k+'.exe'));
  return (await Promise.all(files.map(file))).every(Boolean);
}
async function verify(id,exe,step){
  if(!await check(id,exe,'stm32')||id==='openocd'&&!await scripts(exe,'stlink-v2'))throw Error(id+' 工具或支持文件不完整。');
  if(id==='firmware')return;
  if(id==='gcc'){
    const cwd=dirname(dirname(exe));
    const src=await fs.mkdtemp(join(cwd,'probe-'));
    const input=join(src,'main.c'),out=join(src,'probe.elf');
    try{
      await fs.writeFile(input,'#include <stdint.h>\nvolatile uint32_t n; void _start(void){n=1;}\n');
      await exec(exe,['-mcpu=cortex-m3','-mthumb','-nostartfiles','--specs=nano.specs','--specs=nosys.specs',input,'-o',out],
        {cwd,windowsHide:true,timeout:30000,signal:step.signal});
      await exec(join(dirname(exe),'arm-none-eabi-gdb.exe'),['-nx','--version'],{cwd,windowsHide:true,timeout:15000,signal:step.signal});
    }finally{
      for(const f of [input,out])await fs.unlink(f).catch(()=>{});
      await fs.rmdir(src).catch(()=>{});
    }
  }
  if(id==='openocd'){
    // Parse both configurations and exit before init. No probe interaction.
    const {adapter}=require('./stm32-probes');
    for(const probe of [{serial:'TEST',vid:'0D28',pid:'0204'},
        {serial:'STLINK-374B-0123456789ABCDEF01234567',usbSerial:'0123456789ABCDEF01234567',vid:'0483',pid:'374B'},
        {serial:'STLINK-3748-0123456789ABCDEF01234567',usbSerial:'0123456789ABCDEF01234567',vid:'0483',pid:'3748'}]){
      const cmds=[...adapter(probe),'source [find target/stm32f1x.cfg]','echo [target names]; shutdown'];
      const r=await exec(exe,cmds.flatMap(c=>['-c',c]),{cwd:dirname(exe),windowsHide:true,timeout:15000,signal:step.signal});
      if(!/stm32f1x\.cpu/.test(r.stdout+r.stderr))throw Error('OpenOCD 无法加载 STM32F1 脚本。');
    }
    return;
  }
  const r=await exec(exe,['--version'],{cwd:dirname(exe),windowsHide:true,timeout:15000,signal:step.signal});
}
async function unpack(id,archives,dir,step){
  const run=(cmd,args)=>exec(cmd,args,{cwd:dir,windowsHide:true,timeout:300000,signal:step.signal,maxBuffer:2**22});
  async function zip(src,folder='',strip=1,items=[]){
    const dest=join(dir,folder);await fs.mkdir(dest,{recursive:true});
    const tar=join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');
    if(!await file(tar))throw Error('需要 Windows 自带的 tar.exe。');
    await run(tar,['-xf',src,'-C',dest,'--strip-components',String(strip),...items]);
  }
  if(id==='firmware'){
    const root='STM32CubeF1-1.8.6/';
    await zip(archives[0],'',1,['Drivers/CMSIS/Include','Drivers/CMSIS/LICENSE.txt','LICENSE.md'].map(x=>root+x));
    await zip(archives[1],'Drivers/CMSIS/Device/ST/STM32F1xx');
    await zip(archives[2],'Drivers/STM32F1xx_HAL_Driver');
  }else await zip(archives[0],'',['gcc','ninja'].includes(id)?0:1);
}
function entries(home,apply){
  return specs.map(([id,title,detail,group,relative,keys=[id]])=>{
    const files=keys.map(k=>downloads[k]);
    return {id,title,detail,group,files,relative,version:title.split(' ').at(-1),async install(archives,step){
      const root=join(typeof home==='function'?await home(id):home,'tools');await fs.mkdir(root,{recursive:true});
      const prefix=id+'-'+files[0].sha.slice(0,8)+'-';
      for(const sub of await fs.readdir(root)){
        if(!sub.startsWith(prefix))continue;
        const dir=join(root,sub);
        if(!(await fs.lstat(dir)).isDirectory()||!await file(join(dir,'.ready')))continue;
        const exe=join(dir,relative);
        try{await verify(id,exe,step);}catch{step.check();continue;}
        step.check();return apply(id,exe);
      }
      const dir=await fs.mkdtemp(join(root,prefix));
      step('解包并验证 '+title);
      await unpack(id,archives,dir,step);
      const exe=join(dir,relative);
      await verify(id,exe,step);step.check();
      await fs.writeFile(join(dir,'.ready'),files.map(x=>x.sha).join('\n'),{flag:'wx'});
      await apply(id,exe);
    }};
  });
}
async function inspect(options,arch){
  const rows=await require('./stm-tool-inspect').inspect(options);
  return Promise.all(specs.map(async([id])=>{
    const file=rows.find(x=>x.key===id)?.path;
    const ok=await check(id,file,arch);
    return {id,path:ok?file:'',detected:file||options[id]||'',problem:ok?'':file?'支持文件不完整':options[id]?'指定路径无效':'未找到'};
  }));
}
module.exports={entries,check,scripts,verify,inspect};
