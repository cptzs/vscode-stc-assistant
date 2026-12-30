'use strict';
const reasons={
  wrong_model:'芯片型号与工程不符',
  open_error:'端口打开或配置失败',read_error:'串口读取失败',write_error:'串口发送失败',
  reset_failed:'等待外部复位释放失败',reset_config:'外部复位配置无效',reset_unexpected:'外部复位反馈异常',
  reset_pipe:'外部复位通信中断',reset_timeout:'等待外部复位释放超时',reset_ack:'外部复位释放未获确认',
  partial_frame:'握手回包不完整',invalid_frame:'握手回包无效',timeout:'握手超时',cancelled:'握手已取消'
};
function handshake(trace){
  const match=[...trace.matchAll(/STC_UART phase=0 result=(\w+)(?: rx=(\d+))?(?: wake=(\d+))?/g)].at(-1);
  if(!match||!Object.hasOwn(reasons,match[1]))return;
  const [,key,rx,wake]=match;
  const reason=reasons[key];
  const details=[];
  if(wake!==undefined)details.push('已发送 '+wake+' 次握手');
  if(rx!==undefined&&key==='partial_frame')details.push('已收到 '+rx+' 字节');
  const hint=key==='wrong_model'?'请核对芯片型号和所选串口。':
    key.startsWith('reset_')?'请核对复位配置和目标状态，确认复位已释放。':
    key==='partial_frame'?'请检查串口信号和供电是否稳定。':
    ['read_error','write_error','open_error'].includes(key)?'请核对串口是否仍在位、驱动状态及端口占用。':
    key==='cancelled'?'':'请确认目标板冷启动和所选的串口。';
  return {reason,message:reason+(details.length?'（'+details.join('，')+'）':'')+'，未擦除。'+hint};
}

// Only typed diagnostic tokens may leave the downloader. Never forward a
// complete native line: the same streams carry board IDs and reset messages.
const numeric=new Set(['t','round','pulse','wake_tx','wait_ms','status_chunk','buffered','wake','rx_ms','phase','attempt','ms',
  'pulses','rx','baud','expectedBaud','bits','stop','fParity','purge_rx','purge_tx','errors','queried']);
const flags=new Set(['line_check','parity_change','parity_reopen']);
const values={
  event:/^RESET_(?:WAIT|RELEASED|ALLOWED)$/,bsl:/^\d{1,2}\.\d{1,2}[A-Za-z]?$/,
  parity:/^(?:even|none|[0-4])$/,parity_retry:/^reopen$/,error:/^(?:\d{1,10}|state-mismatch|set-failed)$/,
  stage:/^(?:open(?:-get|-set|-verify|-purge)?|get|baud-(?:set|verify|purge)|parity-(?:get|set|verify)|purge|timeouts|read|write)$/,
  result:/^(?:ok|error|framing_only|no_reply|unexpected_data|parity_error|link_error)$/
};
function event(line){
  if(!line.startsWith('STC_UART ')||line.length>1024)return;
  const fields=Object.create(null),tokens=[];
  for(const token of line.slice(9).trim().split(/\s+/)){
    if(flags.has(token)){tokens.push(token);continue;}
    const i=token.indexOf('=');
    if(i<1)continue;
    const key=token.slice(0,i),value=token.slice(i+1);
    if(numeric.has(key)&&/^\d{1,15}$/.test(value))fields[key]=Number(value);
    else if(Object.hasOwn(values,key)&&(values[key].test(value)||key==='result'&&Object.hasOwn(reasons,value)))fields[key]=value;
    else continue;
    tokens.push(token);
  }
  if(tokens.length)return {fields,line:'STC_UART '+tokens.join(' ')};
}
function observe(log=()=>{},onEvent){
  let waitMs;
  let wakeCount=0,round=0,firstWakeMs=null,firstDataMs=null,statusChunks=0,statusBytes=0;
  let resetWaited=false,resetReleased=false,releaseMs=null,rxMs=null,bsl=null,seen=false;
  function accept(line){
    const e=event(line);
    if(!e)return;
    const f=e.fields;
    if(f.event==='RESET_WAIT')resetWaited=true;
    if(f.event==='RESET_RELEASED'){resetReleased=true;releaseMs=f.t??null;}
    if(f.wake_tx){
      if(!wakeCount){firstWakeMs=f.t??null;waitMs=f.wait_ms;}
      if(!f.round&&(f.wake_tx===1||!round))round++;
      wakeCount++;
    }
    if(f.round)round=Math.max(round,f.round);
    if(f.status_chunk){
      if(!statusChunks)firstDataMs=f.t??null;
      statusChunks++;statusBytes+=f.status_chunk;
    }
    if(f.rx_ms!==undefined){rxMs=f.rx_ms;bsl=f.bsl??null;}
    if(f.wake_tx||f.status_chunk||f.wake!==undefined||f.event)seen=true;
    log(e.line);
    onEvent?.(f);
  }
  // stdout arrives in arbitrary fragments, stderr can interrupt it between
  // bytes. Bound both partial lines even if the native output is malformed.
  function reader(){
    let tail='',overflow=false;
    return chunk=>{
      const parts=chunk.split('\n');
      for(let i=0;i<parts.length;i++){
        if(!overflow&&tail.length+parts[i].length<=1024)tail+=parts[i];
        else overflow=true;
        if(i<parts.length-1){
          if(!overflow)accept(tail);
          tail='';overflow=false;
        }
      }
    };
  }
  const push=reader();push.stderr=reader();
  const elapsed=(a,b)=>a===null||b===null||b<a?null:b-a;
  function finish(transcript){
    push('\n');push.stderr('\n');
    // Some callers return a transcript without sending live fragments.
    if(!seen&&typeof transcript==='string')push(transcript+'\n');
    if(!seen)return;
    return {wakeCount,round,...(waitMs!==undefined?{waitMs}:{}),firstWakeMs,firstDataMs,firstDataAfterWakeMs:elapsed(firstWakeMs,firstDataMs),
      statusChunks,statusBytes,rxMs,bsl,sawData:statusBytes>0||rxMs!==null,resetWaited,resetReleased,
      firstWakeAfterReleaseMs:elapsed(releaseMs,firstWakeMs)};
  }
  return {push,finish};
}
function preparing(part,port,sync){
  if(sync)return '等待外部复位释放，请勿手动复位。';
  return part==='STC8A8K64D4'?'正在准备 '+port+'，请先不要复位。':'等待 '+port+' 握手，请按板卡说明冷启动。';
}
// Only complete native events can change the prompt. Receiving bytes does
// not establish an identity and must never grant a reset or an erase.
function manualPrompt(port,update){
  let ready=false,received=false,reminded=false;
  return observe(undefined,f=>{
    if(!ready&&f.wake_tx===1&&f.round===1&&f.wait_ms===30){
      ready=true;
      update(port+' 已就绪，请按一次复位键并松开。复位脚作 I/O 时请冷启动。');
    }else if(ready&&!received&&f.status_chunk){
      received=true;
      update('收到串口数据，正在核对握手，请勿复位。');
    }else if(received&&!reminded&&f.wake_tx){
      reminded=true;
      update('尚未识别芯片。若还没复位，请按一次复位键并松开。');
    }
  }).push;
}
module.exports={handshake,observe,preparing,manualPrompt};
