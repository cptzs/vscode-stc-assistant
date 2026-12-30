'use strict';
const {randomBytes}=require('node:crypto'),devices=require('./stm32-devices');
function client(items,current){
  const api=acquireVsCodeApi(),$=id=>document.getElementById(id);
  let selected=current?.ref||'';
  for(const [key,caption] of [['pkg','全部封装'],['flashKiB','全部容量']]){
    const values=[...new Set(items.map(d=>d[key]))].sort((a,b)=>typeof a==='number'?a-b:a.localeCompare(b));
    $(key).replaceChildren(new Option(caption,''),...values.map(x=>new Option(x+(key==='pkg'?'':' KiB'),x)));
  }
  if(current)$('old').textContent='当前　'+current.part+'　'+current.pkg+' · Flash '+current.flashKiB+' KiB · SRAM '+current.ramKiB+' KiB';
  function draw(){
    const q=$('q').value.trim().toUpperCase().replace(/^STM32/,'');
    const rows=items.filter(d=>{
      const key=d.ref.slice(5).toUpperCase();
      return (key.includes(q)||(/[67]$/.test(q)&&key.endsWith(q.slice(0,-1)+'X'))) &&
        (!$('pkg').value||d.pkg===$('pkg').value)&&(!$('flashKiB').value||d.flashKiB===Number($('flashKiB').value));
    });
    $('count').textContent=rows.length+' / '+items.length+' 个器件';
    const d=rows.find(x=>x.ref===selected)||(rows.length===1?rows[0]:null);
    $('rows').replaceChildren();
    for(const row of rows){
      const btn=document.createElement('button');
      btn.setAttribute('aria-pressed',String(d===row));
      for(const x of [row.ref,row.pkg,row.flashKiB+' KiB']){
        const cell=document.createElement('span');cell.textContent=x;btn.append(cell);
      }
      btn.onclick=()=>{selected=row.ref;draw();$('rows').querySelector('[aria-pressed=true]')?.focus();};
      $('rows').append(btn);
    }
    $('info').replaceChildren();
    $('accept').disabled=true;$('part').textContent=rows.length?'请选择具体器件':'没有匹配的器件';
    $('hint').textContent=!rows.length?'请核对芯片丝印、封装和容量。':'末尾 x 表示未指定温度等级。可输入完整料号，例如 STM32F103C8T6。';
    if(!d)return;
    const part=/[67]$/.test(q)&&d.ref.toUpperCase().endsWith(q.slice(0,-1)+'X')?d.ref.slice(0,-1)+q.at(-1):
      d.ref===current?.ref?current.part:d.ref;
    $('part').textContent=part;
    const fields=[['封装',d.pkg],['Flash',d.flashKiB+' KiB'],['SRAM',d.ramKiB+' KiB'],
      ['擦除页',d.flashSize/d.pageSize+' × '+d.pageKiB+' KiB'],['Flash Bank',d.banks.join(' + ')+' KiB'],
      ['Flash 末地址','0x'+(d.flashEnd-1).toString(16).padStart(8,'0').toUpperCase()],['器件宏',d.macro],['启动文件',d.startup]];
    for(const [k,v] of fields){
      const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=k;b.textContent=v;$('info').append(a,b);
    }
    if(current&&current.pkg!==d.pkg)$('hint').textContent='封装已变更。请重新核对引脚、晶振及外设配置。';
    $('accept').disabled=part===current?.part;
    $('accept').onclick=()=>api.postMessage({part});
  }
  for(const id of ['q','pkg','flashKiB'])$(id).oninput=()=>{selected='';$('rows').scrollTop=0;draw();};
  $('cancel').onclick=()=>api.postMessage({cancel:true});
  draw();$('rows').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});$('q').focus();
}
function html(items,current){
  const nonce=randomBytes(16).toString('hex');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'nonce-${nonce}';script-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body{max-width:1080px;margin:30px auto;padding:0 20px;color:var(--vscode-foreground);font:var(--vscode-font-size)/1.6 var(--vscode-font-family)}
h1{font-size:21px}h2{font:600 16px var(--vscode-editor-font-family)}small,p{color:var(--vscode-descriptionForeground)}
nav,footer{display:flex;gap:10px;flex-wrap:wrap}input{flex:2;min-width:170px}select{flex:1}input,select,button{font:inherit;padding:7px 10px;border:1px solid var(--vscode-panel-border);color:var(--vscode-input-foreground);background:var(--vscode-input-background);border-radius:4px}
main{display:grid;grid-template-columns:1.2fr 1fr;gap:22px;margin:18px 0}article,aside{min-width:0}aside{padding:0 15px;border:1px solid var(--vscode-panel-border);border-radius:6px}
#rows{max-height:58vh;overflow:auto;margin-top:8px}button{cursor:pointer}#rows button{width:100%;border:none;display:grid;grid-template-columns:1.4fr 1fr auto;text-align:left;gap:7px;padding:9px;background:transparent;color:inherit}
#rows button:hover{background:var(--vscode-list-hoverBackground)}#rows button[aria-pressed=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
dl{display:grid;grid-template-columns:auto 1fr;gap:9px}dd{text-align:right;overflow-wrap:anywhere;margin:0}dt{opacity:.8}footer{justify-content:flex-end;padding:8px 0 15px}
#accept{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}button:disabled{opacity:.5;cursor:default}
@media(max-width:780px){main{grid-template-columns:1fr}#rows{max-height:30vh}body{padding:0 10px;margin:12px auto}}
</style></head><body>
<h1>STM32F103 · 选择目标器件</h1><p id="old"></p>
<nav><input type="search" id="q" aria-label="搜索型号" placeholder="搜索型号，例如 C8T6、RCT6"><select id="pkg" aria-label="封装"></select><select id="flashKiB" aria-label="容量"></select></nav>
<main><article><small id="count"></small><div id="rows"></div></article>
<aside><h2 id="part"></h2><dl id="info"></dl><p id="hint"></p>
<footer><button id="cancel">取消</button><button id="accept">${current?'预览切换':'使用此器件'}</button></footer></aside></main>
<script nonce="${nonce}">(${client.toString()})(${JSON.stringify(items)},${JSON.stringify(current||null)})</script></body></html>`;
}
function pick(items=devices.list,current){
  const v=require('vscode');
  const panel=v.window.createWebviewPanel('stmAssistant.picker','STM32 · 目标器件',v.ViewColumn.Active,
    {enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true});
  return new Promise(resolve=>{
    panel.onDidDispose(()=>resolve());
    panel.webview.onDidReceiveMessage(msg=>{
      if(msg?.cancel)return panel.dispose();
      if(!v.workspace.isTrusted||typeof msg?.part!=='string')return;
      let d;
      try{d=devices.get(msg.part);}catch{return;}
      if(items.some(x=>x.ref===d.ref)){resolve(d);panel.dispose();}
    });
    panel.webview.html=html(items,current);
  });
}
module.exports={pick,html};
