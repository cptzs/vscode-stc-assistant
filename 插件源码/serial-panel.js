'use strict';
const {randomBytes}=require('node:crypto');
const baudRates=require('./baud-rates');
function html(){return String.raw`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-#N#'; style-src 'nonce-#N#'; base-uri 'none'; form-action 'none';">
<style nonce="#N#">
:root{color-scheme:light dark;--bg:var(--vscode-editor-background,#1f1f1f);--fg:var(--vscode-foreground,#ccc);--sub:var(--vscode-descriptionForeground,#9d9d9d);--line:var(--vscode-widget-border,#8080804a);--accent:var(--vscode-textLink-foreground,#51a9ff);--rx:var(--vscode-charts-green,#6ecb9b);--tx:var(--vscode-charts-blue,#48a5ff);--warn:var(--vscode-editorWarning-foreground,#dba45c);--soft:color-mix(in srgb,var(--fg) 4%,var(--bg));--mono:var(--vscode-editor-font-family,Consolas,monospace)}
*{box-sizing:border-box}body{margin:0;padding:0;color:var(--fg);background:var(--bg);font:var(--vscode-font-size,13px)/1.5 var(--vscode-font-family,"Microsoft YaHei UI",sans-serif)}
[hidden]{display:none!important}main{height:100vh;min-height:475px;max-width:1480px;margin:auto;padding:16px 21px 12px;display:flex;flex-direction:column;gap:12px}
.row,.tools,.stats,header,h1,h2,footer,button,label.check{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.row,header,footer{justify-content:space-between}
h1,h2{margin:0;font-size:19px;font-weight:600}h2{font-size:13px}svg{width:16px;height:16px;stroke:currentColor;stroke-width:1.7;fill:none;stroke-linecap:round;stroke-linejoin:round}h1 svg{width:23px;height:23px;color:var(--accent)}
.tools{gap:6px}button,select,input,textarea{font:inherit;color:inherit;border-radius:4px;min-width:0;outline-offset:2px}button,select,input:not([type=checkbox]){height:30px;min-height:30px;border:1px solid var(--line);background:var(--vscode-dropdown-background,#303030);padding:3px 8px}
select,input{color:var(--vscode-dropdown-foreground,var(--fg))}
select{cursor:pointer;text-overflow:ellipsis}
button{justify-content:center;cursor:pointer;white-space:nowrap;gap:5px;flex-shrink:0}
button:hover:enabled{background:var(--vscode-toolbar-hoverBackground,#80808030)}button.minor{background:transparent;border-color:transparent;color:var(--sub);height:27px;min-height:27px;padding:3px 6px}
button[aria-pressed=true]{border-color:var(--accent);color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent)}
button.primary{padding-inline:16px;background:var(--vscode-button-background,#0877bf);color:var(--vscode-button-foreground,#fff);border-color:transparent;font-weight:600}
button.primary:hover:enabled{background:var(--vscode-button-hoverBackground,#158edc)}button.stop{background:transparent;border:1px solid currentColor;color:var(--vscode-errorForeground,#f88078)}
button:disabled,input:disabled,select:disabled,textarea:disabled{cursor:default;opacity:.48}
:focus-visible{outline:1px solid var(--vscode-focusBorder,var(--accent))}
#state{border:1px solid var(--line);border-radius:16px;padding:3px 10px;display:inline-flex;align-items:center;gap:7px;color:var(--sub);font-size:12px}
#state:before{content:'';width:7px;height:7px;background:currentColor;border-radius:50%}#state.open,.rx{color:var(--rx)}#state.opening,#state.closing,.warn{color:var(--warn)}
.tx{color:var(--tx)}.err{color:var(--vscode-errorForeground,#f5786a)}
fieldset{border:none;padding:0;margin:0;min-width:0;display:grid;gap:9px;align-items:end;grid-template-columns:minmax(140px,2fr) minmax(105px,1fr) repeat(3,minmax(66px,.7fr)) auto}
fieldset>label,fieldset>div{display:flex;flex-direction:column;gap:4px;min-width:0}fieldset small,.check,#notice,#usage,.stats,#credit{font-size:12px;color:var(--sub)}
fieldset .tools{flex-wrap:nowrap}fieldset .tools select{flex:1;width:100%}#refresh{width:30px;background:transparent}
#monitor{flex:1;min-height:155px;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:6px;overflow:hidden}
#bar,#info{padding:7px 10px;gap:6px;background:var(--soft)}#bar{border-bottom:1px solid var(--line)}
#bar select,#editor select,#every{height:26px;min-height:26px;font-size:12px;padding:2px 5px}
button#pause{font-size:12px;height:26px;min-height:26px;padding:2px 7px}
input[type=checkbox]{margin:0;accent-color:var(--vscode-focusBorder,#1686dd);cursor:pointer;width:13px;height:13px}
label.check{gap:5px;cursor:pointer;white-space:nowrap}
#info{border-top:1px solid var(--line);padding-block:5px}
#feed{position:relative;flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
#blank{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;height:100%;padding:10px;color:var(--sub);text-align:center;font-size:12px}
#blank svg{color:var(--accent);opacity:.8;width:78px;height:30px}#blank b{color:var(--fg);font-weight:500;font-size:14px}
#log{font:var(--vscode-editor-font-size,14px)/1.55 var(--mono);font-variant-numeric:tabular-nums}
.entry{display:flex;align-items:baseline;gap:10px;padding:3px 12px;border-bottom:1px solid color-mix(in srgb,var(--fg) 5%,transparent)}
.entry time,.entry b{font:12px/1.55 var(--mono);flex:none;color:var(--sub)}.entry b{font-weight:600;color:inherit}
.entry span{color:var(--fg);white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
#log.simple time{display:none}.stats{font:12px var(--mono);gap:14px}#discard,#hold{font-size:12px;color:var(--warn)}
#editor{display:flex;flex-direction:column;gap:8px}#editor textarea{border:1px solid var(--line);background:var(--vscode-input-background,var(--soft));color:var(--vscode-input-foreground,var(--fg));padding:9px 11px;font:14px/1.4 var(--mono);width:100%;height:76px;min-height:52px;max-height:25vh;resize:vertical}
#every{width:75px}#notice{min-width:0;overflow-wrap:anywhere;flex:1}#notice.err{color:var(--vscode-errorForeground,#f5786a)}
#send{min-width:102px}#usage,#hold{font-variant-numeric:tabular-nums}#credit{font-size:11px}
@media(max-width:755px){main{padding:12px 13px;gap:10px}fieldset{grid-template-columns:1fr 1fr 1fr 1fr}#portBox,#speedBox{grid-column:span 2}#credit{display:none}main{min-height:575px}#bar{gap:7px}#editor textarea{height:64px}}
@media(max-width:485px){main{padding:9px;gap:9px;min-height:630px}fieldset{gap:6px;grid-template-columns:1fr 1fr 1fr auto}button.primary{padding-inline:9px}#info{gap:7px}footer #notice{flex-basis:100%}.entry{padding-inline:6px;gap:5px}.entry time{font-size:10px}#send{min-width:72px}#editor textarea{height:60px}#usage{display:none}}
@media(max-width:330px){fieldset{grid-template-columns:repeat(3,minmax(0,1fr))}#portBox,#speedBox,#connect{grid-column:span 3}main{min-height:815px}}
</style></head>
<body><main>
<header><h1><svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="m6 9 3 3-3 3m7 0h5"/></svg>串口助手</h1><span id="state" role="status">未连接</span></header>
<fieldset aria-label="串口参数">
<div id="portBox"><small>串口</small><div class="tools"><select id="port" aria-label="串口"><option value="">正在查找…</option></select><button id="refresh" aria-label="刷新串口" title="刷新串口"><svg viewBox="0 0 24 24"><path d="M20 6v6h-6M4 18v-6h6M5 8a8 8 0 0 1 15 4m-16 0a8 8 0 0 0 15 4"/></svg></button></div></div>
<label id="speedBox"><small>波特率</small><select id="baud" aria-label="波特率" aria-describedby="baudNotice">${baudRates.monitor}</select></label>
<label><small>数据位</small><select id="bits"><option>8</option><option>7</option></select></label>
<label><small>校验位</small><select id="parity"><option value="None">无</option><option value="Even">偶</option><option value="Odd">奇</option></select></label>
<label><small>停止位</small><select id="stop"><option value="One">1</option><option value="Two">2</option></select></label>
<button id="connect" class="primary" disabled>打开串口</button>
</fieldset>
<small id="baudNotice" class="warn" role="status" hidden>上次的波特率已不在列表中，请重新选择后再打开串口。</small>
<section id="monitor"><div id="bar" class="row"><div class="tools"><h2>收发记录</h2>
<select id="rxMode" aria-label="记录显示格式"><option value="utf8">UTF-8</option><option value="gbk">GBK</option><option value="hex">HEX</option></select>
<label class="check"><input id="stamp" type="checkbox" checked>时间戳</label>
<label class="check"><input id="follow" type="checkbox" checked>跟随</label></div>
<div class="tools"><button id="pause">暂停显示</button>
<button class="minor" id="copy" title="复制当前显示内容"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H3v13h2"/></svg>复制</button>
<button class="minor" id="clear" title="清空记录和收发计数"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 4h6M6 7l1 14h10l1-14M10 11v6m4-6v6"/></svg>清空</button></div></div>
<div id="feed" tabindex="0"><div id="blank"><svg viewBox="0 0 80 30"><path d="M2 16h16V5h12v19h11V5h11v11h26"/><path d="M3 24h9m48-19h13" opacity=".45"/></svg><b id="emptyTitle">串口尚未打开</b><span id="emptyText">选择串口和波特率后打开连接</span></div><div id="log"></div></div>
<div id="info" class="row"><div class="stats"><span class="rx" id="rx">RX 0 B</span><span class="tx" id="tx">TX 0 B</span></div><span id="hold" hidden></span><span id="discard" hidden></span><span id="credit">无流控 · DTR / RTS 关闭</span></div></section>
<section id="editor"><div class="row"><div class="tools"><h2>发送</h2><select id="txMode" aria-label="发送格式"><option value="utf8">UTF-8</option><option value="gbk">GBK</option><option value="hex">HEX</option></select>
<select id="ending" aria-label="发送行尾"><option value="">无行尾</option><option value="crlf">CRLF</option><option value="lf">LF</option><option value="cr">CR</option></select></div>
<span id="usage">Ctrl + Enter 发送</span></div>
<textarea id="text" aria-label="发送内容" spellcheck="false" maxlength="50000" placeholder="输入要发送的文本…"></textarea>
<footer><div class="tools"><label class="check"><input type="checkbox" id="repeat">循环发送</label><input id="every" aria-label="间隔毫秒" type="number" min="100" max="60000" step="100" value="1000" disabled><small>ms</small></div>
<span id="notice" role="status"></span><button id="send" class="primary" disabled>发送</button></footer></section>
</main><script nonce="#N#">(#SCRIPT#)();</script></body></html>`.replaceAll('#N#',randomBytes(18).toString('hex')).replace('#SCRIPT#',()=>client.toString());}
function client(){
 const $=id=>document.getElementById(id),vs=acquireVsCodeApi();
 const post=(action,data={})=>vs.postMessage({action,...data});
 let last=0,busy=false,phase='closed',repeating=false,paused=false,hold=0,rows=[],memory=0,evicted=0,first=true,ports=[];
 const mode=()=>$('rxMode').value;
 let decode=new TextDecoder();
 const hex=Array.from({length:256},(_,n)=>n.toString(16).padStart(2,'0').toUpperCase());
 const stamp=t=>{const d=new Date(t);return [d.getHours(),d.getMinutes(),d.getSeconds()].map(x=>('0'+x).slice(-2)).join(':')+'.'+('00'+d.getMilliseconds()).slice(-3);};
 function status(text,err=false){$('notice').textContent=text;$('notice').className=err?'err':'';}
 function blank(){
   $('blank').hidden=!!$('log').childElementCount;
   $('emptyTitle').textContent=paused?'已暂停显示':phase==='open'?'等待串口数据':'串口尚未打开';
   $('emptyText').textContent=paused?'仍在接收，继续显示后可查看':phase==='open'?'收到的数据和已发送内容将在这里显示':'选择串口和波特率后打开连接';
   $('copy').disabled=!$('blank').hidden;
 }
 function buttons(){
   const connected=phase==='open',withPort=$('port').value;
   for(const id of ['baud','parity','stop','port','bits','refresh'])$(id).disabled=phase!=='closed'||busy;
   $('connect').textContent=connected?'关闭串口':phase==='opening'?'取消连接':phase==='closing'?'关闭中':'打开串口';
   const needBaud=!$('baud').value;
   $('baudNotice').hidden=!needBaud;
   $('connect').disabled=busy||phase==='closing'||phase==='closed'&&(!withPort||needBaud);
   $('connect').className=connected?'stop':'primary';
   $('send').textContent=repeating?'停止发送':$('repeat').checked?'开始循环':'发送';
   $('send').className=repeating?'stop':'primary';
   $('send').disabled=!connected||!repeating&&!$('text').value;
   for(const id of ['text','txMode','repeat'])$(id).disabled=repeating;
   $('every').disabled=repeating||!$('repeat').checked;
   const binary=$('txMode').value==='hex';
   $('ending').disabled=repeating||binary;
   $('ending').hidden=binary;
   $('text').placeholder=binary?'十六进制字节，例如 55 AA 01 FF':'输入要发送的文本…';
   blank();
 }
 function frame(r){
   const bin=Uint8Array.from(atob(r.b64),c=>c.charCodeAt(0));
   const content=mode()==='hex'?Array.from(bin,b=>hex[b]).join(' '):
     (r.dir==='RX'?decode.decode(bin,{stream:true}):new TextDecoder(mode()).decode(bin)).replace(/\r?\n$/,'').replace(/\0/g,'␀');
   const d=document.createElement('div');d.className='entry '+r.dir.toLowerCase();
   for(const [tag,value] of [['time',stamp(r.time)],['b',r.dir],['span',content]]){
    const e=document.createElement(tag);e.textContent=value;d.append(e);
   }
   return d;
 }
 function draw(add,reset=false){
   const el=$('log'),feed=$('feed');
   if(reset){el.replaceChildren();decode=new TextDecoder(mode()==='hex'?'utf8':mode());}
   const frag=document.createDocumentFragment();
   for(const r of add)frag.append(frame(r));
   el.append(frag);
   while(el.childElementCount>rows.length)el.firstElementChild.remove();
   blank();if($('follow').checked)feed.scrollTop=feed.scrollHeight;
 }
 function updateHold(){$('hold').hidden=!paused;$('hold').textContent='暂停显示 · 新增 '+hold+' B';}
 function batch(m){
   $('rx').textContent='RX '+m.rx.toLocaleString()+' B';$('tx').textContent='TX '+m.tx.toLocaleString()+' B';
   for(const row of m.rows){
    rows.push(row);memory+=row.size;if(paused)hold+=row.size;
    while(rows.length>2400||memory>524288){const r=rows.shift();memory-=r.size;evicted+=r.size;}
   }
   $('discard').hidden=!(evicted+m.dropped);
   $('discard').textContent='已移出 '+(evicted+m.dropped).toLocaleString()+' B';
   if(!paused)draw(m.rows);else updateHold();
 }
 $('baud').onchange=buttons;
 $('port').onchange=()=>{buttons();status(ports.find(p=>p.port===$('port').value)?.bluetooth?'请核对蓝牙端口。':'');};
 $('connect').onclick=()=>{
    if(phase!=='closed')return post('close');
    if(!$('baud').value)return buttons();
    busy=true;buttons();
    post('open',{config:{port:$('port').value,baud:+$('baud').value,bits:+$('bits').value,parity:$('parity').value,stop:$('stop').value}});
 };
 $('refresh').onclick=()=>{busy=true;buttons();post('scan');};
 $('text').oninput=buttons;$('txMode').onchange=buttons;$('repeat').onchange=buttons;
 $('send').onclick=()=>{
    if(repeating)return post('stop');
    if($('repeat').checked&&(!Number.isInteger(+$('every').value)||+$('every').value<100||+$('every').value>60000))return status('间隔范围 100～60000 ms。',true);
    post('send',{text:$('text').value,mode:$('txMode').value,eol:({'':'',cr:'\r',lf:'\n',crlf:'\r\n'})[$('ending').value],interval:$('repeat').checked?+$('every').value:0});
 };
 $('text').onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter'&&!e.repeat&&!e.isComposing){e.preventDefault();$('send').click();}};
 $('rxMode').onchange=()=>draw(rows,true);
 $('stamp').onchange=()=>$('log').classList.toggle('simple',!$('stamp').checked);
 $('follow').onchange=()=>{if($('follow').checked)$('feed').scrollTop=$('feed').scrollHeight;};
 $('feed').onwheel=e=>{if(e.deltaY<0)$('follow').checked=false;};
 $('pause').onclick=()=>{paused=!paused;hold=0;$('pause').textContent=paused?'继续显示':'暂停显示';
    $('pause').setAttribute('aria-pressed',String(paused));$('rxMode').disabled=paused;updateHold();if(!paused)draw(rows,true);blank();};
 $('clear').onclick=()=>post('clear');
 $('copy').onclick=()=>post('copy',{text:$('log').innerText});
 window.addEventListener('message',({data:m})=>{
   if(m.type==='ports'){
     busy=false;ports=m.ports;
     const previous=first?m.saved?.port:$('port').value;
     if(first&&m.saved){
       for(const k of ['bits','parity','stop'])if(m.saved[k]!=null)$(k).value=m.saved[k];
       // An old custom speed must not turn into an implicit choice of the first option.
       if(m.saved.baud!=null)$('baud').value=String(m.saved.baud);
     }
     first=false;
     $('port').replaceChildren(new Option(ports.length?'请选择串口':'未检测到串口',''));
     for(const p of ports)$('port').add(new Option(p.port+(p.bluetooth?' · 蓝牙':''),p.port));
     const wired=ports.filter(p=>!p.bluetooth);
     $('port').value=ports.some(p=>p.port===previous)?previous:!previous&&wired.length===1?wired[0].port:'';
     status(m.message||'',!!m.message);buttons();
   }else if(m.type==='state'){
     if(repeating&&!m.repeat)$('repeat').checked=false;
     busy=false;phase=m.phase;repeating=m.repeat;
     if(phase==='closed')$('repeat').checked=false;
     $('state').className=phase;
     $('state').textContent=({closed:'未连接',opening:'连接中',open:'已连接',closing:'正在关闭'})[phase]+(m.port?' · '+m.port:'');
     status(m.note,m.error);buttons();
   }else if(m.type==='data'){try{if(m.seq>last){last=m.seq;batch(m);}}finally{post('ack',{seq:m.seq});}}
   else if(m.type==='cleared'){last=Math.max(last,m.seq||0);rows=[];hold=memory=evicted=0;draw([],true);batch({rows:[],rx:0,tx:0,dropped:0});}
 });
 document.addEventListener('visibilitychange',()=>{if(document.hidden)post('stop');});
 buttons();post('ready');
}
module.exports={html};
