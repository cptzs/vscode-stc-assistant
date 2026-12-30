'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const f=require('../flash'),r=require('../download-report');
const diagnostics=require('../uart-diagnostics');
const outbox=[];
const trace=diagnostics.observe(s=>outbox.push(s));
trace.push('private STATUS UID=F7F4CDEF901234\nSTC_UAR');
trace.push.stderr('STC_UART t=8 line_check stage=open-verify parity=0 fParity=0 result=ok\n');
trace.push('T event=RESET_WAIT t=10 round=1 pipe=secret\r');
assert.equal(outbox.length,1);
trace.push('\nSTC_UART event=RESET_RELEASED t=160 round=1 nonce=private\nSTC_UART t=162 wake_tx=1 round=1\n');
assert.equal(outbox.length,4);
trace.push('STC_UART t=352 wake_tx=2 round=1\nSTC_UART t=361 status_chunk=1 buffered=0 round=1\n');
trace.push('STC_UART t=462 status_chunk=29 buffered=1 round=1\nSTC_UART wake=2 rx_ms=101 t=462 round=1 bsl=7.4U\n');
trace.push('STC_UART t=511 uid=F7F4CDEF901234 ticket=secret result=SHOULD_NOT_LEAK\nSTC_CONFIRM_ERASE\nSTC_STATUS_V1 1 2 3 4\n');
const summary=trace.finish();
assert.deepEqual(summary,{wakeCount:2,round:1,firstWakeMs:162,firstDataMs:361,firstDataAfterWakeMs:199,
  statusChunks:2,statusBytes:30,rxMs:101,bsl:'7.4U',sawData:true,resetWaited:true,resetReleased:true,firstWakeAfterReleaseMs:2});
assert(outbox.every(s=>s.startsWith('STC_UART ')&&!/[\r\n]/.test(s)));
assert.doesNotMatch(outbox.join(' '),/secret|private|nonce|ticket|uid|F7F4|LEAK|ERASE|STATUS_V1/i);
assert.equal(diagnostics.observe().finish('STC_UART t=100 wake_tx=1 round=1 wait_ms=30').waitMs,30);
assert.match(diagnostics.preparing('STC8A8K64D4','COM3',false),/请先不要复位/);
assert.match(diagnostics.preparing('STC8A8K64D4','COM3',true),/外部复位释放/);
assert.match(diagnostics.preparing('STC32G12K128','COM10',false),/冷启动/);
const zero=diagnostics.observe().finish('STC_UART t=9 wake_tx=1\nSTC_UART t=20 status_chunk=30 buffered=0\nSTC_UART wake=1 rx_ms=0 bsl=7.4');
assert.equal(zero.rxMs,0);assert(zero.sawData);assert.equal(zero.bsl,'7.4');assert.equal(zero.firstWakeAfterReleaseMs,null);
const old=diagnostics.observe().finish('STC_UART t=10 wake_tx=1\nSTC_UART t=20 wake_tx=2\nSTC_UART t=30 wake_tx=1\n');
assert.equal(old.round,2);assert.equal(old.wakeCount,3);assert(!old.sawData);assert.equal(old.firstDataAfterWakeMs,null);
assert.equal(diagnostics.observe().finish('STC_UART t=5999 purge_rx=12\n'),undefined);
// Replay the three dev.42 rounds. Its old RESET_ALLOWED notification proves
// neither execution nor release of an external pulse.
const recorded=fs.readFileSync(path.resolve(__dirname,'../../docs/3.0.0/实板验收/dev.42-STC8握手.txt'),'utf8');
const replay=diagnostics.observe();
for(let i=0;i<recorded.length;i+=37)replay.push(recorded.slice(i,i+37));
const previous=replay.finish();
assert.equal(previous.wakeCount,474);assert.equal(previous.round,3);
assert(!previous.sawData&&!previous.resetReleased&&!previous.resetWaited);
assert.equal(previous.firstWakeAfterReleaseMs,null);
assert.match(f.failure(1,'STC_UART phase=0 result=wrong_model rx=30 wake=1 t=110 round=1',false),/型号与工程不符/);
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
const parity=f.failure(1,'STC_UART phase=1 attempt=1 result=parity_error',false);
assert.match(parity,/偶校验/);assert.match(parity,/重新打开端口后仍失败/);
assert.match(parity,/未擦除/);assert.doesNotMatch(parity,/共地/);
const header='[编译并下载]  X:\\private\\secret\n[0.2 s] 正在编译和链接 STC8A8K64D4\n串口  COM56\n[UID] ABCD\n';
const bad='\n[4.1 s] 编译并下载失败 · 校准\n';
for(const [status,label] of [
  ['read_error rx=0 wake=22','串口读取失败（已发送 22 次握手）'],
  ['partial_frame rx=27 wake=33','握手回包不完整（已发送 33 次握手，已收到 27 字节）'],
  ['write_error','串口发送失败'],['open_error','端口打开或配置失败'],['timeout','握手超时'],
  ['cancelled','握手已取消'],['invalid_frame','握手回包无效'],
  ['reset_failed','等待外部复位释放失败'],['reset_config','外部复位配置无效'],['reset_unexpected','外部复位反馈异常'],
  ['reset_pipe','外部复位通信中断'],['reset_timeout','等待外部复位释放超时'],['reset_ack','外部复位释放未获确认']
]){
  const line='STC_UART phase=0 result='+status;
  assert(f.failure(1,line,false).startsWith(label));
  assert.match(f.failure(1,line,false),/未擦除/);
  assert.doesNotMatch(f.failure(1,line,true),/未擦除/);
  assert.equal(r.parse(header+line+bad)[0].reason,label.split('（')[0]);
}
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
r.recent(path.join(path.dirname(out),'lidranger.stc-assistant')).then(async res=>{
 assert.deepEqual(res,rows.reverse());
 fs.renameSync(path.join(out,'1-STC助手.log'),path.join(out,'3-单片机开发助手.log'));
 assert.deepEqual(await r.recent(path.join(path.dirname(out),'lidranger.stc-assistant')),rows);
 console.log('PASS split events, no replay after commit, legacy and new log classification, local-only aggregate');
}).catch(e=>{console.error(e);process.exitCode=1;});
