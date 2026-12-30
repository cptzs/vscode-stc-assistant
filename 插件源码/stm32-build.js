'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawn,execFile}=require('node:child_process');
const {join,dirname,resolve}=path;
const p=require('./stm32-project');
const win=process.platform==='win32',exe=n=>n+(win?'.exe':'');
const slash=s=>s.replaceAll('\\','/');
const eq=(a,b)=>win?resolve(a).toLowerCase()===resolve(b).toLowerCase():resolve(a)===resolve(b);
async function tools(options={},partial=false){
  const env={...process.env};
  const key=Object.keys(env).find(k=>/^path$/i.test(k))||'PATH';
  const dirs=(env[key]||'').split(path.delimiter).map(x=>x.replace(/^"|"$/g,'')).filter(x=>path.isAbsolute(x));
  if(win){
    for(const pf of [env.ProgramFiles||'C:\\Program Files',env['ProgramFiles(x86)']||'C:\\Program Files (x86)']){
      dirs.push(join(pf,'CMake','bin'));
      for(const version of ['18','2022','2019'])for(const edition of ['Community','Professional','Enterprise','BuildTools']){
        const base=join(pf,'Microsoft Visual Studio',version,edition,'Common7','IDE','CommonExtensions','Microsoft','CMake');
        dirs.push(join(base,'CMake','bin'),join(base,'Ninja'));
      }
      const parent=join(pf,'Arm GNU Toolchain arm-none-eabi');
      for(const name of (await fs.readdir(parent).catch(()=>[])).sort().reverse())dirs.push(join(parent,name,'bin'));
    }
  }
  async function find(name,custom){
    const possible=custom?[custom]:dirs.map(x=>join(x,exe(name)));
    for(const f of possible)if(path.isAbsolute(f)&&(await fs.stat(f).catch(()=>null))?.isFile())return f;
    if(partial)return;
    throw Error('找不到 '+exe(name)+'，请在设置中指定 stmAssistant.'+({cmake:'cmake',ninja:'ninja','arm-none-eabi-gcc':'gcc'})[name]+' 的绝对路径。');
  }
  const [gcc,cmake,ninja]=await Promise.all([find('arm-none-eabi-gcc',options.gcc),find('cmake',options.cmake),find('ninja',options.ninja)]);
  if(partial)return {gcc,cmake,ninja};
  const objcopy=join(dirname(gcc),exe('arm-none-eabi-objcopy'));
  if(!await p.file(objcopy))throw Error('请补齐 Arm GCC 同目录下的 objcopy。');
  env[key]=[dirname(gcc),dirname(cmake),dirname(ninja),env[key]].join(path.delimiter);
  env.LC_ALL='C';env.GCC_COLORS='';
  return {gcc,cmake,ninja,objcopy,env};
}
function run(command,args,cwd,env,{step,log=()=>{},stdin,formatLine}){
  step?.check();
  return new Promise((ok,fail)=>{
    const child=spawn(command,args,{cwd,env,windowsHide:true,stdio:[stdin===undefined?'ignore':'pipe','pipe','pipe']});
    let tail='';
    function stop(){
      if(!child.pid||child.exitCode!==null)return;
      if(win)execFile(join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T'],{windowsHide:true},err=>{if(err&&child.exitCode===null)child.kill();});
      else child.kill();
    }
    step?.signal.addEventListener('abort',stop,{once:true});
    child.on('error',fail);
    if(child.stdin){
      child.stdin.on('error',e=>{if(e.code!=='EPIPE')fail(e);});
      child.stdin.end(stdin);
    }
    for(const stream of [child.stdout,child.stderr]){
      let buf='';
      const emit=line=>{if(!line)return;if(formatLine)line=formatLine(line);tail=(tail+line+'\n').slice(-3500);log(line);};
      stream.setEncoding('utf8');
      stream.on('data',chunk=>{const lines=(buf+chunk).split(/\r?\n/);buf=lines.pop();for(const line of lines)emit(line);});
      stream.on('end',()=>emit(buf));
    }
    child.on('close',code=>{
      step?.signal.removeEventListener('abort',stop);
      if(step?.signal.aborted)return fail(step.signal.reason);
      if(code!==0)return fail(Error(path.basename(command)+' 退出码 '+code+'\n'+tail.trim()));
      ok();
    });
  });
}
async function directory(dir,rel){
  let at=dir;
  for(const name of rel.split('/')){
    at=join(at,name);
    await fs.mkdir(at).catch(e=>{if(e.code!=='EEXIST')throw e;});
    if(!(await fs.lstat(at)).isDirectory())throw Error('请使用普通目录 '+at);
  }
  return at;
}
// Bound standard GNU MEMORY regions even if today's program still fits a smaller die.
// Custom layouts can build, but cannot enable a blind contiguous BIN write.
async function layout(target,base,d){
  const flags=(target.link?.commandFragments||[]).map(x=>x.fragment).join(' ');
  const files=[...flags.matchAll(/(?:^|\s)"?-T\s*(?:"([^"]+)"|(.+?\.ld)"?(?=\s|$))/gi)];
  if(files.length!==1)return false;
  const script=resolve(base,files[0][1]||files[0][2]);
  if(!await p.file(script))return false;
  const text=(await p.text(script)).replace(/\/\*[\s\S]*?\*\//g,'');
  let bound=false;
  for(const [,name,start,value,suffix] of text.matchAll(/^\s*(FLASH|RAM)\s*(?:\([^)]*\))?\s*:\s*ORIGIN\s*=\s*(0x[\da-f]+|\d+)\s*,\s*LENGTH\s*=\s*(0x[\da-f]+|\d+)([km]?)\s*$/gmi)){
    const flash=name.toUpperCase()==='FLASH',origin=Number(start);
    const length=Number(value)*({K:1024,M:1048576}[suffix.toUpperCase()]||1);
    if(origin<(flash?d.flashBase:d.ramBase)||origin+length>(flash?d.flashEnd:d.ramEnd))
      throw Error(path.basename(script)+' 的 '+name+' 区域超出 '+d.part+'。请检查目标型号或重新生成工程。');
    if(flash&&origin===d.flashBase&&length%d.pageSize===0)bound=length;
  }
  return {bound,script};
}
async function model(base,dir,m,t){
  const d=p.devices.get(m.part);
  const reply=join(base,'.cmake','api','v1','reply');
  const read=async n=>{
    if(!n||path.basename(n)!==n)throw Error('无效的 CMake 目标描述。');
    return JSON.parse(await p.text(join(reply,n)));
  };
  const index=(await fs.readdir(reply)).filter(n=>/^index-.*\.json$/.test(n)).sort().at(-1);
  const info=await read((await read(index)).reply['codemodel-v2'].jsonFile);
  const data=info.configurations.find(x=>x.name===m.build.profile);
  const targets=[];
  for(const ref of data?.targets||[]){
    const obj=await read(ref.jsonFile);
    if(obj.type==='EXECUTABLE')targets.push(obj);
  }
  if(targets.length!==1)throw Error('首版需要一个唯一的 CMake 可执行目标。');
  const target=targets[0],elf=resolve(base,target.artifacts[0].path);
  if(!/\.elf$/i.test(elf)||!p.inside(base,elf))throw Error('目标产物必须是构建目录内的 .elf 文件。');
  const main=target.sources.find(s=>eq(resolve(dir,s.path),join(dir,m.main)));
  const group=target.compileGroups?.[main?.compileGroupIndex];
  const defines=(group?.defines||[]).map(o=>o.define);
  const includePath=(group?.includes||[]).map(o=>slash(resolve(dir,o.path)));
  const database=join(base,'compile_commands.json');
  const rows=JSON.parse(await p.text(database));
  const row=rows.find(r=>eq(resolve(r.directory,r.file),join(dir,m.main)));
  for(const s of target.sources)p.checkStartup(s.path,d);
  const {bound:flashLimit=false,script}=await layout(target,base,d)||{};
  if(!row||!defines.includes(d.macro)||defines.some(x=>/^STM32F1\d{2}x\w$/.test(x)&&x!==d.macro)||!/-mcpu=cortex-m3\b/.test(row.command)||
    !eq((row.command.match(/^"([^"]+)"/)?.[1]||row.command.split(' ')[0]),t.gcc))
    throw Error('编译数据库与 '+d.part+' 不匹配。核对 main.c、'+d.macro+'、Arm GCC 和 Cortex-M3 设置。');
  return {elf,device:d,script,flashLimit,target:target.name,includePath,defines,database};
}
async function configure(dir,options={}){
  const {step,log=()=>{}}=options;
  step?.('检查 Arm GCC、CMake 和 Ninja',5);
  const m=await p.read(dir),t=options.resolved||await tools(options);
  const profile=m.build.profile;
  const branch=options.cli?(options.check?'CLI-Check/':'CLI-Build/'):'';
  const base=await directory(dir,'build/'+m.part+'/'+branch+profile);
  const query=await directory(base,'.cmake/api/v1/query');
  if(!await p.file(join(query,'codemodel-v2')))await p.write(join(query,'codemodel-v2'),'');
  const args=['-S','.', '-B',base,'-G','Ninja','-DCMAKE_MAKE_PROGRAM='+slash(t.ninja),'-DCMAKE_TOOLCHAIN_FILE='+slash(join(dir,'cmake/gcc-arm-none-eabi.cmake')),
    '-DCMAKE_BUILD_TYPE='+profile,'-DCMAKE_EXPORT_COMPILE_COMMANDS=ON'];
  if(m.build.owner==='cubemx'&&await p.file(join(dir,'CMakePresets.json'))){
    const presets=JSON.parse(await p.text(join(dir,'CMakePresets.json')));
    if(presets.configurePresets?.some(c=>c.name===profile&&!c.hidden))args.unshift('--preset',profile);
  }
  const hook=slash(join(__dirname,'trace','enable.cmake'));
  const cache=await fs.readFile(join(base,'CMakeCache.txt'),'utf8').catch(()=>'');
  const prior=cache.match(/^CMAKE_PROJECT_INCLUDE:[^=]+=(.+)$/m)?.[1];
  const ours=prior&&/\/trace\/enable\.cmake$/i.test(prior)&&cache.includes('STM32_ASSISTANT_TRACE_HOOK:INTERNAL='+prior);
  const managed=require('./stm-settings').settings(m),trace=options.events&&profile==='Debug';
  const custom=managed.sources.length||managed.includes.length||managed.defines.length;
  if(trace||custom){
    if(prior&&!ours)throw Error('工程已有 CMAKE_PROJECT_INCLUDE，请保留原配置并关闭自动接入。');
    args.push('-DCMAKE_PROJECT_INCLUDE:FILEPATH='+hook,'-DSTM32_ASSISTANT_TRACE_HOOK:INTERNAL='+hook);
    args.push('-DMCU_INCLUDE_EVENTS:BOOL='+(trace?'ON':'OFF'));
    for(const field of ['sources','includes','defines'])args.push('-DMCU_USER_'+field.toUpperCase()+':STRING='+managed[field].join(';'));
    if(trace)log('Event Recorder · DWT · 64 槽');
  }else if(ours)args.push('-UCMAKE_PROJECT_INCLUDE','-USTM32_ASSISTANT_TRACE_HOOK','-UMCU_INCLUDE_EVENTS','-UMCU_USER_*');
  step?.('配置 '+profile+' 并生成编译数据库',15);
  await run(t.cmake,args,dir,t.env,options);
  const data=await model(base,dir,m,t);
  if(options.onConfigured){
    await options.onConfigured(dir,data,t.gcc,log);
  }
  return {m,t,base,...data};
}
// Count loadable bytes by physical address. RAM includes linker reservations.
function memory(elf,part){
  const d=p.devices.get(part);
  if(elf.readUInt32BE(0)!==0x7f454c46||elf[4]!==1||elf[5]!==1||elf.readUInt16LE(18)!==40)throw Error('需要 32 位 ARM ELF。');
  let flash=0,ram=0;
  for(let i=0,at=elf.readUInt32LE(28);i<elf.readUInt16LE(44);i++,at+=elf.readUInt16LE(42)){
    if(elf.readUInt32LE(at)!==1)continue;
    const [vma,lma,size,total]=[8,12,16,20].map(n=>elf.readUInt32LE(at+n));
    if(size){
      if(lma<d.flashBase||lma+size>d.flashEnd)throw Error('ELF 超出 '+d.part+' 内部 Flash。');
      flash+=size;
    }
    if(vma>=d.ramBase&&vma+total<=d.ramEnd)ram+=total;
    else if(vma<d.flashBase||vma+total>d.flashEnd)throw Error('ELF 超出 '+d.part+' 的内存范围。');
  }
  if(!flash)throw Error('ELF 无有效加载段。');
  return [{key:'Flash',used:flash,limit:d.flashSize,tip:'ELF 加载段字节数'},{key:'RAM',used:ram,limit:d.ramSize,tip:'含链接脚本预留的堆与栈，不代表实际峰值'}];
}
async function build(dir,options={}){
  const {step,log=()=>{}}=options;
  const {t,base,elf,target,database,device,flashLimit,script}=await configure(dir,options);
  step?.('编译并链接 '+target,35);
  await run(t.cmake,['--build',base,'--target',target,'--parallel',String(Math.min(8,os.cpus().length||1))],dir,t.env,options);
  const rows=memory(await fs.readFile(elf),device.part);
  if(flashLimit&&flashLimit<device.flashSize){
    rows[0].limit=flashLimit;
    rows[0].tip='链接脚本允许的程序区，芯片总容量 '+device.flashKiB+' KiB';
  }
  if(options.verifyLink)await options.verifyLink(elf,t.gcc,rows);
  const result={elf,database,script,ninja:t.ninja,target:device.part,flashLimit,bytes:rows[0].used,memory:{rows}};
  if(!options.check){
    step?.('导出 HEX 和 BIN',92);
    for(const [ext,format] of [['hex','ihex'],['bin','binary']]){
      const out=elf.slice(0,-4)+'.'+ext;
      if(!p.inside(base,out)||(await fs.lstat(out).catch(()=>null))?.isSymbolicLink())throw Error('无效的导出路径');
      await run(t.objcopy,['-O',format,elf,out],dir,t.env,options);
      result[ext]=out;log('生成 '+ext.toUpperCase()+'  '+out);
    }
  }
  log('ELF  '+elf+'\n'+rows.map(r=>r.key+' '+r.used+' / '+r.limit+' B').join('    '));
  return result;
}
module.exports={directory,tools,build,configure,memory,model,run};
