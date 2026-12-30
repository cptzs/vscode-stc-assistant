'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),readline=require('node:readline');
const {spawn}=require('node:child_process');
const {sha}=require('./distribution'),flash=require('./flash');
const {image,checkRange,device,profile,supported:hasLayout,base,addr,unit}=require('./layout');
const supported=target=>hasLayout(target)&&!flash.accessBlock(target,'swd');
const reasons={
  'wrong-model':'实测型号与工程不符或两次身份读数不一致',
  'partition-over-reset':'实读分区超出可用范围，已停止', 'target-changed':'擦除前芯片身份或分区发生变化', 'out-of-code':'地址不在可访问的程序区',
  'bad-limit':'无法确认程序区边界','reset-pc':'目标未停在复位入口',
  'unknown-timing':'未匹配安全写入时序，禁止擦写',
  'clock-changed':'时钟寄存器与初读不一致，已停止',
  'clock-speed':'临时时钟验证需在 100 kHz 下连接，请调整 SWD 速度',
  'calibration-changed':'出厂时钟校准值变化，已停止',
  'clock-readback':'临时时钟读回不一致，已停止',
  'changed-before-erase':'擦除前两次扇区读数不一致，已中止',
  'not-blank':'扇区擦除后空白检查失败','write-check-failed':'写入分块读回不符',
  'verify-failed':'整扇区读回不符','no-link1d':'未发现 Link1D',
  'link-busy':'Link1D 正在使用中，请结束其他调试会话',
  'register-restore-failed':'临时寄存器未能恢复，请检查供电及连线',
  'multiple-link1d':'请只连接一个 Link1D','timeout':'设备超时，请检查供电及接线'
};
// One command is in flight. The helper also takes an OS mutex for the whole session.
async function open(c,write=false){
  const target=c.target;
  flash.assertAccessible(target,'swd');
  if(!supported(target)||c.method!=='swd')throw Error('必须使用受支持的 STC32 和 Link1D SWD。');
  flash.validate(c,target);
  const exe=path.join(__dirname,'Link1D.exe');
  if(sha(await fs.readFile(exe))!==require('./link').expected)throw Error('Link1D 程序摘要不符。');
  const p=spawn(exe,[write?'--program':'--debug',String(c.swdKHz),target],
    {cwd:__dirname,windowsHide:true,shell:false,stdio:['pipe','pipe','ignore']});
  let pending,failed,seen=false,closing=false;
  const done=new Promise(resolve=>p.once('close',resolve));
  function fail(msg){
    if(!failed)failed=Object.assign(Error('Link1D · ['+msg+'] '+(require('./link').names[msg]||reasons[msg]||'连接异常')),{reason:msg});
    if(pending){const a=pending;pending=null;clearTimeout(a.timer);a.reject(failed);}
    if(!p.stdin.writableEnded)p.stdin.end();
  }
  p.on('error',e=>fail(e.message));p.stdin.on('error',e=>fail(e.message));
  p.once('close',()=>{if(!closing||pending)fail('连接提前关闭');});
  readline.createInterface({input:p.stdout}).on('line',line=>{
    let r;try{r=JSON.parse(line);}catch{return fail('响应格式异常');}
    if(r.event==='error')return fail(r.reason);
    if(r.event==='link'&&!seen&&r.id==='34BF:1005'&&r.input===65&&r.output===65){seen=true;return;}
    if(!seen||!pending||pending.type!==r.event)return fail('响应顺序错误');
    const a=pending;pending=null;clearTimeout(a.timer);a.resolve(r);
  });
  function ask(cmd,type='state'){
    if(failed)return Promise.reject(failed);
    if(pending)return Promise.reject(Error('Link1D 同时只接受一个请求。'));
    return new Promise((resolve,reject)=>{
      pending={type,resolve,reject,timer:setTimeout(()=>fail('timeout'),20000)};
      if(cmd)p.stdin.write(cmd+'\n');
    });
  }
  async function end(){
    if(closing)return;
    closing=true;
    try{if(!failed)await ask('end','closed');}
    finally{p.stdin.end();const rc=await done;if(rc&&!failed)throw Error('Link1D 断开异常。');}
  }
  try{
    const info=await ask(null,'ready');
    device(target,info,c.swdKHz);
    async function bytes(cmd,n){
      const r=await ask(cmd,'data');
      if(typeof r.hex!=='string'||r.hex.length!==n*2||!/^[0-9a-f]+$/.test(r.hex))throw Error('读回格式异常。');
      return Buffer.from(r.hex,'hex');
    }
    return {info,target,requestedKHz:c.swdKHz,ask,end,read:k=>bytes('read '+k,unit),ram:(a,n=1)=>bytes('ram '+a+' '+n,n),
      xram:(a,n=1)=>bytes("xram "+a+" "+n,n),sfr:a=>bytes("sfr "+a,1),
      put:async(k,b,d)=>ask('put '+k+' '+b.toString('hex')+' '+d.toString('hex'),'written')};
  }catch(e){await end().catch(()=>{});throw e;}
}
function merge(part,b){
  const d=Buffer.from(b);
  for(const [i,x] of part)d[i]=x;
  return d;
}
// The requested speed belongs to each opened session, not to the HEX.
function sessionRange(link,im){
  return checkRange(link.info,{...im,khz:link.requestedKHz??im.khz});
}
async function compare(link,im,step){
  sessionRange(link,im);
  for(const [k,part] of im.pages){
    step?.check?.();
    const data=await link.read(k);
    step?.check?.();
    if(!merge(part,data).equals(data))throw Object.assign(Error('实板程序与本次编译不一致，扇区 '+addr(k)+'。'),{code:'STC_FIRMWARE_MISMATCH'});
  }
}

