'use strict';
const assert=require('node:assert/strict');
const {parse,addProject,describe,callAt}=require('../stc-hints');
const source=[
  '#include "ui.h"',
  '#define ALIAS P44 // 蜂鸣器',
  '#define NONE 0xFF // 无输入',
  '#define MASK (1U << 3)',
  '#define SUM 1 + 2',
  '#define TEXT "http://test" // 字符串',
  '#define FLAG(x) ((x) | MASK) // 函数宏',
  '#define MORE (MASK | \\',
  '    2) // 跨行',
  '#define LOOP OTHER',
  '#define OTHER LOOP',
  '// 按键状态',
  'typedef enum {',
  ' UP = 0, // 抬起',
  ' TAP, ///< 短按',
  ' HOLD, /**< 长按 */',
  ' CALC=2 * SUM, COPY=CALC+1, END,',
  ' BAD=EXTERNAL, LATER, START=7, NEXT',
  '} State;',
  '// 矩阵初始化',
  'void Init(void) {}',
  'State GetStatus(void) { return TAP; }',
  'void main(void) { Init(); }',
].join('\r\n');
const header=[
  '/** @brief 显示选项 */',
  'typedef enum { A, B=4 ///< 小数点',
  '} Place;',
  'uint8_t Show(int16_t number, Place dot);'
].join('\n');
const impl=[
  '/**',
  ' * @brief 显示数字',
  ' * @param[in] number 数字本身',
  ' * @param dot 小数点位置',
  ' * @return 显示结果',
  ' */',
  'uint8_t Show(int16_t number, Place dot) { return 1; }',
  'static void Hidden(void) {}',
  '#define NONE 999',
].join('\n');
const own={path:'main.c',content:source,dependencies:[{found:'ui.h'}]};
const head={path:'ui.h',content:header};
const def={path:'ui.c',content:impl};
const foreign={path:'other.h',content:'#define NONE 888\n#define UNRELATED 123'};
const cache=new Map();
function symbols(f){
  if(!cache.has(f))cache.set(f,parse(f.content,f.path).map(i=>Object.freeze(i)));
  return cache.get(f);
}
function test(files,expected=4){
  const m=new Map(parse('sbit P44=P4^4;','chip.h').map(x=>[x.name,x]));
  addProject(m,files,'main.c',symbols);
  const info=name=>describe(m.get(name),m);
  assert(!m.has('Hidden')&&!m.has('UNRELATED'));
  assert.equal(m.get('Show').source,'ui.h');
  assert.equal(m.get('Show').docs.params.dot,'小数点位置');
  assert.equal(m.get('Show').docs.params.number,'数字本身');
  assert.match(info('Show').documentation,/显示数字/);
  assert.match(info('Show').documentation,/显示结果/);
  assert.equal(info('Init').description,'矩阵初始化');
  assert.equal(info('GetStatus').detail,'State GetStatus(void)');
  assert.equal(info('State').description,'按键状态');
  assert.equal(info('B').description,'= '+expected+' · 小数点');
  assert.equal(info('TAP').description,'= 1 · 短按');
  assert.equal(info('HOLD').description,'= 2 · 长按');
  assert.equal(info('NONE').description,'= 0xFF · 无输入');
  assert.match(info('NONE').documentation,/255.*0xFF/);
  assert.equal(info('TEXT').detail,'#define TEXT "http://test"');
  assert.equal(info('FLAG').detail,'#define FLAG(x) ((x) | MASK)');
  assert.match(info('MORE').documentation,/跨行[\s\S]*10.*0xA/);
  assert.match(info('ALIAS').documentation,/寄存器定义.*P4\^4/);
  assert.doesNotMatch(info('ALIAS').documentation,/十进制/);
  assert.equal(info('LOOP').documentation,'');
  for(const [name,n] of [['UP',0],['CALC',4],['COPY',5],['END',6],['START',7],['NEXT',8]]){
    assert.equal(info(name).detail,'State '+name+' = '+n);
  }
  assert.equal(info('BAD').detail,'State BAD = EXTERNAL');
  assert.equal(info('LATER').detail,'State LATER');
  for(const file of files)for(const i of symbols(file))assert(file.content.startsWith(i.name,i.at),i.name);
}
test([def,head,foreign,own]);
test([own,head,def,foreign]);
test([own,{...head,content:header.replace('B=4','B=13')},def],13);
assert.equal(symbols(head).find(x=>x.name==='Show').docs,undefined);
assert.deepEqual(callAt('Show((int16_t)arr[foo(a, b)], '),{name:'Show',parameter:1});
assert.deepEqual(callAt('Show(\n"string, ", /* , */ '),{name:'Show',parameter:1});
assert.deepEqual(callAt('Show(Choose(a, b'),{name:'Choose',parameter:1});
assert.equal(callAt('Show(0, A);'),undefined);
assert(!parse('/* enum E { FAKE }; */\n// void Gone(void);\n','x.c').length);
const irqSource=[
  '/// @brief 定时器服务',
  '/// @note 每毫秒调用一次',
  'void Timer0_Isr(void) INTERRUPT(1)',
  '{ }',
  '/** @brief 本地串口中断 */',
  'static void',
  '  Rx(void)',
  '  INTERRUPT (UART_VECTOR)',
  '  USING(2) { }',
  'void Previous(void) INTERRUPT(3) STC_USING(1) { }',
  'void Spare(void) INTERRUPT(0x0A); // 备用中断',
  'STC_ISR(Legacy, 0) { }',
  'STC_ISR_USING(Older, 2, 0) { }',
  '/* void Hidden(void) INTERRUPT(3) { } */',
  'void Incomplete(void) INTERRUPT('
].join('\r\n');
const irqFile={path:'irq.c',content:irqSource},irq=new Map();
addProject(irq,[irqFile],'irq.c',symbols);
assert.deepEqual([...irq.keys()].sort(),['Legacy','Older','Previous','Rx','Spare','Timer0_Isr']);
for(const d of irq.values()){
  assert.equal(d.type,'Function');assert.equal(d.params,'(void)');
  assert(d.wrapper&&irqSource.startsWith(d.name,d.at));
  assert.equal(d.definition,d.name!=='Spare');
}
assert.equal(irq.get('Timer0_Isr').detail,'void Timer0_Isr(void) interrupt 1');
assert.match(describe(irq.get('Timer0_Isr'),irq).documentation,/定时器服务[\s\S]*每毫秒调用一次/);
assert.equal(irq.get('Previous').detail,'void Previous(void) interrupt 3 using 1');
assert.equal(irq.get('Rx').detail,'static void Rx(void) interrupt UART_VECTOR using 2');
assert.equal(irq.get('Rx').docs.text,'本地串口中断');
assert.equal(irq.get('Spare').docs.text,'备用中断');
assert.equal(irq.get('Older').detail,'void Older(void) interrupt 2 using 0');
const other=new Map();
addProject(other,[own,irqFile],'main.c',symbols);
assert(other.has('Timer0_Isr')&&!other.has('Rx'));
for(const prefix of ['','STC_']){
  const lines='\uFEFF'+prefix+'SBIT(Led, P1, 3); // 指示灯\n'+prefix+'SBIT_ADDR(Latch, 0x90);\n'+
    'volatile uint8_t xdata Buffer[4] '+prefix+'AT(0x0100); // 采样缓冲\nuint16_t xdata Flag '+prefix+'AT(ADDR);';
  const info=parse(lines,'bits.c');
  assert.deepEqual(info.map(i=>i.name),['Led','Latch','Buffer','Flag']);
  assert.equal(info[0].docs.text,'指示灯');assert.equal(info[1].detail,'sbit Latch = 0x90;');
  assert.equal(info[2].docs.text,'采样缓冲');
  assert.equal(info[2].detail,'volatile uint8_t xdata Buffer[4] _at_ 0x0100');
  assert.equal(info[3].detail,'uint16_t xdata Flag _at_ ADDR');
  for(const i of info)assert(i.wrapper&&lines.startsWith(i.name,i.at));
}
console.log('PASS STC C hints, cross-file docs, macro expansion, enum values, dirty buffers, signatures and offsets');
