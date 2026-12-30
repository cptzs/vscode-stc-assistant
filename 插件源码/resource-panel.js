'use strict';
const v=require('vscode'),crypto=require('node:crypto');
const resources=require('./resources');
function html(nonce){
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style nonce="${nonce}">
body{padding:clamp(16px,4vw,46px);line-height:1.55}main{max-width:720px;margin:auto}
header,footer,.row{display:flex;align-items:center;gap:14px;justify-content:space-between}
h1{font-size:1.65em;font-weight:600;margin:3px 0 6px}p{margin:5px 0 14px}
small,p,.sub{color:var(--vscode-descriptionForeground)}small{font-size:.94em}
button{font:inherit;color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:1px solid transparent;border-radius:4px;padding:5px 13px;white-space:nowrap;cursor:pointer}
summary{color:var(--vscode-textLink-foreground);cursor:pointer}button:hover{background:var(--vscode-button-hoverBackground)}#check{color:var(--vscode-textLink-foreground);background:none;padding-right:0}
button:disabled{opacity:.48;cursor:default}button:focus-visible,input:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:3px}
#list{margin:20px 0;border:1px solid var(--vscode-widget-border,var(--vscode-panel-border));border-radius:7px}
.row{padding:12px 16px}.row+.row{border-top:1px solid var(--vscode-panel-border)}
b{display:block;font-family:var(--vscode-editor-font-family);font-weight:600}
.state{flex-shrink:0;color:var(--vscode-editorWarning-foreground)}.ready{color:var(--vscode-testing-iconPassed,var(--vscode-textLink-foreground))}
label{display:flex;gap:9px;margin:19px 0;cursor:pointer}input{width:16px;height:16px;flex-shrink:0;accent-color:var(--vscode-button-background)}
footer{border-top:1px solid var(--vscode-panel-border);padding-top:14px;margin-top:16px}
#status{overflow-wrap:anywhere}.error{color:var(--vscode-errorForeground)}
progress{width:100%;height:5px;accent-color:var(--vscode-progressBar-background)}[hidden]{display:none!important}
@media(max-width:420px){footer{align-items:stretch;flex-direction:column}.row{padding:10px}.sub{font-size:.9em}}
</style></head><body><main>
<small>STC Assistant for VS Code</small>
<header><h1>配置开发环境</h1><button id="check">重新检查</button></header>
<p><span id="guide">正在检查编译器和芯片头文件库。检查本机无需联网。</span></p>
<section id="list" aria-label="资源清单"></section>
<details><summary>资源来源与校验</summary><p>缺失的资源来自 STC 官方发布站 www.stcaimcu.com 和网页 IDE stcide.stcaimcu.com。逐个核对 SHA-256 后在本机部署，不上传工程，不连接开发板。</p></details>
<label id="terms" hidden><input id="consent" type="checkbox"><span>我承诺尊重 STC 版权，遵守相关许可和开源协议。通过此功能获取的官方资源仅用于个人学习或兴趣开发，不用于商用发布。</span></label>
<small id="scope" hidden>仅本次部署有效。已校验的文件会继续使用。</small>
<footer><span id="status" role="status" aria-live="polite">正在检查本机资源…</span>
<button id="go" disabled hidden>下载并部署</button><button id="create" hidden>新建工程</button><button id="stop" hidden>停止</button></footer>
<progress id="progress" max="100" hidden></progress>
</main><script nonce="${nonce}">
const api=acquireVsCodeApi(),el=id=>document.getElementById(id);
let busy=false,needed=false,ready=false,checking=false;
function controls(){
 el('go').disabled=checking||busy||!needed||!el('consent').checked;
 el('consent').disabled=checking||busy||!needed;
 el('check').disabled=checking||busy;
 el('create').hidden=checking||busy||!ready;
 el('scope').hidden=el('terms').hidden=!needed&&!busy;
 el('go').hidden=busy||!needed;el('stop').hidden=!busy;el('progress').hidden=!busy;
}
function line(tag,text,cls){const x=document.createElement(tag);x.textContent=text;x.className=cls||'';return x}
function inspect(){
 if(busy||checking)return;
 checking=true;el('consent').checked=false;controls();
 el('status').textContent='正在检查本机资源…';api.postMessage({action:'check'});
}
el('create').onclick=()=>{if(ready&&!busy&&!checking)api.postMessage({action:'create'})};
el('check').onclick=inspect;el('consent').onchange=controls;
el('go').onclick=()=>{if(!checking&&!busy&&needed&&el('consent').checked){busy=true;controls();api.postMessage({action:'deploy',consent:true})}};
el('stop').onclick=()=>api.postMessage({action:'stop'});
window.addEventListener('message',({data})=>{
 if(data.progress){el('status').textContent=data.progress;el('status').className='';if(Number.isFinite(data.percent))el('progress').value=data.percent;return}
 busy=false;checking=false;el('consent').checked=false;
 const rows=data.rows||[],count=rows.filter(r=>r.state!=='ready').length;
 needed=count>0;ready=rows.length>0&&!needed&&!data.error;
 el('list').replaceChildren();
 for(const r of rows){
   const row=line('div','','row'),info=line('div','');
   info.append(line('b',r.name),line('span',r.purpose,'sub'));
   row.append(info,line('span',({ready:'✓ 已就绪',local:'可离线部署',missing:'待下载'})[r.state],'state '+r.state));el('list').append(row);
 }
 el('go').textContent=rows.some(r=>r.state==='missing')?'下载并部署':'从本机部署';
 el('guide').textContent=ready?'环境已就绪。新建工程，或打开已有工程的 main.c，按 F7 编译。':
   needed?'请阅读并勾选下方的使用确认，再点击“'+el('go').textContent+'”。完成后可离线开发。':'检查未完成，请重新检查。';
 el('status').className=data.error?'error':'';
 el('status').textContent=data.error||(count?'有 '+count+' 项需要部署':'全部就绪，可离线使用。');
 controls();
});
inspect();
</script></body></html>`;
}
function attach(ctx,tools,ui,output,after,refresh=()=>{},firstRun){
  const home=ctx.globalStorageUri.fsPath,seen='stcAssistant.setupShown';
  let panel,checking,disposed=false,state={},opened=false;
  function update(rows){
    state={needed:rows.some(r=>r.state!=='ready'),version:rows[0]?.state==='ready'?rows[0].name.split(' ').at(-1):undefined};
    refresh();
  }
  function open(){
    if(disposed||!v.workspace.isTrusted)return;
    if(panel){panel.reveal();return;}
    const p=panel=v.window.createWebviewPanel('stcAssistant.resources','STC 官方资源',v.ViewColumn.Active,
      {enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true});
    opened=true;
    let step,closed=false,running=false,serial=0,ready=false;
    const post=data=>{if(!closed)void p.webview.postMessage(data);};
    async function inspect(error){
      const id=++serial;ready=false;
      try{
        const {rows}=await resources.check(home,tools);
        if(!closed&&id===serial){
          update(rows);ready=!state.needed&&!error;
          post({rows,error});
          if(state.needed&&!ctx.globalState.get(seen,false))await ctx.globalState.update(seen,true);
        }
      }catch(e){if(!closed&&id===serial)post({error:e.message});}
    }
    p.onDidDispose(()=>{closed=true;step?.stop();if(panel===p)panel=undefined;});
    p.webview.onDidReceiveMessage(async message=>{
      if(!v.workspace.isTrusted||closed)return;
      if(message?.action==='stop'){step?.stop();return;}
      if(running)return;
      if(message?.action==='check')return inspect();
      if(message?.action==='create'&&ready)return v.commands.executeCommand('mcuAssistant.newProject');
      if(message?.action!=='deploy'||message.consent!==true||!state.needed)return;
      running=true;serial++;
      let error;
      try{
        await ui.run('deployResources',undefined,async task=>{
          step=task;
          const report=Object.assign((progress,percent)=>{task(progress,percent);post({progress,percent});},task);
          await resources.deploy(home,tools,message.consent,report);
          after();
          return true;
        });
      }catch(e){error=e.code==='MCU_STOP'?'已停止部署。':e.message;output.appendLine(error);}
      finally{step=undefined;running=false;await inspect(error);}
    });
    p.webview.html=html(crypto.randomBytes(18).toString('hex'));
  }
  async function suggest(){
    if(disposed||panel||!v.workspace.isTrusted||state.needed!==undefined)return;
    if(checking)return checking;
    checking=resources.check(home,tools).then(async({rows})=>{
      if(disposed||panel||opened||!v.workspace.isTrusted)return;
      update(rows);
      if(state.needed&&!ctx.globalState.get(seen,false)&&!ui.busy()){
        if(firstRun){await ctx.globalState.update(seen,true);firstRun();}else open();
      }
    }).finally(()=>{checking=undefined;});
    return checking;
  }
  ctx.subscriptions.push({dispose(){disposed=true;panel?.dispose();}});
  return {open,suggest,update,get state(){return state;}};

}
module.exports={attach,html};
