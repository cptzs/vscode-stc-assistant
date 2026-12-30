'use strict';
const io=require('./cli-host'),monitor=require('./serial-monitor'),ports=require('./system-ports');
const {owner}=require('./serial-lock'),{rates}=require('./baud-rates');
const fs=require('node:fs/promises'),path=require('node:path');
const syntax=require('./cli-spec').syntax('serial');
const help=[
  '串口无需工程。仅在确认设备后使用 --approval READ（只读）或 TX（允许收发）。LOOP 仅模拟本地回显。',
  '波特率 '+rates.join('/')+'，默认 8N1。编码 utf8/gbk/hex，--input - 读取标准输入。文本行尾 none/cr/lf/crlf。',
  'serial read 按时长或 --until 停止。serial exchange 先发送再等待回复。检查 matched、dropped，结束后 serial close。'
];
function number(value){
  if(value===undefined)return;
  if(!/^(0|[1-9]\d{0,6})$/.test(value))io.reject('ARGUMENT','需要非负十进制整数。',2);
  return Number(value);
}
function send(o){
  return monitor.packet({encoding:o.encoding,input:o.input,eol:o.eol,count:number(o.count),interval:number(o['interval-ms'])});
}
function receive(o){
  return monitor.reader({duration:number(o['duration-ms']),max:number(o['max-bytes']),until:o.until,
    encoding:o.cmd==='serial exchange'?o['reply-encoding']||o.encoding:o.encoding});
}
async function stdin(){
  if(process.stdin.isTTY)io.reject('ARGUMENT','--input - 需要管道输入。',2);
  const chunks=[];
  let n=0;
  for await(const chunk of process.stdin){
    if((n+=chunk.length)>65536)io.reject('ARGUMENT','标准输入过长。',2);
    chunks.push(chunk);
  }
  try{return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));}
  catch{io.reject('ARGUMENT','标准输入须为 UTF-8 文本，二进制请传 HEX。',2);}
}
async function execute(opts,registry,version){
  const {cmd,...flags}=opts;
  require('./cli-spec').validate(cmd,flags,(exit,code,message)=>io.reject(code,message,exit),true);
  const dir=path.resolve(registry)+'#'+version;
  if(opts.cmd==='serial list'){
    const entries=await ports.list();
    return {ports:await Promise.all(entries.map(async p=>({...p,owner:await owner(p.port)}))),
      rates,framing:'8N1',simulation:'LOOP'};
  }
  if(opts.cmd==='serial open'){
    const params=monitor.configuration(opts.port.toUpperCase(),number(opts.baud),opts.framing?.toUpperCase());
    return io.open(__filename,{dir,params,writable:opts.approval==='TX'},true);
  }
  if(opts.input==='-')opts={...opts,input:await stdin()};
  const {out,...request}=opts;
  if(out){
    const stat=await fs.lstat(out).catch(e=>{if(e.code!=='ENOENT')throw e;});
    if(stat||!(await fs.stat(path.dirname(path.resolve(out)))).isDirectory())
      io.reject('OUTPUT','请在已有目录中指定一个不存在的输出文件。',2);
  }
  const result=await io.request(dir,request,true);
  if(out){
    try{
      await fs.writeFile(out,Buffer.from(result.base64,'base64'),{flag:'wx'});
      result.out=path.resolve(out);
    }catch(e){
      // The exchange may already have transmitted. Keep the bytes for recovery, do not resend.
      result.outputError='未写出文件，请用 base64 恢复本次接收数据。'+e.code;
    }
  }
  return result;
}
function controller(config,id,device,shutdown){
  const status=()=>({...device.status(),writable:config.writable});
  let lease,expires;
  async function command(o,signal){
    if(lease&&Date.now()>expires)lease=undefined;
    if(o.cmd==='serial reserve'){
      const s=status();
      if(lease||s.reading||s.sending)io.reject('BUSY','串口正被使用。',6);
      const expected=monitor.configuration(o.port,o.baud,o.framing);
      if(s.phase!=='open'||Object.keys(expected).some(k=>s[k]!==expected[k]))
        io.reject('TARGET','串口、波特率或帧格式与测试配置不一致。',6);
      if(o.tx&&!s.writable)io.reject('APPROVAL','发送测试需使用已授权 TX 的会话。',7);
      if(s.unread||s.dropped)io.reject('UNREAD','存在未读或丢失的数据，请先核对串口缓冲区。',6);
      lease=io.random();expires=Date.now()+90000;return {lease};
    }
    if(lease&&o.cmd!=='serial status'&&o.lease!==lease)io.reject('BUSY','测试正在独占串口。',6);
    if(o.lease&&!lease)io.reject('STALE','串口测试已过期。',6);
    if(o.cmd==='serial release'&&lease){lease=undefined;return {released:true};}
    if(lease&&o.cmd==='serial exchange'&&status().unread)io.reject('UNREAD','存在未读数据，已停止测试。',6);
    switch(o.cmd){
      case 'serial status':return status();
      case 'serial clear':return device.clear();
      case 'serial close':await shutdown();return status();
      case 'serial read':return device.read(receive(o),signal);
      case 'serial send':
      case 'serial exchange':
        if(!config.writable)io.reject('APPROVAL','当前会话仅接收，发送需重新授权 TX。',7);
        if(o.cmd==='serial send')return device.send(send(o),signal);
        return device.exchange(send(o),receive(o),signal);
      default:io.reject('ARGUMENT','未知串口命令。',2);
    }
  }
  return {command,status};
}
if(require.main===module&&process.send)process.once('message',config=>
  io.host(config,c=>monitor.connect(c.params),controller,true));
module.exports={syntax,help,execute,controller};
