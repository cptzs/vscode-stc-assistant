'use strict';
const {randomBytes}=require('node:crypto');
function html(){
const nonce=randomBytes(20).toString('hex');
return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<style nonce="${nonce}">
:root{--fg:var(--vscode-foreground);--muted:var(--vscode-descriptionForeground);--line:color-mix(in srgb,var(--fg) 14%,transparent);--accent:var(--vscode-textLink-foreground);--green:var(--vscode-testing-iconPassed,#4ead70);--red:var(--vscode-errorForeground);--gold:var(--vscode-editorWarning-foreground);--hover:var(--vscode-toolbar-hoverBackground);--bg:var(--vscode-sideBar-background);--g:14px}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;padding:0;height:100vh;overflow:hidden;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);font:var(--vscode-font-size,13px)/1.48 var(--vscode-font-family,sans-serif);font-variant-numeric:tabular-nums}
button,summary{font:inherit;border:0;cursor:pointer;background:none;color:inherit;padding:0}button{display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:4px 5px;border-radius:4px;flex:none}
button:hover,summary:hover{background:var(--hover)}button:focus-visible,summary:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}button:disabled{cursor:default;opacity:.5}
svg{height:16px;width:16px;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;fill:none;flex:none;vertical-align:middle}
.row,h2,header,footer{display:flex;gap:7px;align-items:center;min-width:0}h2{font-size:inherit;font-weight:600;margin:0}
.num,small,time,.sub,.label{font-size:12px;color:var(--muted)}
.cut{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.fill{flex:1;min-width:0}
header{padding:12px var(--g) 5px;flex:none;gap:4px}
#chip{font-weight:600;font-size:14px;letter-spacing:.1px}#fold{color:var(--muted);padding:3px 2px}#fold[aria-expanded=false] svg{transform:rotate(-90deg)}
#project{color:var(--muted);font-size:12px}
#dashboard{overflow:auto;padding:0 var(--g) 10px;flex:none;scrollbar-width:thin}
#emptyProject{padding:7px 0;overflow-wrap:anywhere}
#wire{margin:5px -4px 0;padding:5px 4px 6px;width:calc(100% + 8px);display:block;text-align:left}
#method{font-weight:550;color:var(--accent)}#param{font-size:12px}#wire svg{color:var(--muted);width:14px}
#device{margin-top:5px;font-size:12px;gap:6px}#status{display:flex;align-items:center;gap:6px;white-space:nowrap}#status:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.ok,.success .mark{color:var(--green)}.warn{color:var(--gold)}.off{color:var(--muted)}.error,.error .mark{color:var(--red)}.run,.running .mark{color:var(--accent)}
#memory{margin-top:6px;border-top:1px solid var(--line);padding-top:6px}
#memHead{width:100%;padding:1px 0;gap:5px;font-size:11px;color:var(--muted)}
#memHead svg{width:13px;height:13px}#memHead[aria-expanded=false] svg{transform:rotate(-90deg)}
#memTitle{font-size:12px;font-weight:600;text-align:left;color:var(--fg)}#memTime{font-size:11px;margin-left:4px}
#chart{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 15px;margin:6px 0 2px}
#chart>.sub,#chart>.STACK:last-child:nth-child(odd){grid-column:1/-1}
#chart>div{min-width:0}.legend{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 4px;font-size:12px;line-height:1.3}
.legend b{font-size:11px;font-weight:600;letter-spacing:.2px}.frac{margin-left:auto;white-space:nowrap}
.estimate{color:var(--muted);font-size:10px}
@media(max-width:315px){.estimate{display:none}}
.legend .cap,.ratio{color:var(--muted);font-size:11px}.ratio{display:none}
#chart progress{height:3px;margin-top:2px}.unknown{color:var(--muted)}.unknown progress{opacity:.5}
@media(min-width:405px){.ratio{display:inline-block;min-width:34px;text-align:right}}
@media(max-width:318px){:root{--g:10px}#chart{column-gap:10px}.legend{font-size:11px;gap:0 2px}}
@media(max-width:228px){#chart{grid-template-columns:minmax(0,1fr);row-gap:3px}#memUnit{display:none}}
progress{display:block;width:100%;height:4px;border:0;appearance:none;-webkit-appearance:none;overflow:hidden;margin:4px 0 0;border-radius:3px;background:transparent;--tone:var(--vscode-charts-blue,#479feb)}
progress::-webkit-progress-bar{background:color-mix(in srgb,var(--fg) 12%,transparent);border-radius:3px}
progress::-webkit-progress-value{background:var(--tone);border-radius:3px;min-width:2px}
progress.zero::-webkit-progress-value{min-width:0}
.EDATA progress{--tone:var(--vscode-charts-purple,#a98add)}.XDATA progress{--tone:var(--vscode-charts-green,#4eb19c)}
.DATA progress{--tone:var(--vscode-charts-yellow,#d5ac57)}.IDATA progress{--tone:var(--vscode-charts-orange,#d58e62)}
.STACK progress{--tone:var(--vscode-charts-purple,#af91d9)}
.high .frac{color:var(--gold)}.over .frac{color:var(--red)}.high progress{--tone:var(--gold)}.over progress{--tone:var(--red)}
#diagnostics{margin-top:12px;gap:5px;font-size:12px}#diag{padding:2px 4px;margin-right:-4px}#diagnostics svg{width:14px;height:14px}#diagTitle{margin-right:auto;color:var(--muted)}
#heading{padding:6px var(--g);height:36px;border-block:1px solid var(--line);background:color-mix(in srgb,var(--fg) 3%,transparent);flex:none}
#count{font-size:11px;min-width:18px;text-align:center;border-radius:8px;background:var(--vscode-badge-background);color:var(--vscode-badge-foreground);padding:0 5px}
#clear{font-size:12px;white-space:nowrap}#clear svg{width:15px}
main{flex:1;overflow-y:auto;overflow-x:hidden;min-height:0;scrollbar-width:thin;overflow-anchor:none;outline-offset:-2px;padding:0 var(--g)}
article{padding:10px 0;overflow-wrap:anywhere;font-size:12px}
article+article{border-top:1px solid var(--line)}
article .head{gap:6px}article .mark svg{vertical-align:-3px;width:15px;height:15px}
article .name{font-weight:550}article time{font-size:11px}
article .desc,article .sub,.err{margin:4px 0 0 21px;white-space:pre-line}article .desc{color:var(--fg)}
article.info .desc{color:var(--muted)}
article .issue{display:block;font-size:12px;text-align:left;white-space:pre-line;overflow-wrap:anywhere;padding:5px 6px;margin:6px 0 0 19px;width:calc(100% - 19px);color:var(--fg);border-left:2px solid var(--red);border-radius:0}
.issue.warn{border-color:var(--gold)}.issue strong{display:block;color:var(--accent);font-weight:500}
details{margin:6px 0 0 21px}summary{cursor:pointer;color:var(--muted);width:fit-content}pre{margin:4px 0 0;max-height:39vh;font:12px/1.5 var(--vscode-editor-font-family,monospace);white-space:pre-wrap;overflow:auto;overflow-wrap:anywhere;padding:6px;background:var(--vscode-textCodeBlock-background)}
.copy{padding:2px;color:var(--muted)}.copy svg{width:13px;height:13px}
#empty{color:var(--muted);font-size:12px;text-align:center;padding:28px 0}
footer{padding:8px var(--g);border-top:1px solid var(--line);flex:none;font-size:12px}
#stop{color:var(--vscode-debugIcon-stopForeground,#e66);border:1px solid color-mix(in srgb,currentColor 50%,transparent);padding:3px 7px}#stop svg{height:12px;width:12px;fill:currentColor}
#jump{position:absolute;bottom:8px;right:12px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);padding:4px 9px;font-size:12px}
#live:not([hidden])+#jump{bottom:52px}
.busy svg,.running .mark svg{animation:turn 1.15s linear infinite}
@keyframes turn{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.busy svg,.running .mark svg{animation:none}}
@media(max-width:252px){:root{--g:9px}#project{display:none}#param{font-size:11px}#chip{font-size:13px}#raw{display:none}#device{flex-wrap:wrap}}
@media(max-height:485px){#chart{gap:4px}#dashboard{padding-bottom:6px;max-height:45vh}#memory{margin-top:2px;padding-top:6px}header{padding-top:5px}#diagnostics{margin-top:7px}#wire{margin-top:1px}}
#quick{border-top:1px solid var(--line);padding:9px 0 2px;margin-top:3px}
#quickGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 10px;align-items:end}
#quick label{display:flex;flex-direction:column;gap:3px;font-size:12px;min-width:0;color:var(--muted)}
#quick label:has(select:disabled){opacity:.66}
#quick select{border:1px solid var(--vscode-dropdown-border,transparent);background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);padding:2px 5px;min-width:0;width:100%;height:27px;line-height:1.3;font:inherit;border-radius:3px;text-overflow:ellipsis;cursor:pointer}
#quick select:focus{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
#quick select:disabled{cursor:default;color:var(--muted);background:color-mix(in srgb,var(--fg) 6%,transparent)}
#quickFlash{height:27px;font-size:12px;gap:4px;background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:1px solid var(--vscode-button-border,transparent);white-space:nowrap}
#quickFlash:not(:disabled):hover{background:var(--vscode-button-hoverBackground)}
#quickFlash svg{width:14px;height:14px}
#quickFoot{margin-top:6px;gap:4px;flex-wrap:wrap;justify-content:space-between;font-size:11px}
#quickMode{font-size:11px;color:var(--accent);padding:2px 0}
#quickNote,#quickFault{font-size:12px;overflow-wrap:anywhere;margin:3px 0}
#quickFault summary{color:var(--gold);font-size:12px}#quickFault span{display:block;padding:4px 0}
#dashboard{max-height:min(62vh,calc(100vh - 216px))}
@media(max-height:625px){
  #board{display:flex;flex-direction:column}#wire{order:-2}#memory{order:-1;margin-top:0;margin-bottom:6px}
  #dashboard{max-height:56vh}#quickGrid{gap:5px 8px}#quick label{gap:1px}#quick{padding-top:5px}
}
#wire{margin-top:0;padding-top:2px}#diagnostics{margin-top:6px}
@media(max-width:260px){#quickGrid{gap:6px}#quickFlash svg{display:none}#quick select{padding-left:2px}}
@media(max-height:485px){#dashboard{max-height:47vh}}
</style></head><body>
<header><button id="fold" aria-expanded="true" title="折叠或展开概览" aria-label="折叠或展开概览"></button>
<div class="fill"><div class="cut" id="chip">工程概览</div><div class="cut" id="project"></div></div>
<button id="refresh" title="刷新设备状态" aria-label="刷新设备状态"></button><button id="settings" title="下载模式" aria-label="下载模式"></button></header>
<section id="dashboard" aria-label="工程和设备状态">
<div class="sub" id="emptyProject">请打开或选择单片机工程。</div>
<div id="board" hidden>
<button id="wire" title="查看下载模式"><span class="row"><span id="method"></span><span id="param" class="cut fill"></span></span>
<span class="row" id="device"><span id="status"></span><span id="detail" class="cut sub"></span></span></button>
<section id="quick" aria-label="快捷下载模式">
<div id="quickGrid">
<label title="只选择工程的下载接口。需要修改芯片启动选项时，请点下方「初始化芯片」。">下载模式<select id="quickMethod"></select></label>
<label><span id="quickLinkTitle">串口</span><select id="quickLink"></select></label>
<label>IRC 主频<select id="quickClock"></select></label>
<label>复位脚功能<select id="quickReset"></select></label>
<label>EEPROM 分区<select id="quickEE"></select></label>
<button id="quickFlash" title="编译并直接覆盖目标板程序 · Ctrl+F7">编译并下载</button>
</div>
<div class="row" id="quickFoot"><span id="quickHint"></span><button id="quickMode" title="通过串口写入目标芯片的下载模式">初始化芯片</button></div>
<div id="quickNote" role="status" hidden></div>
<details id="quickFault" hidden><summary></summary><span></span></details>
</section>
<div id="memory"><button id="memHead" aria-expanded="true" aria-controls="chart" title="展开或折叠存储占用 · 悬停各项查看容量和计算说明">
<span id="memTitle" class="fill cut">上次成功编译</span><span id="memUnit">单位 B</span><time id="memTime"></time></button>
<div id="chart"></div></div>
<div id="diagnostics" class="row"><span id="diagTitle">实时诊断</span><button class="row" id="diag" aria-label="打开问题列表"></button></div>
</div></section>
<div id="heading" class="row"><h2>消息</h2><span id="count">0</span><span class="fill"></span>
<button id="raw" title="查看完整输出" aria-label="查看完整输出"></button><button id="clear" title="清空已结束的消息">清空</button></div>
<main id="list" aria-label="任务消息" tabindex="0"><div id="empty">暂无消息</div></main>
<footer id="live" hidden><div class="fill"><div id="liveText" role="status" class="cut"></div><progress id="progress" max="100"></progress></div><button id="stop"></button></footer>
<button id="jump" hidden>↓ 最新消息</button>
<script nonce="${nonce}">(${client.toString()})();</script></body></html>`;
}
function client(){
  const api=acquireVsCodeApi(),$=id=>document.getElementById(id),list=$('list'),nodes=new Map();
  const paths={
    download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    fold:'M5 9l7 7 7-7',refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',settings:'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h3m4 0h11M6 4h4v4H6zM14 10h4v4h-4zM6 16h4v4H6z',
    clear:'M3 5h18M4 10h10M5 15h5m5-2 6 6m0-6-6 6',raw:'M4 4h16v16H4zM7 9l3 3-3 3m5 0h5',
    pause:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M10 9v6m4-6v6',running:'M20 12a8 8 0 1 1-8-8',success:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M8 12l3 3 5-6',
    error:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M9 9l6 6m0-6-6 6',warning:'M12 3l10 18H2zM12 9v5m0 3v.2',
    stopped:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M6 18 18 6',info:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M12 11v5m0-9v.3',
    stop:'M5 5h14v14H5z',copy:'M9 9h11v12H9z M5 16H3V3h12v2'};
  function icon(name){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
    p.setAttribute('d',paths[name]);svg.append(p);svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 24 24');return svg;
  }
  function el(parent,tag,cls,text){
    const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;parent.append(n);return n;
  }
  const post=(action,id)=>api.postMessage({action,id});
  const time=t=>new Date(t).toTimeString().slice(0,8);
  let active,chartId='',collapsed=!!api.getState()?.collapsed;
  let memoryFolded=!!api.getState()?.memoryFolded;
  $('memHead').prepend(icon('fold'));
  $('memHead').onclick=()=>{memoryFolded=!memoryFolded;fold();};
  function fold(){
    $('fold').setAttribute('aria-expanded',String(!collapsed));$('dashboard').hidden=collapsed;
    $('memHead').setAttribute('aria-expanded',String(!memoryFolded));$('chart').hidden=memoryFolded;
    api.setState({collapsed,memoryFolded});
  }
  fold();
  for(const key of ['settings','clear','raw','refresh','fold']){
    $(key).prepend(icon(key));$(key).onclick=()=>post(key);
  }
  $('fold').onclick=()=>{collapsed=!collapsed;fold();};
  $('wire').onclick=()=>post('settings');
  $('diag').onclick=()=>post('problems');
  function drawChart(m){
    const serial=JSON.stringify(m);
    if(chartId===serial)return;
    chartId=serial;
    $('memTitle').textContent=m&&!m.published?'当前代码估算':'上次成功编译';
    $('memTime').textContent=m?time(m.time):'';
    $('memTime').title=m?new Date(m.time).toLocaleString()+' · '+m.bytes+' B':'';
    const chart=$('chart');chart.replaceChildren();
    $('memUnit').hidden=!m;
    if(!m){el(chart,'div','sub','按 F7 编译后显示存储占用');return;}
    // Old persisted builds only contained ROM, EDATA and XDATA.
    const values=new Map(m.rows.map(r=>[r.key,r]));
    for(const key of ['Flash','RAM','ROM','XDATA','DATA','IDATA','EDATA','STACK']){
      const r=values.get(key);if(!r)continue;
      const label=key==='STACK'?'堆栈':key,known=Number.isFinite(r.used),valid=known&&r.limit>0;
      const n=valid?r.used/r.limit*100:0;
      const ratio=valid?(n>0&&n<0.1?'<0.1':n.toFixed(n>=10||n===0?0:1))+'%':'';
      const cell=el(chart,'div',key+(!known?' unknown':n>=100?' over':n>=90||r.warning?' high':''));
      const line=el(cell,'div','legend');
      el(line,'b','',label);
      if(key==='STACK')el(line,'span','estimate','估算');
      const size=(r.prefix||'')+(known?r.used:'—');
      const amount=el(line,'span','frac',size);
      if(r.limit!=null)el(amount,'span','cap',' / '+r.limit);
      el(line,'span','ratio',ratio);
      cell.title=[label+'  '+size+(r.limit!=null?' / '+r.limit+' B':'')+(valid?'  ·  '+ratio:''),
        valid&&key!=='EDATA'&&r.used<=r.limit&&r.prefix!=='≥'?
          (key==='STACK'?'按估算余量 ':'分区余量 ')+(r.limit-r.used)+' B':'',r.tip].filter(Boolean).join('\n');
      const bar=el(cell,'progress',valid&&r.used?'':'zero');
      bar.max=valid?r.limit:1;bar.value=valid?r.used:0;
      bar.setAttribute('aria-label',cell.title);
      bar.setAttribute('aria-valuetext',known?amount.textContent+' B':'未取得可靠数据');
    }
    if(values.has('ROM')&&!values.has('STACK'))el(chart,'div','sub','按 F7 更新 DATA、IDATA 及堆栈');
  }
  let current,pending=false,noteTimer;
  const panels={quickMethod:'method',quickClock:'ircHz',quickReset:'resetPin',quickEE:'eepromKiB'};
  const titles={uart:'串口 ISP',usb:'USB ISP',swd:'SWD'};
  function options(id,items,selected,off,hint){
    const box=$(id),key=JSON.stringify(items);
    if(box.dataset.rows!==key){
      box.replaceChildren();
      for(const [v,t,disabled] of items){
        const option=new Option(t,String(v));option.disabled=!!disabled;box.add(option);
      }
      box.dataset.rows=key;
    }
    box.value=String(selected);
    box.title=hint||box.selectedOptions[0]?.textContent||'';
    box.disabled=!!(off||active||pending);
  }
  function say(text,kind){
    const n=$('quickNote');clearTimeout(noteTimer);
    n.hidden=!text;n.textContent=text||'';n.className=kind;
    if(text&&kind==='ok')noteTimer=setTimeout(()=>{n.hidden=true;},1800);
  }
  function drawQuick(s){
    const q=s.quick;$('quick').hidden=!q;if(!q)return;
    const swd=q.method==='swd',usb=q.method==='usb',only=q.methods.length===1;
    const blocked=q.writeBlock||(swd?'SWD 仅写程序，修改上电选项请用 ISP':'');
    const transports=Object.entries(titles).filter(([k])=>!q.swdBlock||k==='uart'||k===q.method);
    options('quickMethod',transports.map(([k,v])=>[k,q.swdBlock&&k!=='uart'?v+' · 暂停':k==='usb'&&q.usbBlock?v+' · 只读':v,!q.methods.includes(k)]),q.method,only,
      q.swdBlock||(only?'此型号仅支持串口 ISP':q.usbBlock||'选择本工程的下载接口，不改变芯片启动设置'));
    $('quickLinkTitle').textContent=swd?'SWD 速率':usb?'USB Writer':'目标串口';
    options('quickLink',q.pick,q.value,!!q.writeBlock,q.writeBlock);
    options('quickClock',[[0,'沿用芯片'],...q.hz],q.ircHz,!!blocked,blocked||(usb?'灰色档位不支持 USB 校准。沿用时芯片频率也需在支持范围内。':'目标上电 IRC 频率'));
    options('quickReset',[['keep','沿用芯片'],['reset','低电平复位'],['io','普通 I/O']],q.resetPin,!!blocked,blocked);
    const ee=[[0,'沿用分区']];
    for(let n=q.step;n<q.total;n+=q.step)ee.push([n,n+' KiB']);
    options('quickEE',ee,q.eepromKiB,!!blocked,blocked||'重新分区可能丢失数据，下载前请备份');
    $('quickMode').hidden=only&&!q.accessBlock;$('quickMode').disabled=!!active||pending;
    $('quickMode').textContent=q.accessBlock?'改用串口…':'初始化芯片';
    $('quickMode').title=q.accessBlock||'通过串口写入目标芯片的下载模式';
    const ok=!q.writeBlock&&!q.ispUnavailable&&(s.device?.level==='ok'||s.device?.label==='串口在位');
    $('quickFlash').disabled=!!active||pending||!ok;
    $('quickFlash').title=q.ispUnavailable||(ok?'立即编译并覆盖程序 · Ctrl+F7':'请连接并选择设备，然后刷新');
    const hint=$('quickHint');
    hint.textContent=swd?(s.lastIsp?'上次通过'+s.lastIsp.from+' 写入，请核对仿真模式':'仅写程序，硬件选项沿用'):
      (q.eepromKiB?'重新分区前请备份。':'')+(only?'设置自动保存':'ISP 写入会退出 SWD 仿真');
    hint.title=swd?'速率是 SWD 通信速度，与主频无关。':'切换下拉框只保存工程设置。点击下载会覆盖程序并写入所选硬件参数。';
    hint.className=swd&&!s.lastIsp||only&&!q.eepromKiB?'sub':'warn';
    if(q.writeBlock){
      hint.textContent=q.accessBlock?'原接口已暂停，设置未更改':'USB ISP 仅可读取 · 已保护程序区';
      $('quickFlash').title=hint.title=q.writeBlock;hint.className='warn';
    }else if(q.ispUnavailable){
      hint.textContent='ISP 已暂停 · 可按 F7 编译，手动刷新串口';
      hint.title=q.ispUnavailable;hint.className='warn';
    }
    const box=$('quickFault'),f=s.fault;
    box.hidden=!f;
    if(f){
      box.querySelector('summary').textContent='上次 SWD 失败 · '+f.khz+' kHz · '+time(f.time);
      box.querySelector('span').textContent=f.stage+' · '+f.detail;
      box.title=new Date(f.time).toLocaleString();
    }else box.open=false;
  }
  function change(action,id){
    const q=current?.quick;if(!q||pending||active)return;
    const field=id==='quickLink'?q.link:panels[id];
    const value=id?(['ircHz','eepromKiB','swdKHz'].includes(field)?Number($(id).value):$(id).value):undefined;
    pending=true;say(action==='quickChange'?'正在保存…':'','sub');
    for(const n of $('quick').querySelectorAll('select, button'))n.disabled=true;
    api.postMessage({action,token:q.token,field,value});
  }
  for(const id of [...Object.keys(panels),'quickLink'])$(id).onchange=()=>change('quickChange',id);
  $('quickMode').onclick=()=>change('quickMode');
  $('quickFlash').prepend(icon('download'));
  $('quickFlash').onclick=()=>change('quickFlash');

  function overview(s){
    current=s;
    $('chip').textContent=s.target||'工程概览';
    $('project').textContent=s.project;$('project').title=s.project;
    $('settings').disabled=!!active||!s.project;
    $('refresh').disabled=!!active||!s.project||s.scanning;
    $('refresh').classList.toggle('busy',!!s.scanning);
    $('refresh').title=s.checked?'重新检测 · 上次 '+time(s.checked):'刷新设备状态';
    $('emptyProject').hidden=!!s.config;$('board').hidden=!s.config;
    if(!s.config){$('emptyProject').textContent=s.problem||(s.reading?'读取设置…':'请打开或选择单片机工程。');return;}
    const d=s.device||{level:'off',label:'待检测',detail:''};
    $('method').textContent=s.config.link;$('param').textContent=s.config.setting;
    $('wire').title=s.config.link+' · '+s.config.setting+'\n'+(d.hint||d.detail)+'\n点击打开下载模式';
    $('wire').disabled=!!active;
    if(s.settingsTitle)$('wire').title=s.settingsTitle;
    $('status').textContent=d.label;$('status').className=d.level;
    $('detail').textContent=s.debugLink?'本次通过 SWD 调试':d.detail;
    $('detail').title=d.detail+(d.hint?' · '+d.hint:'');
    drawQuick(s);drawChart(s.latest);
    const check=s.diagnosis||{text:'等待源文件',kind:'off'};
    $('diagTitle').textContent=check.title||'实时诊断';
    const el=$('diag');el.className='row '+check.kind;el.title=[check.detail,'查看问题 · Ctrl+Shift+M'].filter(Boolean).join('\n');
    el.replaceChildren(icon(({ok:'success',error:'error',warn:'warning',run:'running'})[check.kind]||'info'),check.text);
  }
  function render(m){
    const a=nodes.get(m.id)||el(list,'article'),old=a.querySelector('details'),opened=old?.open,scroll=a.querySelector('pre')?.scrollTop||0;
    a.replaceChildren();a.className=m.kind;
    const h=el(a,'div','row head');h.title=(m.dir||m.project)+' · '+m.title;
    el(h,'span','mark').append(icon(m.paused&&m.kind==='running'?'pause':m.kind));
    el(h,'span','name cut fill',m.kind==='info'?'环境与配置':m.title);
    el(h,'time','',time(m.time)+(m.done?' · '+((m.done-m.time)/1000).toFixed(1)+'s':''));
    const copy=el(h,'button','copy');copy.title='复制日志';copy.setAttribute('aria-label',copy.title);copy.append(icon('copy'));
    copy.onclick=()=>{post('copy',m.id);copy.replaceChildren(icon('success'));setTimeout(()=>copy.replaceChildren(icon('copy')),1200);};
    if(m.project&&m.project!==$('project').textContent)el(a,'div','sub cut',m.project);
    el(a,'div','desc',m.text||'准备中');
    if(m.note&&m.note!==m.text)el(a,'div','sub',m.note);
    if(m.error&&!m.problems.some(p=>!p.warning))el(a,'div','err',m.error);
    for(const text of m.notices||[])el(a,'div','issue warn',text);
    m.problems.forEach((p,index)=>{
      const b=el(a,'button',p.warning?'issue warn':'issue');
      el(b,'strong','',p.file+' · 第 '+p.line+' 行');b.append(p.message);b.title='打开对应代码';
      b.onclick=()=>api.postMessage({action:'locate',id:m.id,index});
    });
    if(m.log.trim()&&m.log.trim()!==m.text){
      const details=el(a,'details');details.open=opened;
      el(details,'summary','','详细日志');const pre=el(details,'pre','',m.log.trim());pre.scrollTop=scroll;
    }
    nodes.set(m.id,a);
  }
  function follow(){return list.scrollHeight-list.scrollTop-list.clientHeight<40;}
  const jump=()=>{list.scrollTop=list.scrollHeight;$('jump').hidden=true;};
  $('jump').onclick=jump;list.onscroll=()=>{$('jump').hidden=follow();};
  $('stop').onclick=()=>{if(active)post('stop',active);};
  window.addEventListener('message',e=>{
    const s=e.data;if(s.type==='overview'){overview(s);return;}
    if(s.type==='quickReply'){
      pending=false;if(current)drawQuick(current);
      say(s.note,s.error?'error':s.note?.length>10?'warn':'ok');return;
    }
    if(!['reset','patch'].includes(s.type))return;
    const near=follow()||!nodes.size||(s.type==='reset'&&s.first===s.active),top=list.scrollTop;
    if(active!==s.active){active=s.active;if(current)overview(current);}
    for(const [id,a] of nodes)if(!s.first||id<s.first){a.remove();nodes.delete(id);}
    for(const m of s.messages)render(m);
    $('count').textContent=nodes.size;$('clear').disabled=nodes.size<=(active?1:0);$('empty').hidden=nodes.size>0;
    const running=s.messages.find(x=>x.id===active);
    $('live').hidden=!running;
    if(running){
      const b=$('stop');b.disabled=!!running.stopping;b.replaceChildren(icon('stop'),running.stopping?'正在停止':'停止');
      b.title='停止'+running.title+' · Shift+F5';
      $('liveText').textContent=running.text||running.title;$('liveText').title=running.title+' · '+running.project+'\n'+running.text;
      $('progress').hidden=!Number.isFinite(running.percent);
      if(!$('progress').hidden)$('progress').value=running.percent;
    }
    if(near||!nodes.size)jump();else{list.scrollTop=top;$('jump').hidden=follow();}
  });
  post('ready');
}
module.exports={html};
