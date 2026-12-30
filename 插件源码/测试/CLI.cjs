'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const cli=require('../mcu-cli'),stm=require('../stm-cli'),register=require('../mcu-cli-register');
const {join}=path;
(async()=>{
  const args=cli.parse(['--format','json','check','--file','Src/a.c','--input','-']);
  assert.equal(args.scope,'file');
  for(const bad of [['flash'],['build','--file','a.c'],['check','--scope','file'],['check','--input','-'],
    ['project','info','--format','jsonl'],['--project','a','--project','b'],['--unknown']])
    assert.throws(()=>cli.parse(bad),e=>e.exit===2);
  const stc=require('../stc-cli');
  assert.deepEqual(stc.diagnostic('src/bad.c 第 3 行第 9 列: 未声明的标识符: foo'),
    {file:'src/bad.c',line:3,column:9,severity:'error',message:'未声明的标识符: foo'});
  const dir=await fs.mkdtemp(join(os.tmpdir(),'MCU CLI 测试 '));
  const source=join(dir,'Src','main.c'),gcc=join(dir,'gcc.exe');
  await fs.mkdir(join(dir,'Src'));
  assert.deepEqual(stm.syntaxArgs({directory:dir,command:'"'+gcc+'" -DTEST -I"dir inc" -MD -MF a.d -o a.obj -c "'+source+'"'},source,gcc,false),
    ['-DTEST','-Idir inc','-fsyntax-only','-fdiagnostics-color=never',source]);
  const stdin=stm.syntaxArgs({directory:dir,arguments:[gcc,'-o','a.obj','-c',source]},source,gcc,true);
  assert.equal(stdin.at(-1),'-');assert(!stdin.includes('-o'));
  assert.deepEqual(cli.diagnostic(source+':12:3: error: bad expression',dir),
    {file:'Src/main.c',line:12,column:3,severity:'error',message:'bad expression'});
  await fs.writeFile(join(dir,'mcu.json'),JSON.stringify({schemaVersion:1,part:'STM32F103RCT6',platform:'stm32',
    build:{owner:'assistant',profile:'Debug'},main:'Src/main.c'}));
  assert.equal((await stm.info(dir)).part,'STM32F103RCT6');
  assert.equal((await cli.project(join(dir,'Src'))).key,'stm');
  await fs.writeFile(join(dir,'stc.json'),'{}');
  await assert.rejects(cli.project(dir),e=>e.code==='CONFLICT');
  const home=join(dir,'cli');
  await fs.writeFile(join(dir,'mcu.exe'),'test stub');
  const exe=await register.install(home,dir,process.execPath,{version:'test',components:{}});
  assert.equal(exe,join(home,'bin','mcu-assistant.exe'));
  assert.equal(await fs.readFile(join(home,'bin','mcu.exe'),'utf8'),'test stub');
  assert.equal(JSON.parse(await fs.readFile(join(home,'cli.json'),'utf8')).exe,exe);
  assert.equal(await fs.readFile(exe,'utf8'),'test stub');
  assert.equal(await fs.readFile(join(home,'bin','mcu.host'),'utf16le'),process.execPath+'\n'+join(dir,'mcu-cli.js'));
  console.log('PASS CLI registration, arguments, project detection, syntax flags, diagnostics');
})().catch(e=>{console.error(e);process.exitCode=1;});