// Retry a failed initial handshake only after the previous process has closed.
// The retry cannot execute a put, repeat an erase or relax any identity checks.
async function connect(c,write,step,log,attach=module.exports.open){
  flash.assertAccessible(c.target,'swd');
  try{return await attach(c,write);}
  catch(e){
    if(e.reason!=='handshake'&&e.reason!=='timeout')throw e;
    step.check?.();
    const khz=Math.max(...[100,300,600,1000].filter(k=>k<c.swdKHz),100);
    const note=(write?'写入前':'读取前')+' '+c.swdKHz+' kHz ['+e.reason+']，仅重试连接一次 · '+khz+' kHz';
    log(note);step(note);
    await new Promise(resolve=>setTimeout(resolve,250));step.check?.();
    try{return await attach({...c,swdKHz:khz},write);}
    catch(again){again.message=note+'。'+again.message;throw again;}
  }
}
async function program(c,hex,step=()=>{},log=()=>{},ideBytes=0,expected){
  let stage='检查固件',attempted=false;
  const progress=Object.assign((s,n)=>{stage=s;step(s,n);},step);
  progress.protect=()=>{step.protect?.();attempted=true;};
  try{return await transfer(c,hex,progress,log,ideBytes,expected);}
  catch(e){
    if(e.code!=='MCU_STOP'){
      e.stage=stage;
      e.message=(attempted?'已开始写入，请核对校验结果。':'本次未擦写。')+e.message;
    }
    throw e;
  }
}
async function transfer(c,hex,step,log,ideBytes,expected,recheck){
  flash.assertAccessible(c.target,'swd');
  const im=image(hex,c,ideBytes);
  step('Link1D 双读芯片 ID 和程序区边界',3);
  const first=await connect(c,true,step,log),info=first.info;
  const planned=[],summary={id:info.id,khz:info.khz,limit:info.limit,timing:info.timing,
    bytes:im.bytes,digest:im.digest,verified:0,written:0,skipped:0,sectors:[]};
  try{
    if(expected&&(expected.uid!==info.uid||expected.limit!==info.limit))throw Error("芯片或分区已变化，取消下载。");
    if(recheck&&['uid','limit','partition','clkSel','clkDiv','ircBand','irTrim','temporaryMHz','temporaryTrim'].some(k=>recheck.info[k]!==info[k]))
      throw Error('切换 SWD 速度后芯片、分区或时钟已变化，取消下载。');
    const bnd=sessionRange(first,im);
    log(info.id+' · 可访问程序区 '+addr(bnd.begin)+' 至 '+addr(bnd.end-1)+'。不改 EEPROM、IRC 或复位选项。');
    for(const [k,part] of im.pages){
      step('双读扇区 '+addr(k)+' · '+(planned.length+1)+' / '+im.pages.length);
      const b=await first.read(k),d=merge(part,b);
      if(!(await first.read(k)).equals(b))throw Error('预读不稳定，未擦除。');
      if(recheck&&!recheck.pages.get(k)?.equals(b))throw Error('切换 SWD 速度后页内容已变化，取消下载。');
      if(expected?.baseline){
        const offset=k-expected.begin;
        if(!Number.isInteger(offset)||offset<0||offset+unit>expected.baseline.length||!expected.baseline.subarray(offset,offset+unit).equals(b))
          throw Error('当前程序与恢复基线不符，未执行擦写。');
      }
      planned.push({k,b,d,skip:c.swdMode==='diff'&&b.equals(d)});
    }
    if(planned.some(p=>!p.skip)&&!info.timing){
      step('核对芯片时钟与 Flash 写入时序',6);
      const mhz=info.temporaryMHz;
      if(!mhz||c.target!=='STC32G12K128'){
        const hexByte=v=>Number.isInteger(v)?'0x'+v.toString(16).padStart(2,'0').toUpperCase():'?';
        throw Object.assign(Error('[unknown-timing] '+reasons['unknown-timing']+'。CLKSEL='+hexByte(info.clkSel)+
          ' CLKDIV='+hexByte(info.clkDiv)+' IRCBAND='+hexByte(info.ircBand)+' IRTRIM='+hexByte(info.irTrim)),{reason:'unknown-timing'});
      }
      if(info.khz!==100){
        if(mhz!==35||recheck||c.swdKHz===100)throw Object.assign(Error('[clock-speed] '+reasons['clock-speed']),{reason:'clock-speed'});
        await first.end();step.check?.();
        log('临时 '+mhz+' MHz 档将以 100 kHz SWD 重新连接并核对芯片及原始页，工程设置不变。');
        return transfer({...c,swdKHz:100},hex,step,log,ideBytes,expected,{info,pages:new Map(planned.map(p=>[p.k,p.b]))});
      }
      step.check?.();
      step('验证 G12 出厂 '+mhz+' MHz 临时时钟及恢复，尚未擦写',7);
      const test=await first.ask('clock '+info.uid+' '+info.limit,'clock-checked');
      if(test.uid!==info.uid||test.limit!==info.limit||test.restored!==true||test.flashWritten!==false||
         test.temporary?.iapTps!==mhz||test.temporary.irTrim!==info.temporaryTrim||
         test.temporary.ircBand!==(mhz===35?info.ircBand:((info.ircBand&0xfc)|2))||
         (mhz===35&&test.temporary.vrTrim!==test.original?.vrTrim)||
         test.original?.clkSel!==info.clkSel||test.original?.clkDiv!==info.clkDiv||test.original?.fine!==0||
         test.original?.ircBand!==info.ircBand||test.original?.irTrim!==info.irTrim)
        throw Error('临时时钟恢复结果未通过核对，已停止。');
      summary.clockCheck=test;
      log('临时时钟切换及恢复读回一致，写入时按扇区切换，保留原硬件选项。');
      step.check?.();
    }
    // Keep the reset vector intact until all other affected sectors are verified.
    for(const [j,{k,b,d,skip}] of [...planned].reverse().entries()){
      const a=addr(k);
      step((skip?'内容相同，复核 ':'擦除、写入并读回 ')+a,8+Math.floor(j*64/planned.length));
      if(!skip){
        // Keep the whole image, including the reset vector, consistent once erasing starts.
        if(!summary.written)step.protect?.();
        try{await first.put(k,b,d);}
        catch(e){e.message=a+' 写入中断，可能需要重新烧录。'+e.message;throw e;}
        summary.written++;
      }else summary.skipped++;
      if(!(await first.read(k)).equals(d))throw Error(a+' 整扇区读回失败。');
      summary.sectors.push({address:a,written:!skip,size:unit,sha256:sha(d)});
    }
  }finally{await first.end();}
  step('重新连接，独立读取并逐字节比较',75);
  const second=await connect({...c,swdKHz:info.khz},false,step,log);
  try{
    summary.verifyKHz=second.info.khz;
    sessionRange(second,im);
    if(second.info.limit!==info.limit||second.info.uid!==info.uid)throw Error('重新连接后芯片身份或分区发生变化。');
    for(const [j,{k,d}] of planned.entries()){
      step('重连校验 '+addr(k),75+Math.floor(j*23/planned.length));
      const actual=await second.read(k);
      if(!actual.equals(d))throw Error(addr(k)+' 重连校验失败。');
      summary.verified+=actual.length;
      log(addr(k)+'  512 / 512 B  SHA-256 '+sha(actual));
    }
    step.check?.();
    const run=await second.ask('go');
    if(!run.running)throw Error('Flash 已校验，但 CPU 未报告运行。');
    summary.running=true;
  }finally{await second.end();}
  step('校验通过，CPU 已运行，Link1D 已断开',100);
  log('实写 '+summary.written+' 扇区，跳过 '+summary.skipped+' 扇区，重连校验 '+summary.verified+' B。');
  if(summary.written)step.written?.();
  return summary;
}
// Non-persistent view at SWD entry. No clock-rate inference from an SWD speed or IAP_TPS.
async function inspect(target,khz,step=()=>{}){
  flash.assertAccessible(target,'swd');
  step.check?.();
  if(!supported(target)||!require('./layout').speeds.includes(khz))throw Error('不支持的 STC32 型号或速度。');
  step('核对身份、分区与时钟寄存器');
  const c={...flash.defaults(target),method:'swd',swdKHz:khz};
  const link=await connect(c,false,step,()=>{});
  try{step.check?.();return link.info;}finally{await link.end();}
}
module.exports={connect,inspect,image,open,checkRange,compare,merge,program,base,addr,unit,supported};
