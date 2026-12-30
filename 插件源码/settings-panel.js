'use strict';
const {randomBytes}=require('node:crypto');
function html(){
const nonce=randomBytes(20).toString('hex');
return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none';">
<style nonce="${nonce}">
:root{--line:var(--vscode-widget-border,var(--vscode-panel-border,#8885));--muted:var(--vscode-descriptionForeground);--blue:var(--vscode-textLink-foreground);--back:var(--vscode-editor-background);--warn:var(--vscode-editorWarning-foreground);--fill:color-mix(in srgb,var(--vscode-foreground) 3%,var(--back))}
*{box-sizing:border-box}body{padding:0;margin:0;font:var(--vscode-font-size,13px)/1.55 var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);background:var(--back)}
[hidden]{display:none!important}button,input,select{font:inherit;color:inherit}button,select,input[type=number]{border-radius:4px;border:1px solid var(--vscode-contrastBorder,transparent);padding:5px 10px;min-height:31px}
select,input[type=number]{width:100%;min-width:0;padding-inline:8px;background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);border-color:var(--vscode-dropdown-border,var(--line));text-overflow:ellipsis}
button{cursor:pointer;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);white-space:nowrap}
button:hover{background:var(--vscode-button-secondaryHoverBackground)}
button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground);font-weight:600}
button.primary:hover{background:var(--vscode-button-hoverBackground)}
button.link{color:var(--blue);padding:3px 4px;background:transparent}button.link:hover{text-decoration:underline}
button:disabled{cursor:default;opacity:.55}button:focus-visible,select:focus-visible,input:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
#app{max-width:850px;padding:22px 24px 0;margin:auto;min-height:100vh;display:flex;flex-direction:column}
header,.row,.tools,nav,.name{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header,.row{justify-content:space-between}h1,h2,p{margin:0}h1{font-size:21px;font-weight:600;letter-spacing:.3px}
h2{font-size:14px;font-weight:600}.note,small,#saved{font-size:12px;color:var(--muted);overflow-wrap:anywhere}
#project{overflow-wrap:anywhere;max-width:100%;margin-top:3px}
#chip{background:var(--vscode-badge-background);color:var(--vscode-badge-foreground);border-radius:5px;font-size:12px;font-family:var(--vscode-editor-font-family,monospace);padding:3px 8px}
#saved{margin-right:auto}
nav{border-bottom:1px solid var(--line);margin:16px 0 2px;gap:6px}
nav button{display:flex;align-items:center;justify-content:center;gap:7px;padding:9px 13px;background:transparent;border-radius:3px 3px 0 0;border-bottom:2px solid transparent;color:var(--muted)}
nav button:hover{background:var(--vscode-list-hoverBackground);color:var(--vscode-foreground)}
nav button[aria-pressed=true]{color:var(--blue);border-bottom-color:var(--vscode-focusBorder);background:color-mix(in srgb,var(--blue) 8%,transparent);font-weight:600}
nav button:last-child{margin-left:auto}
svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;flex:none}
fieldset{padding:0;border:0;min-width:0;margin:0;display:grid;gap:13px}
section{border:1px solid var(--line);padding:13px 17px 15px;border-radius:7px;background:var(--fill)}
section h2{display:flex;gap:8px;align-items:center}h2 svg{color:var(--blue)}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(156px,100%),1fr));margin:10px 0}
.single{grid-template-columns:1fr}.serial{grid-template-columns:minmax(0,2fr) minmax(134px,1fr)}
label{display:block;min-width:0}label>span{display:block;margin-bottom:5px}
.modeOptions{display:grid;gap:10px;grid-template-columns:repeat(3,minmax(0,1fr));margin:11px 0 9px}
.modeChoice{display:flex;align-items:center;gap:9px;cursor:pointer;border:1px solid var(--line);background:var(--back);border-radius:5px;padding:11px 12px}
.modeChoice:hover{border-color:var(--muted)}
.modeChoice:has(:checked){border-color:var(--vscode-focusBorder);background:color-mix(in srgb,var(--blue) 10%,var(--back))}
.modeChoice:has(:checked) strong{color:var(--blue)}
.modeChoice input{margin:0;appearance:none;width:15px;height:15px;flex:none;border:1.5px solid var(--muted);border-radius:50%;background:var(--back)}
.modeChoice input:checked{border-color:var(--blue);background:var(--blue);box-shadow:inset 0 0 0 3px var(--back)}
.modeChoice:has(input:disabled){cursor:not-allowed;opacity:.55}
.modeChoice:has(:focus-visible){outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
@media(forced-colors:active){.modeChoice input{appearance:auto}}
.modeChoice span{margin:0}.modeChoice small{display:block;font-size:11px;margin-top:1px}
.modeChoice strong{font-weight:600}
.step{color:var(--blue);font:600 12px var(--vscode-editor-font-family,monospace);border-right:1px solid var(--line);padding-right:9px}
#boot .row small,#basic .note,#boot .note{font-size:12px}
#pinBox{display:grid;grid-template-columns:auto minmax(100px,225px);gap:12px;align-items:center;margin:12px 0 6px;justify-content:start}
#pinBox span{margin:0}#basic .note:empty,#cfgError:empty{display:none}
#optionHead{cursor:pointer;padding:9px 2px;font-weight:600}#optionHead:focus-visible{outline:1px solid var(--vscode-focusBorder)}
#optionHead small{font-weight:400;margin-inline-start:9px}
#route{margin-right:auto;min-width:0}#route strong{color:var(--blue);font-weight:600;overflow-wrap:anywhere}#route small{display:block;margin-top:2px}
#status{min-width:0}
@media(max-width:595px){.modeChoice{padding:8px;gap:6px}.modeChoice small{display:none}.modeOptions{gap:6px}}
@media(max-width:410px){.modeOptions{grid-template-columns:1fr}#pinBox{display:block}#pinBox span{margin:0 0 4px}.modeChoice small{display:inline;margin-left:9px}}
@media(max-width:340px){nav{grid-template-columns:repeat(2,minmax(0,1fr))}nav button{white-space:normal;font-size:12px;gap:4px;padding:8px 2px}nav button svg{display:none}#actions{flex-wrap:wrap}#actions button{white-space:normal}#fields{gap:9px}}
#meter{height:5px;background:var(--vscode-progressBar-background);border-radius:8px;margin:13px 0 6px;display:flex;justify-content:flex-end;overflow:hidden}
#meter i{background:var(--warn)}.quiet{color:var(--muted)}#boot{border-color:color-mix(in srgb,var(--blue) 45%,var(--line))}

.detail{color:var(--blue);font-size:12px;line-height:1.65;margin-top:6px}.warn{color:var(--warn)}
#tools{margin-top:8px}#body{flex:1}footer{position:sticky;bottom:0;z-index:1;padding:12px 0 16px;margin-top:18px;border-top:1px solid var(--line);background:var(--back)}
#status{font-size:12px;flex:1;min-width:min(100%,165px);overflow-wrap:anywhere}#stop{color:var(--vscode-debugIcon-stopForeground);border:1px solid currentColor;background:transparent}
.error{color:var(--vscode-errorForeground)}.ok{color:var(--vscode-testing-iconPassed,var(--blue))}
#diag{margin-top:17px}#swdHelp,#ispWarning{margin-top:7px}#status:empty{display:none}#actions{margin-left:auto}
@media(max-width:595px){#app{padding:14px 13px 0}nav{gap:0}nav button{padding:9px;flex:1}section{padding:11px 12px}footer{padding:9px 0}#actions{margin-left:auto}.row,.tools{gap:6px}#status{flex-basis:100%}}
@media(max-width:440px){nav{display:grid;grid-template-columns:1fr 1fr}nav button:last-child{margin:0}.serial{grid-template-columns:minmax(0,1fr)}#app{padding-inline:9px}.grid{gap:8px}footer{position:static}.tools{gap:5px}.name{gap:6px}}
</style></head><body>
<main id="app" hidden>
<header><div><div class="name"><h1 id="title">下载模式</h1><span id="chip"></span></div><p id="project" class="note"></p></div>
<div class="tools"><button class="link" id="reload">重新载入</button><button class="link" id="log">STC 概览 ↗</button></div></header>
<div id="body">
<fieldset id="fields">
<div id="normal">
<nav aria-label="下载方式">
<button data-tab="uart"><svg viewBox="0 0 24 24"><path d="M7 3v5m10-5v5M4 8h16v3a8 8 0 0 1-16 0zM12 19v3"/></svg>串口 ISP</button>
<button data-tab="usb"><svg viewBox="0 0 24 24"><path d="M12 20V3m-3 3 3-4 3 4M12 16l-6-4V9m6 4 6-4V6"/><circle cx="6" cy="8" r="1.5"/><path d="M17 4h3v3h-3z"/><circle cx="12" cy="20" r="2"/></svg>USB ISP</button>
<button data-tab="swd"><svg viewBox="0 0 24 24"><path d="M5 5h14v14H5zM9 9h6v6H9zM9 5V2m6 3V2M9 22v-3m6 3v-3M2 9h3m-3 6h3m14-6h3m-3 6h3"/></svg>SWD</button>
<button data-tab="init"><svg viewBox="0 0 24 24"><path d="M3 7h17l-4-4m5 14H4l4 4"/></svg>初始化芯片</button>
</nav></div>
<section id="basic" hidden>
<div class="row"><h2><span class="step">01</span>本次串口连接</h2><div class="tools"><small id="cfgCount"></small><button id="cfgScan">刷新串口</button></div></div>
<div class="grid serial">
<label><span>本次配置目标所在串口</span><select id="cfgPort"></select></label>
<label><span title="握手与校准固定使用 2400 bps，校准成功后才切换至此速率">写入波特率（握手 2400）</span><select id="cfgBaud"></select></label>
<label id="cfgManualPort" hidden><span>指定 COM 号</span><input id="cfgCom" type="number" min="1" max="9999" placeholder="例如 16"></label>
<label id="cfgManualSpeed" hidden><span>自定义波特率</span><input id="cfgSpeed" type="number" min="1200" max="3000000"></label>
</div>
<p class="note" id="cfgHint"></p>
<p class="warn" id="cfgError"></p>
</section>
<section id="boot" hidden>
<div class="row"><h2 id="targetTitle"><span class="step">02</span>初始化后的下载模式</h2><small>单选 · 重新上电后验证</small></div>
<div class="modeOptions" role="radiogroup" aria-labelledby="targetTitle">
<label class="modeChoice"><input type="radio" name="targetMode" value="uart"><span><strong>串口 ISP</strong><small>串口下载</small></span></label>
<label class="modeChoice" id="usbChoice"><input type="radio" name="targetMode" value="usb"><span><strong id="usbLabel">USB ISP</strong><small id="usbCaption">原生 USB 下载</small></span></label>
<label class="modeChoice"><input type="radio" name="targetMode" value="swd"><span><strong>SWD</strong><small>Link1D 下载与调试</small></span></label>
</div>
<label id="pinBox" hidden><span>SWD 引脚组</span><select id="pins"></select></label>
<p class="detail" id="next"></p>
<p class="note" id="draftHint"></p>
</section>
<section id="conn">
<div class="row"><h2 id="connTitle">连接设备</h2><div class="tools"><small id="count"></small><button id="scan">刷新设备</button></div></div>
<div id="uart">
<div class="grid serial"><label><span>串口</span><select id="port"></select></label>
<label><span title="握手与校准固定使用 2400 bps，校准成功后才切换至此速率">写入波特率（握手 2400）</span><select id="baud"></select></label></div>
<label id="manualPort" hidden><span>指定串口号（COM 后的数字）</span><input type="number" min="1" max="9999" id="com" placeholder="例如 15"></label>
<label id="manualSpeed" hidden><span>自定义波特率</span><input type="number" id="speed" min="1200" max="3000000"></label>
<p class="note" id="portInfo"></p>
</div>
<div id="usb" hidden>
<div class="grid single"><label><span>STC USB Writer</span><select id="usbPath"></select></label></div>
<p id="usbTip" class="note"></p></div>
<p id="scanError" class="warn"></p>
</section>
<section id="swd" hidden>
<div class="row"><h2>Link1D · SWD</h2><small>独立 HID · 写后重连读回</small></div>
<div class="grid">
<label id="modelBox" hidden><span>目标型号</span><select id="model"></select></label>
<label><span>SWD 速度</span><select id="swdKHz"></select></label>
<label id="modeBox"><span>写入方式</span><select id="swdMode"><option value="diff">差分下载</option><option value="first">首次完整下载</option></select></label>
<label id="reserveBox"><span>额外保护 EEPROM</span><select id="reserve"></select></label>
</div><p id="swdNote" class="note"></p>
<div class="tools" id="tools"><button id="probe">识别芯片</button><button id="inspect">读取硬件参数</button></div>
<p class="note" id="swdHelp">检测会短暂复位或暂停目标，不写入 Flash。请先退出其他调试会话。</p>
</section>
<div id="tip"><div class="row"><span class="note" id="saved"></span><button class="link" id="jump">通过串口初始化芯片 →</button></div>
<p id="notice" class="note warn"></p></div></fieldset>
</div>
<footer class="row"><div id="route" hidden><strong id="routeText"></strong><small>写入会覆盖板上程序，请先备份。</small></div><p id="status" role="status" aria-live="polite"></p><div id="actions" class="tools">
<button id="stop" hidden>■ 停止</button><button class="primary" id="save">保存工程模式</button><button id="debug">源码调试</button>
<button class="primary" id="write" hidden>通过串口初始化</button></div></footer>
</main>
<script nonce="${nonce}">(${client.toString()})();</script></body></html>`;
}
function client(){
  const api=acquireVsCodeApi(),$=id=>document.getElementById(id);
  const show=(id,yes)=>{$(id).hidden=!yes;},value=id=>$(id).value,num=id=>Number(value(id));
  const say=(text,kind='')=>{$('status').className=kind;$('status').textContent=text;};
  const post=(action,data={})=>api.postMessage({action,...data});
  const tabs=[...document.querySelectorAll('[data-tab]')];
  const targets=[...document.querySelectorAll('input[name="targetMode"]')];
  const speeds=[1200,2400,4800,9600,19200,38400,57600,115200,230400,460800,921600,1000000,1500000,2000000,3000000];
  const ui={uart:'串口 ISP',usb:'USB ISP',swd:'SWD'};
  let model,tab='',list={ports:[],hid:[]},base,busy=false,support=false,dirty=false;
  function fill(id,rows,selected){
    const box=$(id);box.replaceChildren();
    for(const [v,t] of rows)box.add(new Option(t,String(v)));
    box.value=String(selected);
  }
  function choices(kiB,step,label){
    const rows=[[0,label]];
    for(let n=step;n<=kiB;n+=step)rows.push([n,n+' KiB']);
    return rows;
  }
  function port(){return value('port')==='custom'?(value('com')?'COM'+value('com'):''):value('port');}
  function configPort(){
    return value('cfgPort')==='custom'?(value('cfgCom')?'COM'+value('cfgCom'):''):value('cfgPort');
  }
  function portRows(portChoice){
    const ports=[['','请选择串口'],...list.ports.map(p=>[p.port,p.port+'  ·  '+p.name+'  '+p.type])];
    if(portChoice&&portChoice!=='custom'&&!list.ports.some(x=>x.port===portChoice))ports.push([portChoice,portChoice+'  ·  未连接']);
    ports.push(['custom','手动指定 COM 号…']);
    return ports;
  }
  function wire(portChoice,usbPath,configChoice=value('cfgPort')){
    fill('port',portRows(portChoice),portChoice);
    fill('cfgPort',portRows(configChoice),configChoice);
    $('cfgCount').textContent=list.ports.length+' 个串口';
    const writers=[['','自动匹配唯一设备'],...list.hid.map((d,i)=>[d.path,(i+1)+' · '+d.name+' · '+d.path])];
    if(usbPath&&!list.hid.some(h=>h.path===usbPath))writers.push([usbPath,'已保存的设备未连接']);
    fill('usbPath',writers,usbPath);
    $('count').textContent='串口 '+list.ports.length+(model.swdBlock?'':list.ispUnavailable?'  ·  USB 未检测':'  ·  USB '+list.hid.length);
  }
  function assign(c){
    base={...c};dirty=false;
    $('speed').value=c.baud;
    $('baud').value=speeds.includes(c.baud)?c.baud:'custom';
    $('com').value=c.port.slice(3);
    for(const id of ['swdKHz','swdMode'])$(id).value=c[id];
    $('reserve').value=c.swdReserveKiB||0;
    $('cfgSpeed').value=c.baud;
    $('cfgBaud').value=speeds.includes(c.baud)?c.baud:'custom';
    $('cfgCom').value=c.port.slice(3);
    wire(c.port,c.usbPath,c.port);
    for(const radio of targets){
      radio.disabled=radio.value==='usb'&&!!model.usbBlock;
      radio.checked=!radio.disabled&&radio.value===c.method;
    }
    tab='';
    $('saved').textContent='工程设置 · '+ui[c.method]+(c.method==='uart'&&c.port?'  '+c.port:'');
  }
  function current(){
    if(tab==='init')return {...base,method:'uart',port:configPort(),usbPath:'',
      baud:value('cfgBaud')==='custom'?num('cfgSpeed'):num('cfgBaud'),
      ircHz:0,resetPin:'keep',eepromKiB:0};
    const c={...base,method:tab,port:port(),usbPath:value('usbPath'),
      baud:value('baud')==='custom'?num('speed'):num('baud'),swdMode:value('swdMode'),swdKHz:num('swdKHz')};
    if(tab==='usb'&&c.ircHz&&!model.usbHz.includes(c.ircHz))c.ircHz=0;
    if(support)c.swdReserveKiB=num('reserve');
    return c;
  }
  function setting(){
    const mode=targets.find(r=>r.checked&&!r.disabled)?.value;
    return mode==='swd'?{mode,pins:num('pins')}:{mode};
  }
  function select(id){
    if(!model||busy)return;
    if(model.diag){
      show('normal',false);show('tip',false);show('conn',false);show('swd',true);
      show('modeBox',false);show('reserveBox',false);show('modelBox',id!=='probe');show('inspect',id!=='probe');
      show('write',false);show('save',false);show('debug',false);
      $('title').textContent='Link1D 检测';$('project').textContent='请选择连接速度，然后开始检测。';$('chip').textContent='SWD';
      $('swdNote').textContent='先识别型号，再选择对应型号读取寄存器和分区。';return;
    }
    tab=support?(id||tab||base.method):'uart';
    for(const b of tabs){b.hidden=!support&&b.dataset.tab!=='uart';b.setAttribute('aria-pressed',String(tab===b.dataset.tab));}
    draw();

  }
  function draw(){
    if(!model||model.diag)return;
    const c=current(),ch=setting(),init=tab==='init',swd=tab==='swd',usb=tab==='usb';
    const useSwd=ch.mode==='swd',useUsb=ch.mode==='usb';
    show('basic',init);show('boot',init);show('pinBox',init&&useSwd);
    show('conn',!swd&&!init);show('uart',tab==='uart');show('usb',usb);
    show('swd',swd);
    show('saved',!init);
    show('tools',swd);show('swdHelp',swd);show('jump',support&&!init);
    show('manualPort',value('port')==='custom');show('manualSpeed',value('baud')==='custom');
    show('cfgManualPort',value('cfgPort')==='custom');show('cfgManualSpeed',value('cfgBaud')==='custom');
    const device=list.ports.find(d=>d.port===c.port);
    const description=device?[device.type,device.usb,device.bluetooth?'请确认蓝牙串口用途':''].filter(Boolean).join(' · '):c.port?'所选串口未连接':'接好串口后刷新列表';
    $('portInfo').textContent=description+(model.target==='STC8A8K64D4'?
      '。等串口就绪后按一次复位键并松开。复位脚作 I/O 时请给目标板断电再上电。':'。等到握手提示再冷启动目标板。');
    $('connTitle').textContent=usb?'原生 USB 接口':'串口连接';
    show('route',init);
    if(init){
      $('cfgHint').textContent=description+'。本次通过串口写入配置，看到握手提示后再冷启动目标板。';
      $('draftHint').textContent='工程当前设置为 '+ui[base.method]+'。写入成功后切换，实际模式需重新上电验证。';
      $('routeText').textContent=(c.port||'待选串口')+' 配置 → '+(ui[ch.mode]||'待选模式')+(useSwd?' · '+model.pins[ch.pins]:'');
      $('next').textContent=!ch.mode?'请选择初始化后的下载模式。':useSwd?'关闭 USB ISP。'+model.swds[ch.pins]:
        useUsb?'退出 SWD 仿真。'+model.usbGuide:
        '关闭 USB ISP 和 SWD 仿真。重新上电后，使用本次所选串口下载。';
    }
    $('usbTip').textContent=model.usbBlock||model.usbGuide+' USB ISP 用于下载，源码调试通过 Link1D。';
    $('usbPath').disabled=!!model.usbBlock;
    $('swdNote').textContent='仅写程序，主频、复位脚和分区保持不变。'+
       '额外保护从'+(model.target.startsWith('STC32G')?'低地址向上':'程序区末尾向下')+'，实际以更大的保护范围为准。';
    const unavailable=!swd&&list.ispUnavailable;
    const tip=init?'初始化会编译并覆盖程序。主频、复位脚与 EEPROM 分区沿用芯片当前值。':
      !support?'此型号仅支持串口 ISP。主频、复位脚及 EEPROM 请在右侧 STC 概览中调整。':
      swd?'保存仅切换工程接口，需使用已启用 SWD 仿真的芯片。':
      usb&&base.ircHz&&!model.usbHz.includes(base.ircHz)?'原主频档位不支持 USB，保存后将沿用芯片主频。':
      '保存仅切换工程接口，不会写入芯片。硬件参数请在右侧 STC 概览中调整。';
    const readOnly=usb&&model.usbBlock;
    const legacy=model.swdBlock&&base.method!=='uart';
    $('save').textContent=legacy?'保存并改用串口 ISP':'保存工程模式';
    $('save').disabled=busy||!!(legacy&&!c.port);
    const evidence=swd||init&&useSwd?model.swdEvidence:'';
    $('notice').textContent=[model.notice,model.swdBlock||(readOnly?'可刷新 USB 设备列表。读取参数请使用 CLI 的 params read。':tip),
      legacy&&'旧工程接口仍为 '+ui[base.method]+'。保存仅修改工程配置，不切换芯片。下载前请核对原硬件选项和实际启动模式。',
      init&&model.usbBlock,evidence].filter(Boolean).join(' ');
    $('notice').className=init||model.notice||readOnly||evidence||model.swdBlock?'note warn':'note';
    $('portInfo').textContent=unavailable?'当前只列出系统串口。':description;
    if(unavailable)$('cfgHint').textContent='ISP 不可用，无法写入下载模式。';
    show('save',!init&&!readOnly);show('debug',swd);show('write',init);
    $('write').disabled=busy||!init||!!unavailable||!ui[ch.mode]||!device?.signature;
    $('write').title=unavailable||(!device?'请选择已连接的配置串口':'编译当前工程，通过串口写入程序和模式');
  }
  function lock(on){
    busy=on;$('fields').disabled=on;$('reload').disabled=on;
    for(const n of ['save','debug','write'])$(n).disabled=on;
    if(!on){show('stop',false);if(model?.diag)select(model.focus);else draw();}
  }
  function submit(action){
    if(busy)return;
    if(action==='reload'&&dirty){say('重新载入会放弃未保存的修改，再按一次确认。','warn');dirty=false;return;}
    const config=current();
    const data={target:value('model'),khz:num('swdKHz'),config,
      signature:list.ports.find(d=>d.port===config.port)?.signature};
    if(action==='prepare'){
      if(tab!=='init'||$('write').disabled)return;
      data.choice=setting();
    }
    if(action==='save'&&model.usbBlock&&config.method==='usb')return;
    if(action==='save'&&model.swdBlock&&base.method!=='uart')action='saveUart';
    lock(true);say('正在处理，请查看 STC 消息…');post(action,data);
  }
  function init(m){
    model=m;support=m.models.includes(m.target);$('app').hidden=false;
    if(m.usbBlock&&!m.swdBlock){
      $('usbChoice').title=m.usbBlock;
      $('usbLabel').textContent='USB ISP · 只读';
      $('usbCaption').textContent='不可切入此模式';
      const usb=tabs.find(b=>b.dataset.tab==='usb');
      usb.title=m.usbBlock;
      usb.append(' · 只读');
    }
    $('chip').textContent=m.target;$('project').textContent=m.project||'';
    fill('model',m.models.map(t=>[t,t]),m.target);
    for(const id of ['baud','cfgBaud'])fill(id,[...speeds.map(x=>[x,x]),['custom','自定义…']],m.saved.baud);
    fill('swdKHz',m.speeds.map(n=>[n,n+' kHz']),m.saved.swdKHz);
    fill('pins',m.pins.map((p,i)=>[i,p]),0);
    const k=m.chip.rom/1024,step=m.chip.step/1024;
    fill('reserve',choices(m.target.startsWith('STC32G')?k-64:k-step,step,'仅按实测分区保护'),0);
    assign(m.saved);select(m.focus);
    if(!m.diag)say(m.swdBlock&&m.saved.method!=='uart'?'原设置尚未更改。':'日常下载请使用工具栏或 Ctrl+F7。');
  }
  for(const el of tabs)el.onclick=()=>{select(el.dataset.tab);say('');};
  $('fields').oninput=()=>{dirty=true;say(tab==='init'?'':'有未保存的修改。');draw();};
  $('fields').onchange=()=>draw();
  $('scan').onclick=$('cfgScan').onclick=()=>{
    $('scan').disabled=$('cfgScan').disabled=true;
    $('count').textContent=$('cfgCount').textContent='检测中…';post('scan');
  };
  $('jump').onclick=()=>{select('init');say('');window.scrollTo(0,0);};
  $('write').onclick=()=>submit('prepare');
  $('log').onclick=()=>post('log');$('stop').onclick=()=>{post('stop');say('正在安全停止…');};
  for(const id of ['save','reload','debug','probe','inspect'])$(id).onclick=()=>submit(id);
  window.addEventListener('message',({data:m})=>{
    if(m.type==='init')init(m);
    else if(m.type==='devices'){
      $('scan').disabled=$('cfgScan').disabled=false;$('scanError').textContent=$('cfgError').textContent=m.error||m.ispUnavailable||'';
      list=m.error?{ports:[],hid:[]}:m;wire(value('port'),value('usbPath'));draw();
    }else if(m.type==='focus'){if(m.focus){model.focus=m.focus;select(m.focus);}if(!busy)post('scan');}
    else if(m.type==='external'){
      if(dirty||busy){say('右栏已更改工程设置。此页的草稿已保留，请核对后重新载入。','warn');return;}
      const was=tab;assign(m.config);select(was==='init'?'init':m.config.method);
      post('synced',{stamp:m.stamp});say('已同步右栏的设置。');
    }
    else if(m.type==='saved'){assign(m.config);model.notice='';busy=false;select(base.method);lock(true);}
    else if(m.type==='running'){show('stop',true);say('任务进行中，详细进度见 STC 消息。');}
    else if(m.type==='done'){lock(false);say(m.message,m.error?'error':'ok');}
  });
  post('ready');
}
module.exports={html};

