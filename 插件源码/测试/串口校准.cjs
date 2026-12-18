'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const f=require('../flash'),r=require('../download-report');
const phases=[],rest=[];
const ev=f.decodeEvents(s=>rest.push(s),(s,n)=>phases.push([n,s]));
for(const n of [5,7,9,11,13,15,25,35,90,100]){
  ev.push('STC_PROG');ev.push('RESS '+n+'\r\n');
}
ev.end();assert.deepEqual(phases.map(x=>x[0]),[5,7,9,11,13,15,25,35,90,100]);
assert.match(phases[1][1],/首轮/);assert.match(phases[2][1],/尚未擦除/);
assert.match(phases[3][1],/第二轮/);assert.match(phases[4][1],/切换/);
const none='STC_UART phase=1 attempt=2 result=no_reply ms=2801 pulses=58 rx=0';
assert.match(f.failure(1,none,false),/连续两次/);
assert.doesNotMatch(f.failure(1,none,true),/未擦除/);
assert.match(f.failure(1,none+'\nSTC_UART phase=1 attempt=2 result=ok\n[4/7]',true),/未自动重试/);
for(const issue of ['read_error','write_error','partial_frame','unexpected_data','invalid_frame']){
  assert.match(f.failure(1,none.replace('no_reply',issue),false),/未擦除/);
}
const header='[编译并下载]  X:\\private\\secret\n[0.2 s] 正在编译和链接 STC8A8K64D4\n串口  COM56\n[UID] ABCD\n';
const bad='\n[4.1 s] 编译并下载失败 · 校准\n';
const mixed=header+'[2/7] 校准\n[calibration] 第一轮无响应'+bad+
  header+none+bad+header+none.replace('no_reply','ok')+'\n[6.0 s] 下载完成  123 B\n'+
  header+'[4/7] 擦除'+bad+header+'[1.0 s] 已停止\n'+header;
const rows=r.parse(mixed);
assert.equal(rows.length,6);
const text=r.describe(rows);
assert.match(text,/首轮校准零应答  2/);assert.match(text,/擦除  1/);assert.match(text,/成功 1　失败 3　停止或未完成 2/);
assert(!/secret|private|COM56|ABCD/.test(text));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'stc-report-')),out=path.join(tmp,'logs','20261215T000000','window2','exthost','output_logging_20261215T000002');
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'1-STC助手.log'),mixed);fs.writeFileSync(path.join(out,'2-other.log'),mixed);
r.recent(path.join(path.dirname(out),'mcu-classroom.stc-classroom')).then(res=>{
 assert.deepEqual(res,rows.reverse());console.log('PASS split events, no replay after commit, legacy and new log classification, local-only aggregate');
}).catch(e=>{console.error(e);process.exitCode=1;});
