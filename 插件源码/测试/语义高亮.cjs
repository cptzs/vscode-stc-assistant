'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const s=require('../semantic'),p=require('../project'),pkg=require('../package.json');
const load=Module._load;
Module._load=function(n,...args){return n==='vscode'?{}:load.call(this,n,...args);};
const intel=require('../intelligence');Module._load=load;
function paint(src,seed){
  const lines=src.split(/\r\n?|\n/),rows=[];
  let last=-1,end=0;
  s.analyze(s.scan(src),seed,(line,offset,len,kind,mods)=>{
    assert(line>last||line===last&&offset>=end,'overlapping tokens');
    last=line;end=offset+len;
    assert(Number.isInteger(kind)&&s.types[kind]&&offset>=0&&len>0&&end<=lines[line].length);
    rows.push([lines[line].slice(offset,end),s.types[kind]+(mods?'.'+s.modifiers[mods-1]:''),line,offset]);
  });
  return rows;
}
const get=(rows,n)=>rows.filter(r=>r[0]===n).map(r=>r[1]);
function same(rows,name,type,count){
 const values=get(rows,name);
 assert.equal(values.length,count,name+' '+values.join(','));
 assert(values.every(t=>t===type),name+' expected '+type+' got '+values.join(','));
}
const source=[
 '#include <STC8A8K64D4.H>',
 '#define lamp P32',
 '#define low 0',
 'uint8_t power = low, channel = 0;',
 'sbit indicator = P1 ^ 0;',
 'volatile bit ready;',
 'sfr16 COUNTER = 0x1234;',
 'void Tick(void) interrupt 1 using 2',
 '{ ET0=1; AUXR |= 0x80; power = !power; lamp = low; indicator = ready; COUNTER++; }',
 'void main(void) { Tick(); channel++; }'
].join('\r\n');
for(const [target,chip] of Object.entries(p.devices)){
  const base=process.argv.includes('--installed')?path.join(process.env.APPDATA,'Code','User','globalStorage','lidranger.stc-assistant'):path.join(__dirname,'..','offline');
  const file=path.join(base,'include',chip.header);
  const globals=new Map(intel.parse(fs.readFileSync(file,'utf8'),chip.header).map(x=>[x.name,x.type==='Constant'?'macro':'variable.global']));
  const rows=paint(source.replace('STC8A8K64D4.H',chip.header),globals);
  same(rows,'power','variable.global',3);same(rows,'channel','variable.global',2);
  same(rows,'low','macro',3);same(rows,'lamp','macro',2);
  for(const k of ['ET0','AUXR','P1','P32'])same(rows,k,'variable.global',1);
  for(const k of ['ready','COUNTER','indicator'])same(rows,k,'variable.global',2);
  same(rows,'Tick','function',2);same(rows,'uint8_t','type',1);
  for(const k of ['sbit','sfr16','using','interrupt','bit','void','STC8A8K64D4'])assert.deepEqual(get(rows,k),[]);
  console.log('PASS',target,rows.length);
}
const code=[
 '#define PUSH(x) do { \\',
 ' copy(x, status); } while (0)',
 'typedef unsigned char u8;',
 'enum Mode { PAUSE, PLAY=3 };',
 'typedef struct { u8 state; } State;',
 'extern void copy(u8 x, u8 y);',
 'static u8 status;',
 'static void task(u8 count, State *view){',
 '  u8 temp = count, vals[4]={1,2,3,4};',
 '  { u8 status = 1; view->state=status; }',
 '  PUSH(status); copy(temp, vals[0]);',
 '  for(u8 i=0;i<2;++i){ vals[i]=status; }',
 '  switch(view->state){case PLAY: break;default: break;}',
 '  if (count) goto restart;',
 '  restart: ++count;',
 '  /* 🌞 status() */ status = 0; // status',
 '  const char *msg="status PUSH(view) \\"count\\"";',
 '  /* task(count);',
 '     copy(status, temp); */',
 "  char letter = 'x';",
 '}',
 '#undef PUSH',
 'void next(void){status=1;}'
].join('\r\n');
const rows=paint(code);
same(rows,'PUSH','macro',3);same(rows,'count','parameter',4);same(rows,'view','parameter',3);
same(rows,'i','variable.local',4);same(rows,'temp','variable.local',2);
same(rows,'State','type',2);same(rows,'state','property',3);same(rows,'PLAY','enumMember',2);
same(rows,'restart','label',2);same(rows,'copy','function',3);
assert.deepEqual(get(rows,'status'),['variable.global','variable.local','variable.local','variable.global','variable.global','variable.global','variable.global']);
assert.equal(rows.find(r=>r[2]===15)[3],code.split('\r\n')[15].lastIndexOf('status ='));
assert(!rows.some(r=>['default','while','switch','u8x','char'].includes(r[0])));
assert(!rows.some(r=>r[2]===17||r[2]===18||r[2]===16&&r[0]!=='msg'));
const env=s.analyze(s.scan('#define ON 1\nextern int led;\nvoid blink(void);'));
const before=[...env];
const use=paint('void main(void){led=ON; blink();}\n#undef ON\n',env);
same(use,'ON','macro',2);same(use,'blink','function',1);same(use,'led','variable.global',1);
assert.deepEqual([...env],before,'document macros leaked into shared scope');
const fn=paint('void (*handler)(void); void call(void (*cb)(void)){cb();handler();}');
same(fn,'handler','variable.global',2);same(fn,'cb','parameter',2);
const interrupts=[
 '#define TIMER_VECTOR 1',
 'static void Tick(void)',
 '  INTERRUPT(TIMER_VECTOR) USING(2) { uint8_t x = 1; x++; }',
 'void Rx(void) INTERRUPT(4) STC_USING(1) { }',
 'STC_ISR(Legacy, 0) { }'
].join('\r\n');
for(const seed of [undefined,s.analyze(s.scan(require('../stc-compat').header))]){
  const painted=paint(interrupts,seed);
  for(const n of ['Tick','Rx','Legacy'])same(painted,n,'function',1);
  same(painted,'TIMER_VECTOR','macro',2);same(painted,'INTERRUPT','macro',2);
  same(painted,'USING','macro',1);same(painted,'STC_USING','macro',1);same(painted,'x','variable.local',2);
}
const aliases='SBIT(Led, P1, 0);\nSBIT_ADDR(Latch, 0x93);\nvolatile uint8_t xdata Buffer[4] AT(0x0100);\n'+
 'void Tick(void){Led = Latch; Buffer[0] = Led;}';
