'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const s=require('../semantic'),format=require('../stc-format');
const names=s.visibleAt('void init(uint8_t mode){ uint8_t red, green; if(mode){uint8_t inner;} ');
assert.equal(names.get('mode'),'parameter');
assert.equal(names.get('green'),'variable.local');
assert(!names.has('inner'));
assert.deepEqual(s.suggestions('greem',names.keys()),['green']);
assert.deepEqual(s.suggestions('grene',names.keys()),['green']);
assert.deepEqual(s.suggestions('gree',names.keys()),['green']);
assert.deepEqual(s.suggestions('gReEn',names.keys()),['green']);
assert.deepEqual(s.suggestions('XX',names.keys()),[]);
const before='void x(void) interrupt 0\r\n{\r\n  P7=1;\r\n}\r\n',after=before.replace('P7=1','P7 = 1');
const edit=format.minimalEdit(before,after);
assert.equal(before.slice(0,edit.start)+edit.text+before.slice(edit.end),after);
assert.throws(()=>format.minimalEdit(before,before.replace('P7','P0')),/非空白/);
assert.equal(format.minimalEdit(before,before),undefined);
const pkg=require('../package.json');
assert.equal(pkg.contributes.configurationDefaults['[stc-c]']['editor.defaultFormatter'],pkg.publisher+'.'+pkg.name);
async function run(){
  await assert.rejects(format.format('bad.exe',before),/本地/);
  await assert.rejects(format.format(process.execPath,before,{lines:[0,1]}),/范围/);
  if(process.argv[2]){
    const exe=path.resolve(process.argv[2]);
    assert(fs.statSync(exe).isFile());
    const sample='#include <STC8A8K64D4.H>\r\n#include <stdint.h>\r\nsbit LED=P1^0;\r\n'+before.replace('P7=1;','P7=1; // 中文字符');
    const result=await format.format(exe,sample);
    const formatted=sample.slice(0,result.start)+result.text+sample.slice(result.end);
    assert(formatted.includes('P7 = 1;')&&formatted.includes('interrupt 0')&&formatted.includes('// 中文字符'));
    assert(!/(?<!\r)\n/.test(formatted));
    assert.equal(await format.format(exe,formatted),undefined);
    const range=await format.format(exe,before,{lines:[3,3]});
    assert.equal(before.slice(0,range.start)+range.text+before.slice(range.end),after.replace('  P7','    P7'));
  }
  console.log('PASS STC C visible variables, typo repair and formatter guards');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
