'use strict';
const assert=require('node:assert/strict');
const {plan,convert}=require('../stc-convert'),compat=require('../stc-compat');
const include='#include "stc_compat.h"';
const raw=[
  '\ufeff/// @file 调试.c',
  '#include <STC8A8K64D4.H>',
  '// 😀 保留中文、缩进和行尾说明',
  '   sbit LED=P1^0; // LED',
  '   __sbit OUT = 0x90 ^ 7;',
  '   sbit ENABLE = 0xAF;',
  'uint8_t xdata map[4] _at_ 0x1234;',
  'uint16_t xdata test __at_ ADDR;',
  '/// @brief 计时',
  'void Tick (void) interrupt 1 { LED = !LED; }',
  'static void Event() __interrupt TMR17_TMR18_VECTOR __using 2',
  '{ value = a ^ b; }',
  'char Example(uint8_t arg) using 0 {return arg;}',
  ''
].join('\r\n');
const result=convert(raw);
assert.equal(result.issues.length,0);
assert(result.text.startsWith('\ufeff'+include+'\r\n'));
assert(!/(?<!\r)\n/.test(result.text));
assert.match(result.text,/   SBIT\(LED, P1, 0\); \/\/ LED/);
assert.match(result.text,/SBIT\(OUT, 0x90, 7\);/);
assert.match(result.text,/SBIT_ADDR\(ENABLE, 0xAF\);/);
assert.match(result.text,/uint8_t xdata map\[4\] AT\(0x1234\);/);
assert.match(result.text,/uint16_t xdata test AT\(ADDR\);/);
assert.match(result.text,/\/\/\/ @brief 计时\r\nvoid Tick\(void\) INTERRUPT\(1\) \{ LED = !LED; \}/);
assert.match(result.text,/static void Event\(void\) INTERRUPT\(TMR17_TMR18_VECTOR\) USING\(2\)\r\n\{ value = a \^ b; \}/);
assert.match(result.text,/char Example\(uint8_t arg\) USING\(0\) \{return arg;\}/);
assert.deepEqual(result.changes.filter(c=>!c.include).map(c=>c.line),[4,5,6,7,8,10,11,13]);
assert.deepEqual(convert(result.text),{text:result.text,changes:[],issues:[]});
const masked=[
  '/* sbit LED = P1 ^ 0;',
  '#include "stc_compat.h"',
  'void F() interrupt 1 {} */',
  'char *message="sbit LED=P1^2;";',
  'char *literal="void F(void) interrupt 2 {";',
  'char c=\'^\';',
  '// void T(void) interrupt 2 {}',
  '#define IRQ(name) \\',
  '    void name(void) interrupt 1',
  '#define SET(x) ((x) ^ 1)',
  '#define BITREG sbit OUT=P1^0;',
  'uint8_t interrupt_count;',
].join('\n');
assert.deepEqual(convert(masked),{text:masked,changes:[],issues:[]});
assert.equal(convert(masked+'\nsbit Q=P2^1;').text,include+'\n'+masked+'\nSBIT(Q, P2, 1);');
for(const text of [
  'void Isr(void) interrupt (1+2) {}','long Isr(void) interrupt 1 {}',
  'void Isr(int x) interrupt 1 {}','void Isr(void) interrupt 1;',
  'void Isr(void) interrupt 1 using 4 {}','void Isr(void) interrupt 1 using (2) {}',
  'void Foo(void) using BANK {}','void F(void) __interrupt(1) {}',
  'void /* keep */ F(void) interrupt 1 {}','sbit/*note*/LED=P1^0;',
  'sbit X=Y;','sbit X=P1^8;','sbit X=0x100;','sbit X=P1^0+1;',
  'void foo(void){sbit X=P1^0;}','char x _at_ (BASE+1);',
  'void X(void) interrupt 2 { } \ufffd', '//<<AICUBE_USER_HEADER_REMARK_BEGIN>>\nsbit X=P1^0;'
]){
  const r=convert(text);
  assert.equal(r.text,text);assert.equal(r.changes.length,0);assert.ok(r.issues.length>0,text);
}
assert.equal(convert('void f(void){}').text,'void f(void){}');
assert.equal(convert('STC_ISR(Tick, 1) {}').text,include+'\nvoid Tick(void) INTERRUPT(1) {}');
assert.equal(convert(include+'\nvoid F(void) interrupt 3 {}').text,include+'\nvoid F(void) INTERRUPT(3) {}');
assert.equal(convert(include+'\nvoid f(void){}',{ensureHeader:true}).changes.length,0);
for(const src of ['#if 0\n'+include+'\n#endif\nvoid T(void) interrupt 1 {}','void T(void) interrupt 1 {}\n'+include]){
  const result=convert(src);
  assert(result.text.startsWith(include+'\n'));
  assert.equal(convert(result.text).text,result.text);
}
const source=(path,content,refs=[])=>({path,content,dependencies:refs.map(found=>({name:found,found}))});
const snapshot=(main,files=[])=>({
  config:{target:'STC8A8K64D4',sources:['src/main.c'],raw:{}},files:[source('src/main.c',main,['inc/main.h']),...files]
});
const project=snapshot(raw,[
  source('inc/main.h','#include "pins.h"',['inc/pins.h','stdint.h','STC8A8K64D4.H','lib.h']),
  source('inc/pins.h','sbit Interrupt=P4^4;\n',['inc/main.h']),
  source('unused.h','sbit Q=P1^1;'),source('other.c','sbit Q=P1^1;'),
  source('STC8A8K64D4.H','sbit Q=P1^1;'),source('stdint.h','sbit Q=P1^1;'),
  {...source('lib.h','sbit Q=P1^1;'),synthetic:true}
]);
const prior=JSON.stringify(project);
const out=plan(project);
assert.equal(JSON.stringify(project),prior);
assert.equal(out.count,9);assert.equal(out.issues.length,0);
assert.deepEqual(out.files.map(f=>f.path),[compat.file,'src/main.c','inc/pins.h']);
assert.equal(out.files[0].before,null);assert.equal(out.files[0].after,compat.header.replaceAll('\n','\r\n'));
assert.equal(out.files[1].before,raw);assert.equal(out.files[1].after,result.text);
for(const f of out.files){
  const current=project.files.find(x=>x.path===f.path);
  if(current)current.content=f.after;
  else project.files.push(source(f.path,f.after));
}
assert.deepEqual(plan(project,{ensureHeader:true}),{files:[],issues:[],count:0});
for(const part of ['STC8A8K64D4','STC32F12K54','STC32G12K128','STC32G144K246']){
  const empty=snapshot('void main(void){for(;;){}}\n');
  empty.config.target=part;
  assert.equal(plan(empty).files.length,0);
  const add=plan(empty,{ensureHeader:true});
  assert.equal(add.files.length,2);assert.equal(add.count,0);
  assert.equal(add.files[1].after,include+'\n'+empty.files[0].content);
}
const bad=snapshot(raw);bad.config.target='STM32F103RCT6';assert.throws(()=>plan(bad),/STC/);
for(const file of ['../escape.c','D:/outside.c','\\\\server\\share\\outside.h','src/../outside.h','src/A./file.h','src/MAIN.c']){
  assert.throws(()=>plan(snapshot(raw,[source(file,'')])));
}
const excluded=snapshot(raw);excluded.config.raw.exclude=['*.h'];
for(const s of [excluded,snapshot(raw,[source('STC_COMPAT.H',compat.header)]),
  snapshot(raw,[source('inc/stc_compat.h',compat.header)]),
  snapshot(raw,[source('stc_compat.h','/* custom content */')]),
  snapshot('#define USING(x) x\n'+raw),
  snapshot('void USING(int bank) {}\n'+raw),
  snapshot('#define INTERRUPT(x) x\n'+raw),
  snapshot('void INTERRUPT(int val) {}\n'+raw),
  snapshot('#define STC_ISR(x,y) x\n'+raw),
  snapshot('#define SBIT(l, p, b) int l;\n'+raw),
  snapshot('#undef SBIT_ADDR\n'+raw),
  snapshot('#define AT(x) x\n'+raw),
  snapshot('void AT(void) {}\n'+raw),
  snapshot('void Other(void){ AT(0x10); }\n'+raw),
  snapshot('int SBIT(int a,int b,int c);\n'+raw),
  snapshot('#undef STC_SBIT\n'+raw)
]){
  const p=plan(s);
  assert.equal(p.count,0);assert.equal(p.files.length,0);assert(p.issues.some(x=>x.blocking));
}
assert.equal(plan(snapshot('STC_ISR(Tick, 1){}')).files.length,2);
const missing=plan(snapshot(include+'\nvoid main(void){}'));
assert.equal(missing.files.length,1);assert.equal(missing.files[0].path,compat.file);
assert.equal(plan(snapshot(masked)).files.length,0);
assert.equal(plan(snapshot('void F(void) interrupt 1 {}',[source(compat.file,compat.header)])).files.length,1);
const oldHeader='\uFEFF'+compat.previousHeader.replaceAll('\n','\r\n');
const previous=include+'\r\n/// 中断\r\nstatic STC_ISR_USING(Tick, VEC, 2) { /* untouched */ }\r\n';
const previousProject=snapshot(previous,[source(compat.file,oldHeader)]);
const migrated=plan(previousProject,{ensureHeader:true});
assert.equal(migrated.count,1);assert.equal(migrated.issues.length,0);
assert.equal(migrated.files[0].before,oldHeader);
assert.equal(migrated.files[0].after,'\uFEFF'+compat.header.replaceAll('\n','\r\n'));
assert.equal(migrated.files[1].after,previous.replace('STC_ISR_USING(Tick, VEC, 2)','void Tick(void) INTERRUPT(VEC) USING(2)'));
const modified=snapshot(previous,[source(compat.file,oldHeader+'// local change')]);
assert(plan(modified,{ensureHeader:true}).issues.some(i=>i.blocking));
assert.equal(plan(modified,{ensureHeader:true}).files.length,0);
assert.equal(plan(snapshot(include+'\nvoid main(void){}',[source(compat.file,oldHeader)]),{ensureHeader:true}).files.length,1);
assert.equal(convert('STC_ISR_USING(Tick, 1, 5) {}').changes.filter(c=>!c.include).length,0);
assert.equal(convert('STC_ISR(/*note*/ Tick, 1) {}').changes.filter(c=>!c.include).length,0);
const v47='\ufeff'+compat.header47.replaceAll('\n','\r\n');
const last=include+'\r\n/// STC_USING(3) stays here\r\nstatic void Tick(void) INTERRUPT(1) STC_USING(2) {}\r\n'+
  'void Work(void) STC_USING /* bank */ (0);\r\nvoid Other(void) STC_USING(BANK) {}\r\n';