for(const seed of [undefined,s.analyze(s.scan(require('../stc-compat').header))]){
  for(const prefix of ['','STC_']){
    const painted=paint(aliases.replace(/\b(SBIT|SBIT_ADDR|AT)\(/g,prefix+'$1('),seed);
    for(const id of ['SBIT','SBIT_ADDR','AT'])same(painted,prefix+id,'macro',1);
    same(painted,'Led','variable.global',3);same(painted,'Latch','variable.global',2);same(painted,'Buffer','variable.global',2);
  }
}
same(paint('int AT(int x) { return x; }'),'AT','function',1);
const declared=[];
s.analyze(s.scan(interrupts),undefined,undefined,undefined,undefined,(t,k)=>{if(k==='function')declared.push(t.s);});
assert.deepEqual(declared,['Tick','Rx','Legacy']);
same(paint('void INTERRUPT(void) {}'),'INTERRUPT','function',1);
assert.equal(s.scan(code,{isCancellationRequested:true}),undefined);
for(const partial of ['/* led','char *s="unclosed','void f(int a,','} { #','int a = ;','x = 0xffUL;','sbit test = P1^','void f(){((((((('])paint(partial);
assert(pkg.contributes.semanticTokenScopes.every(x=>x.language==='stc-c'));
for(const k of s.types)assert(pkg.contributes.semanticTokenScopes[0].scopes[k].length);
assert.deepEqual(Object.keys(pkg.contributes.configurationDefaults),['[stc-c]']);
console.log('PASS C51/251 scopes, macro continuations, UTF-16, comments, literals, incomplete edits and theme mapping');
