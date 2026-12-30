'use strict';
const v=require('vscode'),path=require('node:path'),{randomBytes}=require('node:crypto');
const p=require('./stm32-project'),stack=require('./stm32-stack-service');
function html(nonce){
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<style nonce="${nonce}">
body{max-width:780px;margin:36px auto;padding:0 22px;line-height:1.6}
header,.row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
h1{font-size:22px;margin:0}h2{font-size:15px;margin:0}section{margin:18px 0;padding:18px;border:1px solid var(--vscode-panel-border);border-radius:8px}
p,small{color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}p{margin:7px 0 16px}
b,h1,h2{flex:1}small{display:block;margin-top:10px}
button,input,select{font:inherit;padding:5px 11px;border-radius:4px;border:1px solid transparent}
button{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer}
input,select{color:var(--vscode-input-foreground);background:var(--vscode-input-background);border-color:var(--vscode-input-border,transparent)}
input{width:9em}button:disabled{opacity:.45;cursor:default}button:focus-visible,input:focus,select:focus{outline:1px solid var(--vscode-focusBorder)}
#apply{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}
#status{overflow-wrap:anywhere}.error{color:var(--vscode-errorForeground)}.ok{color:var(--vscode-testing-iconPassed)}
</style>
<header><h1>工程管理</h1><button id="refresh">重新读取</button></header>
<section><div class="row"><h2 id="part">目标器件</h2><button id="target">目标器件设置</button></div><small id="info"></small></section>
<section><div class="row"><h2>主栈预留</h2><strong id="current"></strong></div>
<p id="file"></p><div class="row">
<label>栈大小 <input id="value" type="number" min="8" step="8"></label>
<select id="unit" aria-label="栈大小单位"><option>B</option><option>KiB</option></select>
<button id="apply" disabled>保存并重新编译</button></div>
<small id="range"></small>
<small>链接时为主栈预留空间。运行时峰值取决于中断嵌套和函数调用深度，请留足余量。保存会校验 ELF，不会烧录。</small>
<small id="cube"></small></section>
<div id="status" role="status"></div>
<script nonce="${nonce}">(${client.toString()})();</script></html>`;
}
function client(){
  const api=acquireVsCodeApi(),$=id=>document.getElementById(id);
  let data={},factor=1;
  function change(){
    const n=$('value').valueAsNumber*factor;
    const valid=Number.isSafeInteger(n)&&n>0&&n%8===0&&n<data.ram;
    $('apply').disabled=!data.size||!valid||n===data.size;
    $('range').textContent=data.size?'按 8 B 对齐，范围 8 至 '+(data.ram-8)+' B，实际可用空间受静态数据和堆限制。'+
      (!valid?' 请检查输入。':n!==data.size?' 变更 '+(n>data.size?'+':'')+(n-data.size)+' B。':''):'';
  }
  function send(action){
    for(const el of document.querySelectorAll('button,input,select'))el.disabled=true;
    $('status').className='';$('status').textContent=action==='apply'?'正在重新链接并校验…':'正在读取工程…';
    api.postMessage({action,size:$('value').valueAsNumber*factor});
  }
  $('value').oninput=change;
  $('unit').onchange=()=>{
    const n=$('value').valueAsNumber*factor;
    factor=$('unit').value==='KiB'?1024:1;
    $('value').min=$('value').step=8/factor;$('value').max=(data.ram-8)/factor;
    $('value').value=n/factor;change();
  };
  for(const id of ['apply','refresh','target'])$(id).onclick=()=>send(id);
  window.addEventListener('message',({data:m})=>{
    if(m.part)data=m;
    $('part').textContent=data.part||'目标器件';
    $('info').textContent=data.info||'';
    $('target').textContent=data.cube?'打开或同步 CubeMX':'切换目标器件';
    $('cube').textContent=data.cube?'设置只写入当前链接脚本。CubeMX 重新生成后，请重新核对栈大小。':'';
    $('current').textContent=data.size?'当前 '+data.size+' B · '+data.size/1024+' KiB':'';
    $('file').textContent=data.file||'';
    $('value').disabled=$('unit').disabled=!data.size;
    $('value').value=data.size?data.size/factor:'';
    $('value').max=(data.ram-8)/factor;
    $('target').disabled=$('refresh').disabled=false;
    $('status').className=m.error?'error':'ok';$('status').textContent=m.error||m.note||'';change();
  });
  send('refresh');
}
function create(ctx,options,build,target){
  const panels=new Map();
  return function open(dir,ui){
    if(panels.has(dir))return panels.get(dir).reveal();
    const panel=v.window.createWebviewPanel('stmAssistant.project','STM32 · 工程管理',v.ViewColumn.Active,
      {enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true});
    panels.set(dir,panel);
    let prior,busy=false;
    const web=panel.webview;
    async function refresh(note,error){
      prior=undefined;
      const state=await stack.inspect(dir,options()),{project:m,device:d}=state;
      const data={note,error,part:m.part,cube:m.build.owner==='cubemx',ram:d.ramSize,
        info:path.basename(dir)+' · '+m.build.profile+' · '+d.pkg+' · '+d.flashKiB+' KiB Flash · '+d.ramKiB+' KiB SRAM'};
      try{
        if(state.error)throw state.error;
        prior=state.prior;
        data.size=state.size;data.file=state.file;
      }catch(e){data.error||=e.code==='ENOENT'?'请先按 F7 生成工程配置，再重新读取。':e.message;}
      await web.postMessage(data);
    }
    const listener=web.onDidReceiveMessage(async msg=>{
      if(busy||panels.get(dir)!==panel||!v.workspace.isTrusted)return;
      busy=true;
      try{
        if(ui.busy()||v.debug.activeDebugSession)throw Error('请先停止当前任务或调试。');
        if(msg.action==='target')await target(dir,ui);
        if(msg.action==='apply'){
          if(!prior)throw Error('请重新读取栈配置。');
          const clean=()=>!v.workspace.textDocuments.some(doc=>doc.isDirty&&doc.uri.scheme==='file'&&p.inside(dir,doc.uri.fsPath));
          if(!clean())throw Error('请先保存工程内的编辑。');
          let reason;
          const result=await ui.run('stm32Stack',dir,async step=>{
            try{
              return await stack.update(dir,prior,msg.size,{...options(),step},()=>{
                if(!clean()||panels.get(dir)!==panel)throw Error('操作已取消，请核对工程状态。');
              },verify=>build(dir,step,false,verify));
            }catch(e){reason=e.message;throw e;}
          });
          if(!result)throw Error(reason||'请查看 MCU 消息。');
          const ram=result.memory.rows.find(r=>r.key==='RAM');
          return await refresh('ELF 已验证 · RAM '+ram.used+' / '+ram.limit+' B（含堆和栈预留）');
        }
        await refresh();
      }catch(e){await refresh('',e.message).catch(()=>web.postMessage({error:e.message}));}
      finally{busy=false;}
    });
    panel.onDidDispose(()=>{panels.delete(dir);listener.dispose();});ctx.subscriptions.push(panel);
    web.html=html(randomBytes(18).toString('hex'));
  };
}
module.exports={create,html};
