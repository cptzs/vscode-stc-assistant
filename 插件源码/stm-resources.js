'use strict';
const v=require('vscode');
const {tools}=require('./stm-tool-inspect');
function html(nonce){
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<style nonce="${nonce}">
body{max-width:800px;margin:32px auto;padding:0 22px 32px;color:var(--vscode-foreground)}
h1{font-size:22px}h2{font-size:15px;margin:0 0 10px}p,small{line-height:1.6;color:var(--vscode-descriptionForeground)}
section{padding:18px;margin-top:16px;border:1px solid var(--vscode-panel-border);border-radius:8px}
.row,header{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.row{padding:9px 0;border-top:1px solid var(--vscode-panel-border)}
span,h1{flex:1}small{display:block;overflow-wrap:anywhere}.ok{color:var(--vscode-testing-iconPassed)}.warn{color:var(--vscode-editorWarning-foreground)}
button,select{border:1px solid transparent;border-radius:4px;padding:6px 12px;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);cursor:pointer}
button:hover{background:var(--vscode-button-secondaryHoverBackground)}button:focus-visible,select:focus-visible{outline:1px solid var(--vscode-focusBorder)}
button:disabled{opacity:.5}#deploy{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}
[hidden]{display:none}#note{position:sticky;bottom:0;background:var(--vscode-editor-background);padding:10px 0}
</style><header><h1>STM 开发组件</h1><button id="refresh">重新检查</button><button id="settings">全部设置</button></header>
<button id="deploy">打开开发环境管理中心</button>
<section id="f1"><h2>STM32F103　·　Arm GCC</h2><p>CMSIS / HAL / CubeMX　·　49 个器件条目</p><div id="arm"></div></section>
<section><h2>下载与调试</h2><div id="shared"></div><p>STM32 通过 CMSIS-DAP 或 ST-LINK/V2 使用 SWD。源码调试需要 Microsoft C/C++。</p></section>
<div id="note" role="status"></div>
<script nonce="${nonce}">
const api=acquireVsCodeApi(),$=id=>document.getElementById(id);
function send(action,key){
 for(const b of document.querySelectorAll('button,select'))b.disabled=true;
 $('note').textContent='正在处理…';api.postMessage({action,key});
}
for(const id of ['refresh','settings','deploy'])$(id).onclick=()=>send(id);
window.addEventListener('message',e=>{
 const s=e.data;
 if(s.items){
   for(const id of ['arm','shared'])$(id).replaceChildren();
   for(const t of s.items){
     const row=document.createElement('div');row.className='row';
     const label=document.createElement('span'),desc=document.createElement('small');
     label.textContent=t.title;desc.textContent=t.path||'未找到';desc.className=t.path?'ok':'warn';
     label.append(desc);row.append(label);
     for(const [action,name] of [['choose','选择'],['clear','自动']]){
       const b=document.createElement('button');b.textContent=name;b.onclick=()=>send(action,t.key);row.append(b);
     }
     $(t.group).append(row);
   }
 }
 $('note').textContent=s.note||''; $('note').className=s.error?'warn':'';
 for(const b of document.querySelectorAll('button,select'))b.disabled=false;
});send('refresh');
</script></html>`;
}
function inspect(cfg){
  return require('./stm-tool-inspect').inspect(Object.fromEntries(Object.keys(tools).map(k=>[k,cfg.get(k)||undefined])));
}
function create(ctx,core){
  let current;
  function open(){
    if(current){current.reveal();return;}
    const panel=v.window.createWebviewPanel('stmAssistant.tools','STM 开发组件',
      v.ViewColumn.Active,{enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true});
    const web=panel.webview;current=panel;
    let busy=false;
    const receive=web.onDidReceiveMessage(async msg=>{
      if(busy||!v.workspace.isTrusted||current!==panel)return;
      busy=true;
      const cfg=require('./stm-config').current();
      const update=(k,value)=>cfg.update(k,value,v.ConfigurationTarget.Global);
      const {key,action}=msg||{};let note='';
      try{
        if(core.ui.busy()&&action!=='refresh')throw Error('请先结束当前任务。');
        if(action==='settings')await v.commands.executeCommand('workbench.action.openSettings','stmAssistant');
        if((action==='choose'||action==='clear')&&typeof key==='string'&&Object.hasOwn(tools,key)){
          if(action==='clear')await update(key,undefined);
          else{
            const folder=key==='firmware';
            const item=(await v.window.showOpenDialog({title:'选择 '+tools[key],canSelectFolders:folder,canSelectFiles:!folder,canSelectMany:false,
              filters:folder?undefined:{'可执行程序':['exe']}}))?.[0];
            if(item?.scheme==='file'){
              await update(key,item.fsPath);
            }
          }
        }
        if(action==='deploy')await core.environment('stm32');
        await web.postMessage({items:await inspect(require('./stm-config').current()),note});
      }catch(err){await web.postMessage({note:err.message,error:true});}
      finally{busy=false;}
    });
    panel.onDidDispose(()=>{current=undefined;receive.dispose();});ctx.subscriptions.push(panel);
    web.html=html(require('node:crypto').randomBytes(18).toString('hex'));
  }
  return {open};
}
module.exports={create,inspect,html};
