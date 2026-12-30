'use strict';
const assert=require('node:assert/strict');
const {uartOptions:options,uartTiming:timing,generate}=require('../generator');
const A='STC8A8K64D4',F='STC32F12K54',G='STC32G12K128',X='STC32G144K246';
const run=(target,fields={},full=true)=>generate({tab:'uart',target,full,hz:45000000,
 uart:{id:1,pin:0,irq:true,priority:0,source:2,baud:230400,clock:0,...fields}});
let r=run(A);
assert.equal(r.calc.load,0xffcf);
assert.equal(r.calc.clk,1);
assert.equal(r.calc.count,49);
assert(Math.abs(r.calc.actual-229591.837)<0.001);
assert(Math.abs(r.calc.error+0.350765)<0.000001);
assert.match(r.code,/^void UART1_Isr\(void\) INTERRUPT\(4\)$/m);
assert.match(r.code,/#include "stc_compat\.h"/);
assert.match(r.code,/UART1_SendByte\(UART1_ReadByte\(\)\)/);
assert.match(r.code,/UART1_Overflow = 1/);
assert.equal(r.call,'UART1_Init();');
assert.deepEqual(r.stats.map(a=>a[1]),['0xFFCF','229591.837','-0.350765%']);
assert.equal(timing(11059200,115200,0).load,0xffe8);
assert.equal(timing(11059200,115200,0).error,0);
assert.equal(timing(6000000,1050000,0).count,2); // closer baud despite the larger tick difference
assert.equal(timing(45000000,100,0).clk,12);
assert.equal(timing(45000000,100,0).count,9375);
assert.equal(timing(26214400,100,1).load,0);
assert.equal(timing(24000000,6000000,0).load,65535);
for(const a of [[45000000,1,0],[45000000,100,1],[24000000,500001,12],[24000000,0,0],
 [24000000,-1,0],[24000000,9600.1,0],[24000000,9600,2],[0,9600,0]])assert.throws(()=>timing(...a));
assert(run(A,{baud:3600000}).warn.some(w=>w.includes('超过 2%')));
for(const model of [A,F,G,X]){
 const max=model===X?8:4;
 assert.equal(options(model,1).ids.length,max);
 assert.deepEqual(options(model,1).sources,[2,1]);
 assert.deepEqual(options(model,2).sources,[2]);
 assert.throws(()=>options(model,max+1));
 assert.throws(()=>run(model,{id:2,source:1}));
 assert.throws(()=>run(model,{priority:4}));
 assert.throws(()=>run(model,{pin:4}));
 const two=run(model,{id:2,pin:1,irq:false},false);
 assert.equal(two.calc.tx,model===A?'P4.2':'P4.7');
 assert.doesNotMatch(two.code,/interrupt |EA = 1|void main|_TxBusy|ReadByte|SendByte|#include/);
 if(model===A)assert.match(two.code,/S2CON = 0x10/);
 else assert.match(two.code,/S2CFG = 0x01/);
 for(let id=3;id<=max;id++)assert.deepEqual(options(model,id).sources,[id,2]);
}
assert.match(run(F,{id:3,source:2}).code,/S3CON = 0x10/);
assert.match(run(G,{id:4,source:4}).code,/S4CON = 0x50/);
const pb=run(X,{id:3,pin:3});
assert.equal(pb.calc.rx,'PB.6');
assert.match(pb.code,/P_SWX1 \|= 0x40/);
assert.match(pb.code,/S3CFG = 0x00/);
assert.throws(()=>run(X,{id:4,pin:3}));
assert.match(run(X,{id:7,priority:3,source:7}).code,/S7INTR \|= 0x30/);
assert.match(run(X,{id:8,source:8}).code,/^void UART8_Isr\(void\) INTERRUPT\(105\)$/m);
const html=require('../generator-panel').html(),monitor=require('../serial-panel').html();
assert.doesNotMatch(html,/data-(?:baud|time|delay)=|id="(?:preset|delayPreset|baudQuick)"|<input id="uartBaud"/);
const list=html.match(/<select id="uartBaud"[^>]*>(.*?)<\/select>/s)[1];
const values=s=>[...s.matchAll(/<option value="(\d+)"/g)].map(m=>Number(m[1]));
const speeds=values(list);
assert.deepEqual(speeds,[4800,9600,19200,38400,57600,115200,230400,460800,921600]);
assert.match(list,/<option value="230400" selected>/);
const host=monitor.match(/<select id="baud"[^>]*>(.*?)<\/select>/s)[1];
assert.deepEqual(values(host),speeds);
assert.match(host,/<option value="115200" selected>/);
assert.doesNotMatch(monitor,/<input[^>]+id="baud"|id="speeds"|自定义波特率/);
const serial=require('../serial');
const config=baud=>({port:'COM3',baud,bits:8,parity:'None',stop:'One'});
for(const baud of speeds)assert.equal(serial.validate(config(baud)).baud,baud);
for(const baud of [0,'9600',2400,7200,14400,28800,76800,123456,128000,153600,250000,256000,307200,500000,768000,921601,1000000,3000000])assert.throws(()=>serial.validate(config(baud)));
assert(require('../serial-worker').includes('$baud -notin @('+speeds.join(',')+')'));
for(const model of [A,F,G,X])for(const baud of speeds){
  const r=run(model,{baud});
  assert.equal(r.calc.actual,45000000/(4*r.calc.clk*(65536-r.calc.load)));
  assert(r.code.includes(' '+baud+' bps'));
}
for(const id of ['time','wait'])assert(html.includes('<input id="'+id+'"'));
for(const id of ['unit','waitUnit'])assert(new RegExp('<select [^>]*id="'+id+'"').test(html));
console.log('PASS 9 rates on 4 models, fixed serial monitor list and validation, duration controls');
console.log('PASS UART clock, signed error, reload bounds, routes, generators, priorities and modes');
