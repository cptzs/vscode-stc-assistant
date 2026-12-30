'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {join,dirname}=path;
const devices=require('./stm32-devices');
const device='Drivers/CMSIS/Device/ST/STM32F1xx';
const text=async file=>(await fs.readFile(file,'utf8')).replace(/^\uFEFF/,'');
const file=async f=>!!(await fs.lstat(f).catch(()=>null))?.isFile();
const json=x=>JSON.stringify(x,null,2)+'\n';
const inside=(base,f)=>{const rel=path.relative(base,f);return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);};
const write=async (f,data)=>{await fs.mkdir(dirname(f),{recursive:true});await fs.writeFile(f,data,{flag:'wx'});};
async function empty(dir){
  if(!(await fs.lstat(dir)).isDirectory()||(await fs.readdir(dir)).length)throw Error('请选择一个空的本地文件夹，已有文件不会被覆盖。');
}
async function walk(dir,accept,sub='',list=[]){
  for(const entry of await fs.readdir(join(dir,sub),{withFileTypes:true})){
    const rel=path.join(sub,entry.name);
    if(!accept(entry.name,entry.isDirectory(),rel))continue;
    if(entry.isDirectory())await walk(dir,accept,rel,list);
    else if(entry.isFile())list.push(rel);
    else throw Error('无法复制符号链接或特殊文件 '+rel);
  }
  return list;
}
async function collect(src,items){
  const files=Object.create(null);let size=0;
  for(const [rel,out] of items){
    const input=join(src,rel),name=out.split(path.sep).join('/');
    if(!await file(input)||!inside(src,await fs.realpath(input)))throw Error('缺少或无法使用文件 '+rel);
    if((size+=(await fs.stat(input)).size)>128*1024*1024)throw Error('工程复制超过 128 MiB。');
    files[name]=await fs.readFile(input);
  }
  return files;
}
async function materialize(dir,plan){
  await empty(dir);
  for(const [name,data] of Object.entries(plan.files))await write(join(dir,name),data);
  return plan.m;
}
async function firmware(custom,target){
  if(custom)return fs.realpath(custom);
  const folder=join(os.homedir(),'STM32Cube','Repository');
  const choices=(await fs.readdir(folder).catch(()=>[])).filter(x=>/^STM32Cube_FW_F1_V\d+\.\d+\.\d+$/.test(x)).sort((a,b)=>b.localeCompare(a,'en',{numeric:true}));
  for(const name of choices)if(await file(join(folder,name,device,'Include',devices.get(target).header)))return fs.realpath(join(folder,name));
  throw Error('未找到 STM32Cube F1 固件包，请选择 STM32Cube_FW_F1_V… 目录。');
}
function manifest(dir,framework,main,ioc,part){
  const m={schemaVersion:1,platform:'stm32',part,name:path.basename(dir),framework,main,ioc,
    build:{owner:ioc?'cubemx':'assistant',profile:'Debug'}};
  return m;
}
async function create(dir,framework='cmsis',pack,target){
  await empty(dir);
  return materialize(dir,await prepare(await fs.realpath(dir),framework,pack,target));
}
async function prepare(dir,framework='cmsis',pack,target){
  const d=devices.get(target);
  if(!['cmsis','hal'].includes(framework))throw Error('请选择 CMSIS 或 HAL。');
  const src=await firmware(pack,target),hal=framework==='hal';
  if(inside(src,dir))throw Error('新工程不能放在固件包内部。');
  const {result,sources}=require('./stm32-template').files(hal,d);
  const lib='Drivers/STM32F1xx_HAL_Driver',templates=device+'/Source/Templates/';
  const items=[[templates+'gcc/'+d.startup,d.startup],
    [templates+'system_stm32f1xx.c','Core/Src/system_stm32f1xx.c']];
  for(const name of ['stm32f1xx.h',d.header,'system_stm32f1xx.h']){
    const rel=device+'/Include/'+name;items.push([rel,rel]);
  }
  for(const root of ['Drivers/CMSIS/Include',...(hal?[lib+'/Inc']:[])]){
    for(const name of await walk(join(src,root),(n,d)=>d||n.endsWith('.h'))){
      const rel=join(root,name);items.push([rel,rel]);
    }
  }
  if(hal){
    items.push([lib+'/Inc/stm32f1xx_hal_conf_template.h','Core/Inc/stm32f1xx_hal_conf.h']);
    for(const rel of sources)items.push([rel,rel]);
  }
  for(const root of ['Drivers/CMSIS',device,...(hal?[lib]:[])]){
    for(const name of await fs.readdir(join(src,root)))if(/^licen[cs]e(\..*)?$/i.test(name))items.push([join(root,name),join(root,name)]);
  }
  for(const [rel] of items)if(!await file(join(src,rel)))throw Error('固件包缺少 '+rel);
  const m=manifest(dir,framework,'Core/Src/main.c',undefined,d.part);
  return {m,files:{...await collect(src,items),...result,'mcu.json':json(m)}};
}
async function inspect(ioc,selected){
  const root=dirname(ioc);
  if(!/\.ioc$/i.test(ioc)||!await file(ioc))throw Error('请选择 CubeMX 保存的 .ioc。');
  const fields=new Map((await text(ioc)).split(/\r?\n/).map(line=>line.trim().split('=')));
  const {device:d,choices,confirm}=devices.resolveIoc(fields,selected);
  if(choices)return {choices};
  if(fields.get('ProjectManager.TargetToolchain')!=='CMake'||(fields.get('ProjectManager.CompilerLinker')||'GCC')!=='GCC')
    throw Error('请在 CubeMX 中选择 Toolchain / IDE → CMake，Compiler/Linker → GCC，并重新生成。');
  for(const rel of ['CMakeLists.txt','cmake/gcc-arm-none-eabi.cmake','cmake/stm32cubemx/CMakeLists.txt']){
    if(!await file(join(root,rel)))throw Error('缺少 '+rel+'。请先在 CubeMX 中生成完整的 CMake 工程。');
  }
  const generated=await text(join(root,'cmake/stm32cubemx/CMakeLists.txt'));
  const clean=generated.replace(/#.*/g,'');
  const macros=clean.match(/\bSTM32F1\d{2}x\w\b/g)||[];
  if(!macros.includes(d.macro)||macros.some(x=>x!==d.macro))throw Error('CubeMX 生成结果与 '+d.part+' 不匹配，需要 '+d.macro+'，请重新生成。');
  checkStartup(clean,d);
  const mains=[];
  for(const f of ['Core/Src/main.c','Src/main.c'])if(await file(join(root,f)))mains.push(f);
  if(mains.length!==1)throw Error('未能唯一定位 Core/Src/main.c 或 Src/main.c。');
  return {part:d.part,confirm:!!confirm,main:mains[0],framework:/\bUSE_HAL_DRIVER\b/.test(generated)?'hal':'cmsis'};
}
function checkStartup(source,d){
  for(const name of source.match(/\bstartup_stm32\w+\.s\b/gi)||[]){
    if(name.toLowerCase()!==d.startup)throw Error('启动文件不匹配，需要 '+d.startup+'，实际为 '+name);
  }
}
const omit=/^(?:build|out|Debug|Release|CMakeFiles|cmake-build-.+|node_modules|MDK-ARM|EWARM|STM32CubeIDE)$/i;
const source=(name,dir)=>!name.startsWith('.')&&(dir?!omit.test(name):/^(?:CMakeLists\.txt|CMakePresets\.json|.+\.(?:c|cc|cpp|h|hpp|inc|s|asm|ld|cmake|a|in|txt|md)|licen[cs]e.*)$/i.test(name));
async function importCube(ioc,dir,confirmed=false,selected){
  await empty(dir);
  return materialize(dir,await prepareCube(ioc,await fs.realpath(dir),confirmed,selected));
}
async function prepareCube(ioc,dir,confirmed,selected){
  const desc=await inspect(ioc,selected),root=await fs.realpath(dirname(ioc));
  if(desc.choices)throw Error('CubeMX 仅提供分组，请选择具体器件。');
  if(desc.confirm&&!confirmed)throw Error('请确认目标器件 '+desc.part+'。');
  if(inside(root,dir))throw Error('请将工作副本放到生成目录之外。');
  const files=await walk(root,source);
  files.push(path.basename(ioc));
  const m=manifest(dir,desc.framework,desc.main,path.basename(ioc),desc.part);
  return {m,files:{...await collect(root,files.map(f=>[f,f])),'mcu.json':json(m)}};
}
async function metadata(dir){
  const m=JSON.parse(await text(join(dir,'mcu.json')));
  m.part=devices.get(m.part).part;
  if(m.schemaVersion!==1||m.platform!=='stm32'||!['cubemx','assistant'].includes(m.build?.owner)||
     !['Debug','Release'].includes(m.build.profile)||!['Core/Src/main.c','Src/main.c'].includes(m.main))throw Error('不支持的 mcu.json 配置。');
  if(m.build.owner==='cubemx'){
    if(typeof m.ioc!=='string'||path.basename(m.ioc)!==m.ioc||!/\.ioc$/i.test(m.ioc))throw Error('无效的 CubeMX 配置路径。');
  }
  return m;
}
async function read(dir){
  const m=await metadata(dir);
  if(m.build.owner==='cubemx'){
    const current=await inspect(join(dir,m.ioc),m.part);
    if(current.main!==m.main)throw Error('生成目录结构已经改变，请重新导入。');
  }
  return m;
}
// Switch only managed target references. Preserve old scripts and startup files
// so a round trip never discards a user's source or board-specific edits.
async function retarget(dir,expected,target,pack,configure){
  const m=await metadata(dir),from=devices.get(m.part),to=devices.get(target);
  if(from.part!==expected)throw Error('工程目标已改变，请重新打开工程管理。');
  const root=await fs.realpath(dir),changes=[];
  async function stage(rel,content,previous){
    const f=join(dir,rel),stat=await fs.lstat(f);
    if(!stat.isFile()||stat.nlink!==1||!inside(root,await fs.realpath(f)))throw Error('无法安全更新 '+rel);
    const before=await fs.readFile(f);
    if(before.toString('utf8').replace(/^\uFEFF/,'')!==previous)throw Error('文件已被修改 '+rel);
    changes.push({f,before,after:Buffer.from(content)});
  }
  const original=await text(join(dir,'mcu.json'));
  if(JSON.stringify(await metadata(dir))!==JSON.stringify(m))throw Error('工程配置已改变，请重试。');
  if(m.build.owner==='cubemx'){
    const desc=await inspect(join(dir,m.ioc),to.part);
    m.main=desc.main;m.framework=desc.framework;
  }else if(from.ref!==to.ref){
    const cmake=join(dir,'CMakeLists.txt'),raw=await text(cmake);
    const templates=require('./stm32-template');
    const old=templates.files(m.framework==='hal',from).result;
    const next=templates.files(m.framework==='hal',to).result;
    const stack=require('./stm32-stack');
    const bytes=stack.templateValue(await text(join(dir,from.linker)),old[from.linker]);
    if(bytes===undefined)
      throw Error('链接脚本已自定义，已停止自动切换。请手动迁移内存布局。');
    let updated=raw;
    for(const key of ['macro','startup','linker']){
      if(updated.split(from[key]).length!==2)throw Error('CMake 目标已自定义，请手动核对 '+from[key]);
      updated=updated.replace(from[key],to[key]);
    }
    stack.valid(bytes,to.ramSize);
    const additions=[[to.linker,Buffer.from(stack.parse(next[to.linker]).replace(bytes))]];
    if(from.macro!==to.macro){
      const src=await firmware(pack,to.part);
      for(const [srcRel,rel] of [[device+'/Include/'+to.header,device+'/Include/'+to.header],
        [device+'/Source/Templates/gcc/'+to.startup,to.startup]]){
        const input=join(src,srcRel);
        if(!await file(input)||!inside(src,await fs.realpath(input)))throw Error('缺少 '+srcRel);
        additions.push([rel,await fs.readFile(input)]);
      }
    }
    for(const [rel,data] of additions){
      const f=join(dir,rel);
      if(!inside(root,await fs.realpath(dirname(f))))throw Error('目标目录超出工程。');
      if(await file(f)){
        if(!inside(root,await fs.realpath(f)))throw Error('目标目录超出工程。');
        if(rel===to.linker&&stack.templateValue(await text(f),next[to.linker])!==undefined)continue;
        if(!(await fs.readFile(f)).equals(data))
          throw Error('同名文件内容不同，已保留 '+rel);
      }else await write(f,data);
    }
    await stage('CMakeLists.txt',updated,raw);
  }
  m.part=to.part;
  await stage('mcu.json',json(m),original);
  async function replace(f,expectedBytes,value){
    const temp=f+'.'+require('node:crypto').randomUUID()+'.tmp';
    if(!(await fs.readFile(f)).equals(expectedBytes))throw Error('文件已被修改，请核对 '+f);
    await write(temp,value);await fs.rename(temp,f);
  }
  const done=[];
  try{
    for(const change of changes){await replace(change.f,change.before,change.after);done.push(change);}
    await configure?.();
  }catch(e){
    for(const change of done.reverse())await replace(change.f,change.after,change.before);
    throw e;
  }
  return m;
}
module.exports={prepare,prepareCube,devices,retarget,metadata,checkStartup,create,inspect,importCube,read,firmware,text,file,inside,json,write,source};