const upgrade=plan(snapshot(last,[source(compat.file,v47)]),{ensureHeader:true});
assert.equal(compat.headerVersion(oldHeader),46);
assert.equal(compat.headerVersion(v47),47);
assert.equal(compat.headerVersion(compat.header48),48);
assert.equal(compat.headerVersion(compat.header),49);
assert.equal(upgrade.count,3);
assert.equal(upgrade.files[0].before,v47);
assert.equal(upgrade.files[0].after,'\uFEFF'+compat.header.replaceAll('\n','\r\n'));
assert.equal(upgrade.files[1].after,last.replaceAll(') STC_USING',') USING'));
assert.deepEqual(plan(snapshot(upgrade.files[1].after,[source(compat.file,compat.header)]),{ensureHeader:true}),
  {files:[],count:0,issues:[]});
const onlyHeader=plan(snapshot(include+'\nvoid F(void) INTERRUPT(1) {}',[source(compat.file,v47)]),{ensureHeader:true});
assert.equal(onlyHeader.count,0);assert.deepEqual(onlyHeader.files.map(f=>f.path),[compat.file]);
for(const old of [v47+'// custom',v47.replace('using bank','using 3')]){
  const blocked=plan(snapshot(last,[source(compat.file,old)]),{ensureHeader:true});
  assert(!blocked.files.length&&blocked.issues.some(x=>x.blocking));
}
for(const bank of [0,1,2,3]){
  const short='void T(void) INTERRUPT(1) USING('+bank+') {}';
  for(const spelling of ['void T(void) interrupt 1 using '+bank+' {}','STC_ISR_USING(T, 1, '+bank+') {}',
     short.replace(' USING',' STC_USING'),short]){
    assert.equal(convert(include+'\n'+spelling).text,include+'\n'+short);
  }
}
const invalid=convert(include+'\nvoid F(void) STC_USING(5) {}');
assert(!invalid.changes.length&&invalid.issues.length);
const beforeBits=include+'\r\n// STC_SBIT(Doc, P2, 0)\r\nSTC_SBIT /* pin */ (Led, P1, 0);\r\n'+
  'STC_SBIT_ADDR(Flag, 0x93);\r\nuint8_t xdata buf[4] STC_AT(0x100);\r\n'+
  'uint8_t xdata flag STC_AT /* addr */ (ADDR);\r\nchar *msg="STC_AT(0x456)";\r\n';
