'use strict';
const assert=require('node:assert/strict');
const {evaluate}=require('../stc-constant');
const values=new Map([['BIT',4n],['MASK',0xFFn],['NEG',-1n],['BIG',0x100000000n],['INVALID',1]]);
const resolve=name=>values.get(name);
const cases=[
  ['0',0n],['00017',15n],['0b1010',10n],['0B1100U',12n],['0Xff',255n],
  ['0777l',511n],['65535u',65535n],['0xDEADBEEFUL',3735928559n],['4294967295lu',4294967295n],
  ["'A'",65n],["' '",32n],["'\\0'",0n],["'\\r'",13n],["'\\t'",9n],["'\\n'",10n],
  ["'\\x41'",65n],["'\\101'",65n],["'\\''",39n],["'\\\\'",92n],["'/' + '*'",89n],
  ['1+2*3',7n],['1<<2+1',8n],['7-3-2',2n],['8/2/2',2n],['-7 / +3',-2n],['-7%3',-1n],
  ['(1U << BIT) | 3',19n],['(BIT + 1) * 4',20n],['NEG + 2',1n],['MASK & 0xF0',240n],
  ['1 | 3 ^ 7 & 2',1n],['1U<<15',32768n],['1UL << 31',2147483648n],
  ['~0U',65535n],['~0UL',4294967295n],['~0',-1n],['!!2',1n],
  ['0xFFFF + 1L',65536n],['-32767-1',-32768n],['-2147483647L-1',-2147483648n],
  ['0xFFFFU >> 8',255n],[' (2 /* bit */ + 3) << 2 // offset',20n],
];
const rejected=[
  undefined,null,1n,'',' ','()','(1','(1))','2 3','123abc','1e5','0.5','09','0x','0b102',
  '1uu','1ll','1ulL','1++2','--1','1--3','1/0','0%0','1&&2','1||2','1<<-1','1<<15',
  '1U<<16','1UL<<32','1<<4294967295UL','(-1)<<1','(-2)>>1','32767+1','65535u+1',
  '2147483647L+1','0xffffffffUL+1','0x100000000','-1u','(-32767-1)/-1','(-32767-1)%-1',
  'NEG + 2U','~MASK','MASK<<16','UNKNOWN + 1','BIG','INVALID','sizeof(char)','(uint8_t)0',
  "''","'AB'","'中'","'\\xFF'","'\\377'","'\\q'",'/* more','1;2','process.exit(0)','fn()',
  '1+'.repeat(100)+'1','('.repeat(40)+'0'+')'.repeat(40),' '.repeat(2048)+'1'
];
for(const [s,want] of cases)assert.equal(evaluate(s,resolve),want,s);
for(const s of rejected)assert.equal(evaluate(s,resolve),undefined,String(s));
assert.equal(evaluate('SYMBOL'),undefined);
assert.equal(evaluate('COUNT + COUNT',()=>evaluate('3+5')),16n);
console.log('PASS STC integer constants: '+cases.length+' expressions, '+rejected.length+' rejected, symbolic resolution');
