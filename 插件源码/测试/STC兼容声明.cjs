'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os');
const {join}=require('node:path'),compat=require('../stc-compat'),project=require('../project');
const cli=require('../mcu-cli'),router=require('../project-cli'),service=require('../stc-cli');
const semantic=require('../semantic'),hints=require('../stc-hints');
const fail=(exit,code,message)=>{throw Object.assign(Error(message),{exit,code});};
const raw=['/*','#include "unused.h"','*/','sbit LED = P1^2; // 状态灯',
  'sbit Latch = 0x93;', 'volatile uint8_t xdata TestBuf[4] _at_ 0x0100;',
  '/** @brief 系统节拍 */','static void Tick(void) interrupt 1 using 2 { LED = !LED; }',
  'void main(void) { for(;;){} }',''].join('\r\n');
async function run(){
  const dir=await fs.realpath(await fs.mkdtemp(join(os.tmpdir(),'stc-macros-')));
  const target='STC8A8K64D4',file=join(dir,'main.c'),config=join(dir,'stc.json');
  const header=join(dir,compat.file),unused=join(dir,'unused.h');
  const original='\ufeff'+raw;
  await fs.writeFile(config,JSON.stringify({target,sources:['main.c']}));
  await fs.writeFile(unused,'sbit EXCLUDED = P1^3;');
  await fs.writeFile(file,original);
  const execute=(args=[],svc=service)=>router.execute({dir,opts:cli.parse(['--project',dir,'project','compat',...args]),
    fail,ext:{storage:join(dir,'store'),tools:{}}},svc);
  await assert.rejects(execute([],require('../stm-cli')),{code:'UNSUPPORTED'});
  const preview=await execute();
  assert.equal(preview.count,4);
  assert.deepEqual(preview.preview.map(f=>f.path),[compat.file,'main.c']);
  assert(preview.preview[1].changes.some(x=>x.message.includes('void Tick(void) INTERRUPT(1) USING(2)')));
  assert(!preview.applied&&preview.planId.startsWith('sha256:'));
  assert.equal(await fs.readFile(file,'utf8'),original);
  await assert.rejects(fs.stat(header),{code:'ENOENT'});
  const apply=['--apply',preview.planId];
  for(const f of [file,config]){
    const unlock=await require('../document-guard').claim(f);
    try{await assert.rejects(execute(apply),{code:'DIRTY'});}finally{unlock();}
  }
  await fs.appendFile(file,'// unsaved by another editor\r\n');
  await assert.rejects(execute(apply),{code:'STALE'});
  await fs.writeFile(file,original);
  await fs.writeFile(header,'// user-owned');
  const conflict=await execute();
  assert(conflict.issues.some(x=>x.blocking)&&!conflict.planId);
  await assert.rejects(execute(apply),{code:'STALE'});
  assert.equal(await fs.readFile(header,'utf8'),'// user-owned');
  await fs.rename(header,join(dir,'prior.txt'));
  const result=await execute(apply);
  assert(result.applied&&result.rebuildRequired);
  assert.equal(await fs.readFile(unused,'utf8'),'sbit EXCLUDED = P1^3;');
  assert.equal(await fs.readFile(header,'utf8'),compat.header.replaceAll('\n','\r\n'));
  const after=await fs.readFile(file,'utf8');
  assert(after.startsWith('\ufeff#include "stc_compat.h"\r\n'));
  assert.equal(after,require('../stc-convert').convert(original).text);
  assert(after.includes('SBIT(LED, P1, 2);')&&after.includes('SBIT_ADDR(Latch, 0x93);')&&after.includes('TestBuf[4] AT(0x0100);'));
  assert(!/\bSTC_(SBIT|SBIT_ADDR|AT)\(/.test(after));
  const again=await execute();
  assert(!again.planId&&!again.count&&!again.preview.length);
  const ids=hints.parse(after,'main.c');
  const fn=ids.find(d=>d.name==='Tick'),led=ids.find(d=>d.name==='LED');
  assert.equal(fn.detail,'static void Tick(void) interrupt 1 using 2');
  assert(fn.docs.text.includes('系统节拍')&&after.startsWith('Tick',fn.at));
  assert(led.docs.text.includes('状态灯')&&after.startsWith('LED',led.at));
  assert(!ids.some(d=>['STC_ISR_USING','INTERRUPT','USING','STC_USING','SBIT','SBIT_ADDR','AT'].includes(d.name)));
  assert.equal(ids.find(d=>d.name==='Latch').detail,'sbit Latch = 0x93;');
  assert.equal(ids.find(d=>d.name==='TestBuf').detail,'volatile uint8_t xdata TestBuf[4] _at_ 0x0100');
  const declared=new Map();
  semantic.analyze(semantic.scan(after),new Map(),null,null,null,(t,kind)=>declared.set(t.s,kind));
  assert.equal(declared.get('Tick'),'function');assert.equal(declared.get('LED'),'variable.global');
  assert.equal(declared.get('Latch'),'variable.global');assert.equal(declared.get('TestBuf'),'variable.global');
  for(const chip of Object.values(project.devices)){
    const defs=compat.editorDefines(chip);
    assert(defs.includes(chip.edata?'__C251__=1':'__C51__=1'));
    assert(defs.includes('xdata=')&&defs.includes('__bit=unsigned char'));
    assert(!defs.some(d=>/^(?:interrupt|using|__INTELLISENSE__)=/.test(d)));
  }
  console.log('PASS STC wrappers: signatures, symbols, CLI planning, stale and dirty guards, BOM, CRLF, no overwrite');
  if(process.argv.includes('--installed')){
    const cc=require('../compiler'),entry=await require('./生成测试工具.cjs').compiler(dir);
    for(const [part,chip] of Object.entries(project.devices)){
      const work=join(dir,part);
      await fs.mkdir(work);
      await fs.writeFile(join(work,'stc.json'),JSON.stringify({target:part,sources:['main.c']}));
      const text='#include <'+chip.header+'>\n#include <stdint.h>\nsbit LED = P1^2;\nsbit Latch = 0x93;\nvolatile uint8_t xdata TestBuf[4] _at_ 0x0100;\nvoid Tick(void) interrupt 1 using 2 { LED = !LED; }\nvoid main(void){for(;;){ LED=!Latch; TestBuf[0]=P1; }}\n';
      const compile=async source=>{
        await fs.writeFile(join(work,'main.c'),source);
        return cc.build(await project.snapshot(work),dir,entry,()=>{},true);
      };
      const before=await compile(text);
      await fs.writeFile(join(work,compat.file),compat.header);
      const wrapped=require('../stc-convert').convert(text).text;
      assert(wrapped.includes('void Tick(void) INTERRUPT(1) USING(2)'));
      const converted=await compile(wrapped);
      assert(before.bytes>0);assert.equal(converted.firmware,before.firmware);
      assert(wrapped.includes('SBIT(LED, P1, 2);')&&wrapped.includes('SBIT_ADDR(Latch, 0x93);')&&wrapped.includes('TestBuf[4] AT(0x0100);'));
      const oldSource=wrapped.replace(/\b(USING|SBIT|SBIT_ADDR|AT)\(/g,'STC_$1(');
      const legacy=await compile(oldSource);
      assert.equal(require('../stc-convert').convert(oldSource).text,wrapped);
      assert.equal(legacy.firmware,before.firmware);
      console.log('PASS',part,'byte-identical firmware',converted.bytes);
    }
  }
}
run().catch(e=>{console.error(e,e.transcript||'');process.exitCode=1;});
