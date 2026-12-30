'use strict';
// Offline summary. Only aggregate categories and known chip identifiers may be
// copied. Never include project names, paths, USB IDs, UID or HEX data.
const fs=require('node:fs/promises'),path=require('node:path');
function parse(text){
  const rows=[];
  for(const block of text.split(/^\[编译并下载\]  /m).slice(1)){
    const end=/^\[\d+(?:\.\d+)? s\] (下载完成|编译并下载失败|已停止|已取消|编译并下载已停止).*$/m.exec(block);
    const s=end?block.slice(0,end.index+end[0].length):block;
    const method=/^串口  COM\d+|^传输方式\s*: 串口|等待 COM\d+ 握手|COM\d+ 已就绪/m.test(s)?'串口':
      /^USB HID  |^传输方式\s*: USB|等待 USB Writer/m.test(s)?'USB':
      /本机 Link1D HID|SWD \d+ kHz|等待 Link1D/.test(s)?'SWD':'前置检查';
    const target=s.match(/\b(?:STC8A8K64D4|STC32F12K54|STC32G12K128|STC32G144K246)\b/)?.[0]||'未识别型号';
    const handshake=require('./uart-diagnostics').handshake(s);
    const success=end?.[1]==='下载完成';
    let reason='未完成或已停止';
    if(success)reason='成功';
    else if(end?.[1]==='编译并下载失败'){
      if(/spawn |Windows 错误码|无法启动 newisp|应用程序控制/i.test(s))reason='进程启动';
      else if(/MCU mismatch|型号不符|芯片识别结果与工程不符/.test(s))reason='型号核对';
      else if(method==='前置检查')reason='准备或编译';
      else if(method==='SWD')reason=/读回|核验|校验不一致/.test(s)?'SWD 读回':'SWD 连接或下载';
      else if(/^\[6\/7\]/m.test(s))reason='写选项';
      else if(/^\[5\/7\]/m.test(s))reason='写程序';
      else if(/^\[4\/7\]/m.test(s))reason='擦除';
      else if(/^\[3\/7\]/m.test(s))reason='准备编程';
      else if(handshake)reason=handshake.reason;
      else if(/result=parity_error/.test(s))reason='串口校验位配置';
      else if(/STC_UART phase=2|第二轮无响应/.test(s))reason='第二轮校准或切速';
      else if(/第一轮无响应|STC_UART phase=1 attempt=2 result=no_reply/.test(s))reason='首轮校准零应答';
      else if(/^\[2\/7\]/m.test(s))reason='时钟校准或切速';
      else if(/握手成功/.test(s))reason='握手后核对';
      else reason='检查端口或等待握手';
    }
    rows.push({method,target,reason,retry:/STC_UART phase=1 attempt=2 result=ok/.test(s)});
  }
  return rows;
}
const directories=async(dir,re)=>(await fs.readdir(dir,{withFileTypes:true}).catch(()=>[]))
  .filter(f=>f.isDirectory()&&!f.isSymbolicLink()&&re.test(f.name)).map(f=>path.join(dir,f.name)).sort().reverse();
async function recent(logPath){
  let at=path.resolve(logPath);
  for(let i=0;i<5&&path.basename(at)!=='logs';i++)at=path.dirname(at);
  if(path.basename(at)!=='logs')throw Error('无法定位当前 VS Code 的日志目录。');
  let remaining=24*1024*1024;
  const result=[];
  for(const session of (await directories(at,/^\d{8}T\d{6}$/)).slice(0,10))
    for(const win of await directories(session,/^window\d+$/))
      for(const host of await directories(win,/^exthost\d*$/))
        for(const folder of await directories(host,/^output_logging_\d{8}T\d{6}$/)){
          const names=await fs.readdir(folder,{withFileTypes:true}).catch(()=>[]);
          for(const n of names){
            if(!n.isFile()||!/^\d+-(?:STC助手|单片机开发助手)\.log$/i.test(n.name))continue;
            let fh;
            try{
              fh=await fs.open(path.join(folder,n.name),'r');
              const st=await fh.stat();
              const length=Math.min(st.size,2*1024*1024,remaining);
              const {buffer,bytesRead}=await fh.read(Buffer.alloc(length),0,length,st.size-length);
              remaining-=bytesRead;
              result.push(...parse(buffer.subarray(0,bytesRead).toString('utf8')).reverse());
              if(!remaining||result.length>=100)return result.slice(0,100);
            }catch{/* A rotated or locked log may disappear while reading. */}
            finally{await fh?.close().catch(()=>{});}
          }
        }
  return result;
}
function describe(rows){
  const lines=['本机 STC助手 · 最近可读日志中的编译并下载（最多 100 条）'];
  if(!rows.length)return lines[0]+'\n没有找到可统计的下载记录。请在下载结束后再试。';
  const groups=new Map();
  for(const x of rows){
    const key=x.target+' · '+x.method;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(x);
  }
  for(const [label,items] of groups){
    const n=items.filter(x=>x.reason==='成功').length,retries=items.filter(x=>x.reason==='成功'&&x.retry).length;
    const stopped=items.filter(x=>x.reason==='未完成或已停止').length;
    lines.push('',label+'　成功 '+n+'　失败 '+(items.length-n-stopped)+'　停止或未完成 '+stopped);
    const counts=new Map();
    for(const {reason:r} of items)if(r!=='成功'&&r!=='未完成或已停止')counts.set(r,(counts.get(r)||0)+1);
    for(const [r,count] of counts)lines.push('  '+r+'  '+count);
    if(retries)lines.push('  成功中有 '+retries+' 次由首轮校准补发恢复');
  }
  return lines.join('\n');
}
async function show(ctx){
  const v=require('vscode');
  const text=describe(await recent(ctx.logUri.fsPath));
  if(await v.window.showInformationMessage('下载统计',{modal:true,detail:text},'复制统计')==='复制统计')await v.env.clipboard.writeText(text);
}
module.exports={parse,recent,describe,show};
