'use strict';
// Shared by the extension host's overview, settings and all ISP commands.
// A rejected process creation must not cause an unbounded background retry.
const {EventEmitter}=require('node:events');
const events=new EventEmitter();
let paused=false, failure='';
const notice=()=>paused?'本机已开启“仅显示系统串口”。串口和 USB ISP 下载已暂停。':failure;
function setPaused(value){
  if(paused!==value){paused=value;events.emit('change');}
}
function onChange(fn){
  events.on('change',fn);
  return {dispose(){events.off('change',fn);}};
}
const unavailable=()=>Object.assign(new Error(notice()),{code:'STC_ISP_UNAVAILABLE'});
function fail(message){
  if(!failure){
    failure=message;
    events.emit('change');
  }
  return unavailable();
}
function failedStart(error){
  const code=String(error.code||'UNKNOWN');
  const label=/^[A-Z0-9_]{1,32}$/.test(code)?code:'UNKNOWN';
  // Node UNKNOWN alone cannot identify a Windows policy or the native error code.
  return fail('无法启动 newisp.exe（'+label+'）。已停止重试。请管理员核查应用程序控制记录及文件权限，处理后重新加载窗口。');
}
function check(){
  if(notice())throw unavailable();
}
module.exports={notice,check,setPaused,onChange,fail,failedStart};

