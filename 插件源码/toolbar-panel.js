'use strict';
const {randomBytes}=require('node:crypto');
// The HTML uses only static strings. Workspace names and port values arrive as textContent.
const groups=[
 [
  ['check','检查','检查语法和存储占用','M14 2H5a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h9 M13 2v6h6L13 2 M19 8v3 M7 12h5 M7 16h3 M13 17l3 3 6-7'],
  ['build','编译','编译为 HEX  ·  F7','M13 11 4.8 20A1.9 1.9 0 0 1 2 17.3L11 9 M9 7l2-2c2.3-2.4 5-2.7 7.3-2L15 6.2l4 4 1.2-1.1 2 2-4.9 4.9-2-2 1.1-1.2L10.6 7z'],
  ['flash','下载','编译并写入目标板  ·  Ctrl+F7','M12 2v12 M7 9l5 5 5-5 M5 12H3v8a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-8h-2 M16 17h1'],
  ['debug','调试','启动源码调试  ·  F5','M3 20V4l12 7 M14 14h6v4a3 3 0 0 1-6 0z M15 14a2 2 0 0 1 4 0 M12 12l2 2 M20 14l2-2 M12 17h2 M20 17h2 M12 21l2-2 M20 19l2 2 M3 20l7-4']
 ],
 [
  ['serialMonitor','串口助手','打开独立串口收发窗口','M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M7 9l3 3-3 3 M13 15h4'],
  ['generateCode','代码生成','为当前工程生成软件延时、GPIO、定时器、ADC、PWM、串口或 SPI C 代码','M7 6l-6 6 6 6M17 6l6 6-6 6M14 3l-4 18'],
  ['downloadMode','下载模式','切换工程接口或通过串口初始化芯片','M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4']
 ],
 [
  ['newProject','新建工程','新建单片机工程','M3 19V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1 M9 13h6 M12 10v6'],
  ['import','导入工程','打开已有助手工程、最近工程或导入外部工程','M9 7V4h11v16H9v-3 M2 12h13 M11 8l4 4-4 4'],
  ['newModule','新建模块','添加配套的 .c 和 .h 文件','M8 3h9l4 4v8H8z M17 3v4h4 M5 7H3v13h10v-2 M12 10h5 M14.5 7.5v5'],
  ['manage','工程管理','管理分组、文件、头文件搜索顺序和链接库','M3 19V5a1 1 0 0 1 1-1h5l3 3h8v4 M3 19h6 M7 11h4 M7 15h2 M12 21l1-4 7-7 3 3-7 7z M18 12l3 3']
 ]
];
const actions=groups.flat().map(x=>x[0]);
function html(){
 const nonce=randomBytes(18).toString('base64');
 const icons=groups.map(row=>'<div class="row">'+row.map(([key,label,tip,d])=>
    '<button disabled class="action" data-action="'+key+'" aria-label="'+tip+'" title="'+tip+'">'+
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg><span>'+label+'</span></button>').join('')+'</div>').join('');
 return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'nonce-'+nonce+'\'; script-src \'nonce-'+nonce+'\';">'+
 '<style nonce="'+nonce+'">'+String.raw`
 :root{color-scheme:light dark;--rule:var(--vscode-sideBarSectionHeader-border,var(--vscode-widget-border,rgba(128,128,128,.26)));--muted:var(--vscode-descriptionForeground);--edge:color-mix(in srgb,currentColor 17%,transparent)}
 *{box-sizing:border-box}
 body{padding:0;margin:0;background:var(--vscode-sideBar-background);color:var(--vscode-sideBar-foreground,var(--vscode-foreground));font:var(--vscode-font-size)/1.35 var(--vscode-font-family)}
 main{max-width:312px;margin:0 auto;padding:7px 11px 8px}
 button{padding:0;background:none;color:inherit;border:1px solid transparent;border-radius:5px;font:inherit;cursor:pointer;min-width:0}
 button:enabled:hover{background:var(--vscode-toolbar-hoverBackground);border-color:var(--vscode-toolbar-hoverOutline,transparent)}
 button:enabled:active{background:var(--vscode-toolbar-activeBackground)}
 button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}
 button:disabled{opacity:.42;cursor:default}
 svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
 .head{display:flex;gap:6px;align-items:stretch}
 #stop{display:flex;flex:none;align-items:center;justify-content:center;gap:4px;font-size:12px;font-weight:500;padding:2px 7px;color:var(--vscode-debugIcon-stopForeground,#e66);border:1px solid color-mix(in srgb,currentColor 45%,transparent)}
 #stop[hidden]{display:none}
 #stop svg{width:14px;height:14px;fill:currentColor}
 #stop:disabled{opacity:.8}
 #stop:enabled:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
 .head:has(#stop:not([hidden])) #port{display:none}
 #project{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;padding:4px 6px;font-size:12px;text-align:left;border-color:var(--rule);border-radius:4px}
 #project:disabled{opacity:1}
 #project:disabled svg{display:none}
 #project span,#compiler span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 #target{font-weight:550}
 #port{color:var(--muted);margin-left:auto}
 #project svg{width:13px;height:13px}
 .row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:7px 0}
 .row:has([data-action=serialMonitor]){grid-template-columns:repeat(3,minmax(0,1fr))}
 button[data-action=generateCode] svg{color:var(--vscode-charts-purple,#bc9bfa)}
 @media(min-width:305px){.row:has([data-action=serialMonitor]) .action{flex-direction:row;gap:5px;padding-block:10px}}
 button[data-action=serialMonitor] svg{color:var(--vscode-charts-green)}
 button[data-action=downloadMode] svg{color:var(--vscode-charts-blue)}
 .row+.row,footer{border-top:1px solid var(--rule)}
 .action{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:12px;line-height:16px;border-color:var(--edge);padding:6px 1px 5px}
 .action span{white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
 .action:enabled:hover{border-color:var(--vscode-focusBorder)}
 button[data-action=build] svg{color:var(--vscode-charts-blue,currentColor)}
 button[data-action=debug] svg{color:var(--vscode-debugIcon-startForeground,currentColor)}
 button[data-action=flash] svg{color:var(--vscode-charts-orange,currentColor)}
 .compact{max-width:222px}
 .compact .action span{display:none}
 .compact .action{padding:7px 1px}
 .compact svg{width:22px;height:22px}
 footer{display:flex;align-items:center;gap:5px;padding-top:5px;font-size:12px;color:var(--muted)}
 #compiler,#log{display:flex;align-items:center;gap:6px;padding:3px 5px}
 #compiler i{border-radius:50%;width:7px;height:7px;flex:none;background:currentColor}
 #compiler:not(.needed) svg,#compiler.needed i{display:none}
 #compiler.needed{background:var(--vscode-button-background);color:var(--vscode-button-foreground);padding:5px 9px}
 #compiler.needed:hover{background:var(--vscode-button-hoverBackground)}
 #compiler svg{width:15px;height:15px}
 #compiler.ready i{background:var(--vscode-testing-iconPassed,var(--vscode-charts-green))}
 #log{margin-left:auto;white-space:nowrap;flex:none}
 #log svg{height:15px;width:15px}
 .hc-light button,.hc-black button,.vscode-high-contrast button,.vscode-high-contrast-light button{border-color:var(--vscode-contrastBorder)}
 @media(max-width:263px){main{padding:5px 7px}.row{gap:4px;padding:6px 0}.action{font-size:11px}#log span{display:none}}
 @media(max-width:221px){.action span{display:none}.action{padding:7px 0}#port{display:none}}
 @media(max-height:280px){
    main{padding-top:4px;padding-bottom:2px}
    .row{padding:clamp(4px,calc(10vh - 18px),8px) 0}
    .action{gap:2px;padding:clamp(3px,calc(6vh - 10px),6px) 1px}
    #project{padding:3px 5px}
    footer{padding-top:3px}
    .compact .action{padding:6px 1px}
 }
 @media(max-height:224px){.action span{display:none}.action,.compact .action{padding:4px 0}main{padding-top:2px;padding-bottom:0}}
 @media(max-height:184px){.row{padding:2px 0}.action,.compact .action{padding:2px 0}.compact .action svg{height:19px}}
 @media(max-width:140px){.row{grid-template-columns:repeat(2,minmax(0,1fr))}}
 </style></head><body><main id="box">
 <div class="head"><button id="project" data-action="project" disabled><span id="target">MCU</span><span id="port"></span><svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4"/></svg></button><button id="stop" data-action="stop" hidden disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v14H5Z"/></svg><span id="stopLabel">停止</span></button></div>
 `+icons+String.raw`
 <footer>
 <button id="compiler" data-action="resources" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5"/></svg><i></i><span id="status" role="status">组件管理</span></button>
 <button id="log" data-action="log" title="打开右侧 MCU 消息" aria-label="打开 MCU 消息" disabled><svg viewBox="0 0 18 18"><path d="M2 3h14v10H8l-4 3v-3H2Z M5 6h8 M5 9h5"/></svg><span>消息</span></button>
 </footer></main>`+'<script nonce="'+nonce+'">'+String.raw`
 const vscode=acquireVsCodeApi(),get=id=>document.getElementById(id);
 const buttons=[...document.querySelectorAll('[data-action]')];
 let revision=0,operation;
 for(const b of buttons){
   b.dataset.tip=b.title;
   b.addEventListener('click',()=>{if(!b.disabled)vscode.postMessage({action:b.dataset.action,revision,id:operation})});
 }
 window.addEventListener('message',e=>{
   const s=e.data;
   if(s.type!=='state'||s.revision<revision)return;
   revision=s.revision;operation=s.op?.id;
   get('stop').hidden=!s.op;
   get('stopLabel').textContent=s.op?.stopping?'正在停止':'停止';
   get('box').classList.toggle('compact',s.compact);
   get('target').textContent=s.target;get('port').textContent=s.port;
   get('status').textContent=s.status;
   get('compiler').classList.toggle('ready',s.ready);
   get('compiler').classList.toggle('needed',s.needed);
   for(const b of buttons){
     const key=b.dataset.action;
     if(key==='downloadMode')b.querySelector('span').textContent=s.downloadLabel||'下载模式';
     b.disabled=!s.enabled.includes(key);
     b.title=s.tips[key]||b.dataset.tip;
     if(key==='project'||key==='resources'||key==='stop')b.setAttribute('aria-label',b.title);
   }
 });
 vscode.postMessage({action:'ready'});
 </script></body></html>`;
}
module.exports={html,actions};
