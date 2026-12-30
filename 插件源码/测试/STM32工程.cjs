'use strict';
const part='STM32F103RCT6';
// Fast checks need only Node. --compile needs Arm GCC, Ninja, CMake and a local F1 pack.
// Provide an optional trusted path to a generated CubeMX .ioc after --compile.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const p=require('../stm32-project'),b=require('../stm32-build');
const {join}=path;
(async()=>{
  const root=await fs.mkdtemp(join(os.tmpdir(),'F103RC 测试 '));
  async function folder(name){const dir=join(root,name);await fs.mkdir(dir);return dir;}
  const source=await folder('Cube 原始工程'),dest=await folder('导入副本');
  const ioc=join(source,'Test.ioc');
  const raw='Mcu.UserName=STM32F103RCTx\nProjectManager.TargetToolchain=CMake\nProjectManager.CompilerLinker=GCC\n';
  await p.write(ioc,raw);
  await assert.rejects(p.inspect(ioc),/缺少/);
  for(const rel of ['Core/Src/main.c','CMakeLists.txt','cmake/gcc-arm-none-eabi.cmake','cmake/stm32cubemx/CMakeLists.txt',
    'build/Debug/stale.c','.vscode/settings.json','old.exe','Drivers/Inc/pin.h'])await p.write(join(source,rel),'STM32F103xE');
  await assert.rejects(p.importCube(ioc,dest),/确认/);
  await assert.rejects(p.importCube(ioc,await folder('Cube 原始工程/嵌套'),true),/目录之外/);
  for(const [change,reason] of [[raw.replace('RCTx','RBTx'),/不匹配/],[raw.replace('CMake','Other'),/CMake/],[raw.replace('GCC','Clang'),/GCC/]]){
    await fs.writeFile(ioc,change);await assert.rejects(p.inspect(ioc),reason);
  }
  await fs.writeFile(ioc,raw+'Mcu.CPN=STM32F103RCT6\n');
  const imported=await p.importCube(ioc,dest);
  assert.equal(imported.main,'Core/Src/main.c');
  assert.equal((await p.read(dest)).part,part);
  for(const skip of ['.vscode/settings.json','old.exe','build/Debug/stale.c'])assert(!await p.file(join(dest,skip)));
  assert(await p.file(join(dest,'Drivers/Inc/pin.h')));
  await assert.rejects(p.importCube(ioc,dest),/空的/);
  assert.equal(await p.text(join(source,'Core/Src/main.c')),'STM32F103xE');
  assert.throws(()=>b.memory(Buffer.alloc(64),part),/ELF/);
  assert(!Object.hasOwn(require('../project').devices,part));
  console.log('PASS STM32 target, incomplete generation, source isolation, ignored artifacts, nonempty directory, ELF guard');
  if(process.argv[2]!=='--compile')return;
  for(const mode of ['cmsis','hal',...(process.argv[3]?['cube']:[])]){
    const dir=await folder('编译 '+mode);
    const meta=mode==='cube'?await p.importCube(path.resolve(process.argv[3]),dir,true):await p.create(dir,mode,undefined,part);
    const result=await b.build(dir,{onConfigured:require('../stm-editor-config').intelligence});
    for(const name of ['bin','hex','elf','database'])assert((await fs.stat(result[name])).size>0);
    const cfg=join(dir,'.vscode','c_cpp_properties.json');
    const config=JSON.parse((await p.text(cfg)).split('\n').slice(1).join('\n')).configurations[0];
    assert(config.defines.includes('STM32F103xE'));
    assert.equal(config.intelliSenseMode,'windows-gcc-arm');
    assert.equal(path.normalize(config.compileCommands[0]),result.database);
    assert.equal(result.flashLimit,262144);
    assert.equal(result.memory.rows[0].limit,262144);
    assert.equal(result.memory.rows[1].limit,49152);
    const main=join(dir,meta.main),good=await p.text(main);
    await fs.appendFile(main,'\nvoid bad(void){GPIOA->NOT_A_REGISTER=1;}\n');
    await assert.rejects(b.build(dir,{onConfigured:require('../stm-editor-config').intelligence}),/NOT_A_REGISTER/);
    await fs.writeFile(main,good);
    const custom=(await p.text(cfg))+' \n';
    await fs.writeFile(cfg,custom);
    await b.build(dir,{onConfigured:require('../stm-editor-config').intelligence});assert.equal(await p.text(cfg),custom);
    console.log('PASS build, diagnostic, recovery, IntelliSense preservation',mode,result.bytes);
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