const afterBits=beforeBits.replace('STC_SBIT /*','SBIT /*').replace('STC_SBIT_ADDR','SBIT_ADDR')
  .replace('STC_AT(0x100)','AT(0x100)').replace('STC_AT /*','AT /*');
const v48=compat.header48.replaceAll('\n','\r\n');
const upgrade48=plan(snapshot(beforeBits,[source(compat.file,v48)]),{ensureHeader:true});
assert.equal(upgrade48.count,4);
assert.deepEqual(upgrade48.issues,[]);
assert.equal(upgrade48.files[0].before,v48);
assert.equal(upgrade48.files[0].after,compat.header.replaceAll('\n','\r\n'));
assert.equal(upgrade48.files[1].after,afterBits);
assert.deepEqual(convert(afterBits),{text:afterBits,issues:[],changes:[]});
assert.equal(plan(snapshot(beforeBits,[source(compat.file,v48+'// custom')]),{ensureHeader:true}).files.length,0);
assert.equal(convert('enum T { AT = 1 };').changes.length,0);
assert.equal(convert(include+'\nuint8_t xdata cfg STC_AT(BASE+1);').changes.length,0);
assert.equal(convert(include+'\nSTC_SBIT(Led, P1, 8);').changes.length,0);
assert.deepEqual(convert(result.text),{text:result.text,changes:[],issues:[]});
console.log('PASS STC conversion plans: ISR/using/bit/address, comments, four targets, preview, no overwrite and idempotence');
