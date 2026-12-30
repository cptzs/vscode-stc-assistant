'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{spawn}=require('node:child_process');
const {sha}=require('./distribution');
const {checkHex}=require('./compiler');
const layout=require('./layout');
const hw=require('./hardware');
const isp=require('./isp-state');
const resetSync=require('./reset-sync');
const uart=require('./uart-diagnostics');
const {accessBlock}=require('./stc-interfaces');
const checksum='faab71d11e6f4d32a94aa7453cd9fe41ad20c8d906f7e3611703e12cd203ad7d';
const file='stc.download.json';
const defaults=target=>({target,method:'uart',port:'',baud:115200,usbPath:'',ircHz:0,eepromKiB:0,resetPin:'keep',swdKHz:600,swdMode:'diff',...(layout.supported(target)?{swdReserveKiB:0}:{})});
const storedMethods=target=>target==='STC8A8K64D4'?['uart']:['uart','usb','swd'];
const methods=target=>storedMethods(target).filter(m=>!accessBlock(target,m));
function assertAccessible(target,method,nextMode){
  const reason=accessBlock(target,method,nextMode);
  if(reason)throw Error(reason);
}
const names={uart:'串口 ISP',usb:'原生 USB HID',swd:'SWD 仿真器'};
async function read(dir,target){
  const cfg=path.join(dir,file);
  const st=await fs.lstat(cfg).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!st)return defaults(target);
  if(!st.isFile()||st.size>8192||st.nlink!==1)throw Error('下载参数文件异常。');
  const data=JSON.parse((await fs.readFile(cfg,'utf8')).replace(/^\uFEFF/,''));
  if(data?.target!==target)throw Error('下载设置与工程型号不同。请重新配置下载方式。');
  return {...defaults(target),...data};
}
function validate(c,t,allowMissingPort=false){
  assertAccessible(t,c.method);
  return validateStored(c,t,allowMissingPort);
}
// Offline metadata and existing projects can describe a suspended interface.
// Device operations and new settings must always go through validate().
function validateStored(c,t,allowMissingPort=false){
  if(!Object.hasOwn(require('./project').devices,t)||c.target!==t||!storedMethods(t).includes(c.method))throw Error('目标或下载接口不匹配。');
  if(Object.keys(c).some(k=>!Object.hasOwn(defaults(t),k)))throw Error('下载设置含未知字段。');
  if(typeof c.port!=='string'||!(c.port===''&&(allowMissingPort||c.method!=='uart'))&&!/^COM[1-9]\d{0,3}$/.test(c.port)||(!Number.isInteger(c.baud)||c.baud<1200||c.baud>3000000))
    throw Error('请在下载配置中指定 COM 口和写入波特率。');
  if((typeof c.usbPath!=='string'||c.usbPath&&!/^\\\\\?\\hid#vid_34bf&pid_1001[^\x00-\x1f"]{1,512}$/i.test(c.usbPath)))
    throw Error('请使用设备列表给出的 STC USB Writer 路径，单设备可留空。');
  hw.verify(c);hw.checkUsb(c);
  if(!layout.speeds.includes(c.swdKHz)||!['first','diff'].includes(c.swdMode))throw Error('SWD 速度或下载模式无效。');
  if(layout.supported(t)&&c.swdReserveKiB!==undefined){
    const p=layout.profile(t),n=c.swdReserveKiB*1024;
    if(!Number.isFinite(c.swdReserveKiB)||n<0||n>=p.rom||n%p.step)throw Error('SWD 额外保护范围应按 '+p.step/1024+' KiB 递增。');
  }
  if(c.method==='swd'&&hw.explicit(c))throw Error('SWD 只写程序区。修改主频、复位脚或 EEPROM 请选 ISP。');
  return c;
}
function preflight(hex,c,t){
  validate(c,t);checkHex(hex);
  if(c.method==='swd')return layout.image(hex,c).top;
  let base=0,top=0;
  const seen=new Set();
  for(const line of hex.trim().split(/\r?\n/)){
    const r=Buffer.from(line.slice(1),'hex'),type=r[3];
    if(type===2||type===4){
      if(r[0]!==2||r.readUInt16BE(1)!==0)throw Error('地址记录无效。');
      base=r.readUInt16BE(4)*(type===2?16:65536);
    }else if(type===0){
      const start=base+r.readUInt16BE(1);
      for(let i=0;i<r[0];i++){
        if(seen.has(start+i))throw Error('HEX 存在地址重叠。');
        seen.add(start+i);
      }
      top=Math.max(top,start+r[0]);
    }else if(![1,3,5].includes(type))throw Error('未知 HEX 记录。');
  }
  if(t==='STC32F12K54'&&top>55296)throw Error('HEX 超过 F12K54 程序区。');
  if(c.method!=='swd'){
    if(top>65536)throw Error('当前串口 / USB 下载器只接受低 64 KiB 地址范围内的 HEX，拒绝截断。');
    if(top>require('./project').devices[t].rom-c.eepromKiB*1024)throw Error('固件超过指定 EEPROM 分区后的程序区。');
  }
  return top;
}
// An ISP transaction may also configure the interface used on the next boot.
// Keep readable transports available for discovery, even when writes are blocked.
function writeBlock(target,method,nextMode){
  const paused=accessBlock(target,method,nextMode);
  if(paused)return paused;
  return target==='STC32G144K246'&&(method==='usb'||nextMode==='usb')?
    'G144 USB ISP 暂限读取。BSL 7.5U 曾在擦除后首块写入失败，现已在擦除前阻止下载和切入 USB 模式。':'';
}
const writableMethods=target=>methods(target).filter(method=>!writeBlock(target,method));
function assertWritable(target,method,nextMode){
  const reason=writeBlock(target,method,nextMode);
  if(reason)throw Error(reason);
}
function args(c,firmware){
  assertWritable(c.target,c.method);
  validate(c,c.target);
  if(c.method==='swd')throw Error('SWD 不经过 ISP。');
  const a=['burn',firmware];
  if(c.method==='uart')a.push('-s',String(c.baud),'-d',c.port);
  else{a.push('-h');if(c.usbPath)a.push('-d',c.usbPath);}
  if(c.ircHz)a.push('-freq',String(c.ircHz));
  if(c.eepromKiB)a.push('-eeprom',c.eepromKiB+'K');
  return a;
}
function decodeEvents(log,update,grant,resetRequest){
  let buf='',last=-1,fragment=false;
  function line(s){
    if(fragment){fragment=false;if(s)log(s);return;}
    if(resetRequest&&/^STC_RESET_REQUEST\r?\n$/.test(s)){resetRequest();return;}
    if(grant&&/^STC_CONFIRM_ERASE\r?\n$/.test(s)){grant();return;}
    const m=/^STC_PROGRESS (\d{1,3})$/.exec(s.trim());
    if(!m||+m[1]>100){if(s)log(s);return;}
    const value=Number(m[1]);
    if(value<=last)return;
    last=value;
    const uartStages={7:'首轮 IRC 校准 · 2400 bps',9:'首轮无应答，再校准一次 · 尚未擦除',11:'第二轮 IRC 校准 · 2400 bps',13:'校准完成，切换串口写入波特率'};
    const stage=uartStages[value]||(value===100?'选项已写入，正在结束会话':value>=90?'程序块已写入，正在设置芯片选项':value>=35?'擦除完成，正在写入程序':value>=25?'准备完成，正在擦除':value>=15?'握手完成，正在准备写入':'已连接，正在核对型号与参数');
    update(stage,value);
  }
  return {push(s){
    buf+=s;
    let i;
    while((i=buf.indexOf('\n'))>=0){line(buf.slice(0,i+1));buf=buf.slice(i+1);}
    if(buf.length>4096){log(buf);buf='';fragment=true;}
  },end(){line(buf);buf='';}};
}
// Decode a complete trace line from the downloader. Never use a message
// to repeat a burn. Only the read-only first sweep can retry inside the CLI.
function failure(code,trace,committed){
  if(!committed){
    const early=uart.handshake(trace);
    if(early)return early.message;
    const last=[...trace.matchAll(/STC_UART phase=([123]) (?:attempt=(\d) )?result=(\w+)/g)].at(-1);
    if(last&&last[3]!=='ok'){
      const at=last[1]==='1'?'首轮 IRC 校准':last[1]==='2'?'第二轮 IRC 校准':'切换写入速率';
      if(last[3]==='parity_error')
        return '主机串口在 2400 bps 下无法启用偶校验（重新打开端口后仍失败），未擦除。请更换 USB 转串口适配器或更新驱动，冷启动后验证原程序，勿直接重试写入。';
      const cause=({no_reply:last[2]==='2'?'连续两次未收到数据':'未收到数据',read_error:'串口读取失败',
        write_error:'串口发送失败',partial_frame:'回包不完整',unexpected_data:'开始前仍有串口数据',
        parity_error:'校验位切换失败',link_error:'握手速率或连接异常',invalid_frame:'回包方向、长度或校验异常'})[last[3]]||'通信异常';
      return at+cause+'（2400 bps），未擦除。已关闭串口，应用可能仍在 ISP。请先检查供电、共地和串口线，冷启动后验证原程序，勿直接重试写入。';
    }
    if(/IRC (measurement outside|target not bracketed)/.test(trace))return '实测 IRC 超出目标范围，未擦除。请核对主频及供电。';
    if(/MCU mismatch/.test(trace))return '芯片识别结果与工程不符，未擦除。请核对型号和端口。';
  }
  return '下载器返回 '+code+'。'+(committed?'已进入擦写阶段，未自动重试，请核对芯片状态。':'请查看详细日志。');
}
async function invoke(params,target,log=()=>{},cwd=__dirname,update=()=>{},reset='keep',init=''){
  const burn=params[0]==='burn',signal=update.signal;
  assertAccessible(target,params.includes('-h')?'usb':'uart',init);
  if(init&&(!burn||params.includes('-h')||!params.includes('-s')||!layout.supported(target)||typeof init!=='string'||!/^(uart|usb|swd[0-3])$/.test(init)))
    throw Error('修改下载模式需通过 STC32 串口 ISP 写入，目标模式必须三选一。');
  if(burn)assertWritable(target,params.includes('-h')?'usb':'uart',init);
  const sync=resetSync.configuration(process.env.MCU_ASSISTANT_RESET_PIPE,target,params);
  isp.check();
  const exe=path.join(__dirname,'newisp.exe');
  let bytes;
  try{bytes=await fs.readFile(exe);}
  catch{throw isp.fail('无法读取 newisp.exe，请核对插件文件和安全记录，处理后重新加载窗口。');}
  if(sha(bytes)!==checksum)throw isp.fail('独立下载器校验失败，请核对原始安装包。');
  isp.check();
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const env={SystemRoot:process.env.SystemRoot||'C:\\Windows',windir:process.env.windir||'C:\\Windows',
      STC_ASSISTANT_RESET:reset,STC_ASSISTANT_MCU:target||'',STC_ASSISTANT_EVENTS:'1'};
    if(burn)env.STC_ASSISTANT_ERASE_GATE='1';
    if(sync)env.STC_ASSISTANT_RESET_SYNC='1';
    if(init)env.STC_ASSISTANT_INTERFACE=init;
    if(params[0]==='list')env.STC_ASSISTANT_PORTS='1';
    let proc;
    try{proc=spawn(exe,params,{cwd,windowsHide:true,stdio:[burn||sync?'pipe':'ignore','pipe','pipe'],env});}
    catch(e){return reject(isp.failedStart(e));}
    let started=false;
    proc.once('spawn',()=>{started=true;});
    let stdout='',stderr='',committed=false,stopped=false,closed=false,problem;
    const finished=()=>closed||proc.exitCode!=null||proc.signalCode!=null;
    const pending=sync?new AbortController():undefined;
    let resetRequested=false,released=!sync;
    const stop=()=>{
      if(committed||stopped)return;
      pending?.abort();
      stopped=true;proc.stdin?.end();
      if(proc.exitCode===null)proc.kill();
    };
    const fail=e=>{problem??=e;stop();};
    const request=()=>{
      if(stopped||committed||finished())return;
      if(!sync||resetRequested)return fail(Error('收到非预期的复位请求，停止下载。'));
      resetRequested=true;
      resetSync.waitForRelease(sync,proc.pid,pending.signal).then(()=>{
        if(stopped||signal?.aborted||pending.signal.aborted||finished())return;
        released=true;
        // Keep burn stdin open. The native erase gate accepts a separate token only.
        proc.stdin.write('STC_RESET_RELEASED\n');
      }).catch(fail);
    };
    const grant=()=>{
      if(stopped||committed||!burn||finished())return;
      if(!released)return fail(Error('外部复位释放前拒绝擦除。'));
      if(signal?.aborted)return stop();
      // This is the only grant path. Never kill a process after sending the grant.
      update.protect?.();committed=true;
      proc.stdin.end('STC_ERASE_OK\n');
    };
    // stdout and stderr are independent pipes. A delayed wake line cannot
    // replace a later progress stage with a request for a manual reset.
    const port=params.includes('-d')?params[params.indexOf('-d')+1]:'';
    let prompt=!sync&&target==='STC8A8K64D4'&&(burn||params[0]==='detect')&&
      params.includes('-s')&&/^COM[1-9]\d{0,3}$/.test(port)?uart.manualPrompt(port,update):null;
    const events=decodeEvents(log.stderr||log,(text,n)=>{
      prompt=null;
      if(!stopped)update(text,n);
    },grant,request);
    signal?.addEventListener('abort',stop,{once:true});
    proc.stdin?.on('error',fail);
    for(const ch of [proc.stdout,proc.stderr]){
      if(!ch)continue;
      ch.setEncoding('utf8');ch.on('data',s=>{
        if(ch===proc.stderr)stderr=(stderr+s).slice(-100000);
        else stdout=(stdout+s).slice(-100000);
        try{
          if(ch===proc.stderr)events.push(s);
          else{
            log(s);
            if(prompt&&!stopped&&!committed&&!finished()&&!signal?.aborted)prompt(s);
          }
        }catch(e){fail(e);}
      });
    }
    proc.once('error',e=>{
      if(!started&&!stopped&&!committed&&!signal?.aborted){
        problem=isp.failedStart(e);
        signal?.removeEventListener('abort',stop);
        return reject(problem);
      }
      fail(e);
    });
    proc.once('close',code=>{
      closed=true;
      pending?.abort();
      const transcript=stdout+'\n'+stderr;
      signal?.removeEventListener('abort',stop);
      try{events.end();}catch(e){problem??=e;}
      if(!committed&&signal?.aborted)return reject(signal.reason);
      if(problem)return reject(problem);
      if(sync&&!released&&code===0)return reject(Error('下载器未完成外部复位同步。'));
      if(code!==0||burn&&!committed)return reject(Error(failure(code,transcript,committed)));
      if(committed)update.written?.();
      resolve(transcript);
    });
  });
}
async function local(base,c,hex,log,inspectOnly=false,update=()=>{},init=''){
  assertWritable(c.target,c.method,init);
  isp.check();
  update('检查 HEX 地址、校验和及容量');
  preflight(hex,c,c.target);
  const d=path.join(base,'firmware');
  await fs.mkdir(d,{recursive:true});
  const name=sha(hex)+'.hex';
  const dest=path.join(d,name);
  try{await fs.writeFile(dest,hex,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}
  if(sha(await fs.readFile(dest))!==sha(hex))throw Error('待下载副本校验失败。');
  await invoke(['inspect',name],c.target,log,d,update);
  if(inspectOnly)return args(c,name);
  const sync=process.env.MCU_ASSISTANT_RESET_PIPE!==undefined;
  update(c.method==='uart'?uart.preparing(c.target,c.port,sync):'等待 USB Writer 握手');
  const release=c.method==='uart'?await require('./serial-lock').acquire(c.port,'isp'):null;
  try{return await invoke([...args(c,name),'-output','normal'],c.target,log,d,update,c.resetPin||'keep',init);}
  finally{await release?.();}
}
function description(c){
  if(c.method==='swd')return '本机 Link1D HID  '+c.swdKHz+' kHz  '+(c.swdMode==='diff'?'差分':'首次完整')+'，重连读回，'+(layout.profile(c.target).low?'低地址':'尾部')+'额外保护 '+(c.swdReserveKiB||0)+' KiB';
  return (c.method==='uart'?'串口  '+(c.port||'待选择')+'  握手 2400 · 写入 '+c.baud+' bps':'USB HID  '+(c.usbPath||'唯一设备'))+
    '\n'+hw.options(c);
}
module.exports={accessBlock,assertAccessible,writeBlock,writableMethods,assertWritable,failure,decodeEvents,read,file,validate,validateStored,defaults,methods,names,preflight,description,args,invoke,local};
