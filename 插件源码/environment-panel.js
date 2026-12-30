'use strict';
const path=require('node:path'),{randomBytes}=require('node:crypto');
const {store}=require('./environment');
function create(ctx,providers,ui,manage,refresh){
  const v=require('vscode'),{window,commands}=v;
  let panel,controller,arch,requested,source,revision=0;
  const adapters=()=>[...providers.values()].map(p=>p.environment).filter(Boolean);
  const entries=()=>adapters().flatMap(a=>a.items);
  const engine=()=>store(path.join(ctx.globalStorageUri.fsPath,'downloads'),entries());
  const send=data=>panel?.webview.postMessage(data);
  async function render(note='',error=false){
    const rev=++revision;
    const items=entries(),lib=engine();
    const local=(await Promise.all(adapters().map(a=>a.inspect(arch)))).flat();
    const allowed=source?(await lib.inspect(source)).map(x=>x.entry.id):undefined;
    const rows=await Promise.all(items.map(async item=>{
      const {id,title,detail,group,consent,files}=item;
      const info=local.find(x=>x.id===id);
      const cached=info?.cached??(await Promise.all(files.map(f=>lib.cached(f)))).every(Boolean);
      return {id,title,detail,group,consent,...info,cached,size:files?.reduce((s,x)=>s+x.size,0),enabled:!allowed||allowed.includes(id)};
    }));
    if(rev!==revision)return;
    await send({rows,note,error,arch,requested,source:source&&path.basename(source),
      cpp:v.extensions.getExtension('ms-vscode.cpptools')?.packageJSON.version,brands:[...providers.keys()]});
    requested=undefined;
  }
  async function receive(m){
    if(!m||!v.workspace.isTrusted)return;
    if(m.action==='cancel'){controller?.abort();return;}
    if(controller)return;
    const op=controller=new AbortController(),{signal}=op;
    op.installing=['online','import','cpp'].includes(m.action);
    const step=Object.assign(progress=>{signal.throwIfAborted();void send({progress});},{signal,check:()=>signal.throwIfAborted()});
    let note='',error=false;
    try{
      if(m.action!=='refresh'&&(ui.busy()||v.debug.activeDebugSession))throw Error('请先结束正在进行的任务或调试。');
      const lib=engine();
      const filters={'MCU 离线资源包':['mcuenv']};
      switch(m.action){
        case 'refresh':break;
        case 'brands':await manage();break;
        case 'vsix':await commands.executeCommand('workbench.extensions.action.installVSIX');break;
        case 'cpp':
          if(!v.extensions.getExtension('ms-vscode.cpptools')){
            await commands.executeCommand('workbench.extensions.installExtension','ms-vscode.cpptools');
            note='请按 VS Code 提示完成安装或重新加载窗口。';
          }break;
        case 'manual':await providers.get(m.id)?.resources();break;
        case 'back':source=undefined;break;
        case 'choose':{
          const uri=(await window.showOpenDialog({filters,title:'选择 MCU 离线资源包',canSelectMany:false}))?.[0];
          if(uri?.scheme!=='file')break;
          const inside=await lib.inspect(uri.fsPath);
          requested=inside.map(i=>i.entry.id);source=uri.fsPath;
          note='已读取清单，导入前将逐项校验。';break;
        }
        case 'online':case 'export':case 'import':{
          const list=lib.choose(m.ids);
          if(list.some(e=>e.consent)&&m.consent!==true)throw Error('请确认 STC 资源使用条款。');
          if(m.action==='export'&&m.rights!==true)throw Error('请确认有权提供所选组件。');
          if(process.platform!=='win32'||process.arch!=='x64')throw Error('当前支持 Windows x64。');
          if(m.action==='export'){
            const dest=await window.showSaveDialog({filters,title:'导出选中的原包',defaultUri:v.Uri.file(path.join(require('node:os').homedir(),'MCU-'+m.ids.join('-')+'.mcuenv'))});
            if(dest?.scheme!=='file')break;
            await lib.exportPack(dest.fsPath,m.ids,step);note='已导出到 '+dest.fsPath;
          }else{
            if(m.action==='import'){
              if(!source)throw Error('请先选择离线包。');
              await lib.importPack(source,m.ids,step);source=undefined;
            }else await lib.online(m.ids,step);
            note='已部署 '+list.length+' 项。请重新执行原操作。';refresh();
          }
          break;
        }
      }
    }catch(e){error=true;note=signal.aborted?'已停止，已完成的组件保留。':e.message;}
    finally{
      if(controller===op){
        try{await render(note,error);}catch(e){source=undefined;await send({error:true,note:e.message});}
        controller=undefined;
      }
    }
  }
  return {busy:()=>!!controller?.installing,open(group,ids){
    if(!v.workspace.isTrusted)return;
    if(!controller?.installing){arch=group;requested=ids;source=undefined;}
    if(panel){panel.reveal();if(!controller)return receive({action:'refresh'});return;}
    const p=panel=window.createWebviewPanel('mcuAssistant.environment','开发环境管理中心',v.ViewColumn.Active,
      {enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true});
    const listener=p.webview.onDidReceiveMessage(receive);
    p.onDidDispose(()=>{listener.dispose();panel=undefined;revision++;controller?.abort();});
    ctx.subscriptions.push(p);
    p.webview.html=html(randomBytes(16).toString('hex'));
  }};
}
function html(nonce){
  return `<!doctype html><html lang="zh-CN"><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<style nonce="${nonce}">
body{margin:32px auto 0;padding:0 24px;max-width:880px;line-height:1.55}
header,nav,section,footer,.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header{justify-content:space-between}h1{font-size:22px;margin:0}h2{font-size:14px;margin:22px 0 8px}
p,small{color:var(--vscode-descriptionForeground);margin:5px 0 12px}small{display:block;margin:1px 0;overflow-wrap:anywhere;font-size:12px}
button{font:inherit;cursor:pointer;border:1px solid transparent;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);padding:5px 12px;border-radius:4px}
button:hover{background:var(--vscode-button-secondaryHoverBackground)}button:focus-visible,input:focus-visible{outline:1px solid var(--vscode-focusBorder)}
.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.primary:hover{background:var(--vscode-button-hoverBackground)}
button:disabled,.off{opacity:.48;cursor:default}.row{padding:12px;border-bottom:1px solid var(--vscode-panel-border);cursor:pointer}
.row:hover{background:var(--vscode-list-hoverBackground)}.fill{flex:1;min-width:155px}
input{accent-color:var(--vscode-focusBorder);vertical-align:middle}#list{border:1px solid var(--vscode-panel-border);border-radius:7px;margin-top:12px}
.ok{color:var(--vscode-testing-iconPassed)}.warn{color:var(--vscode-editorWarning-foreground)}
footer{position:sticky;bottom:0;background:var(--vscode-editor-background);border-top:1px solid var(--vscode-panel-border);padding:13px 0;margin-top:22px}
footer label,#note{width:100%;overflow-wrap:anywhere}#note.error{color:var(--vscode-errorForeground)}
[hidden]{display:none}
</style><header><h1>开发环境管理中心</h1><nav><button id="brands">管理品牌扩展</button><button id="refresh">重新检测</button></nav></header>
<p>Windows x64　·　组件保存在当前用户目录，只为助手配置工具路径。</p>
<nav><button id="choose">打开离线包…</button><button id="back" hidden>返回在线安装</button><b id="file"></b></nav>
<h2 id="hint">选择开发环境</h2>
<nav id="sets"></nav><div id="list"></div>
<p>“本机可用”表示已找到工具或文件。若要分发，请先选中对应系列，在线安装并缓存原包。安装会切换所选工具的本机路径。</p>
<h2>其他工具</h2><section id="other"></section>
<p>离线包仅含勾选的开发资源。助手扩展、Microsoft C/C++、CubeMX 和设备驱动需单独准备。</p>
<footer><label id="terms" hidden><input type="checkbox" id="consent"> 我尊重 STC 版权及开源协议，仅用于个人学习或兴趣开发，不用于商用发布。</label>
<label id="share" hidden><input type="checkbox" id="rights"> 我确认有权向目标使用者提供所选资源，并会遵守各项许可。</label>
<b class="fill" id="total"></b><button id="export">导出离线包…</button><button class="primary" id="go">在线安装</button>
<button id="cancel" hidden>停止</button><div role="status" id="note">正在检查本机环境…</div></footer>
<script nonce="${nonce}">(${client.toString()})();</script></html>`;
}
function client(){
  const api=acquireVsCodeApi(),$=id=>document.getElementById(id);
  const add=(parent,tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text||'';e.className=cls||'';parent.append(e);return e;};
  let state={},rows=[],busy=false;
  const selected=()=>rows.filter(r=>r.enabled&&r.box.checked);
  const size=n=>n?(n/1048576).toFixed(1)+' MiB':'';
  function update(){
    const list=selected(),canExport=list.length&&list.every(r=>r.cached)&&!state.source;
    $('terms').hidden=!list.some(x=>x.consent);
    $('share').hidden=!canExport;
    const ok=list.length&&($('terms').hidden||$('consent').checked);
    $('total').textContent='已选 '+list.length+' 项　'+size(list.reduce((n,r)=>n+(r.size||0),0));
    for(const el of document.querySelectorAll('input,button'))el.disabled=busy;
    for(const r of rows)r.box.disabled=busy||!r.enabled;
    $('go').disabled=busy||!ok;$('export').disabled=busy||!ok||!canExport||!$('rights').checked;
    $('cancel').disabled=false;
  }
  function reset(){ $('rights').checked=$('consent').checked=false;update(); }
  function act(action,id){
    if(busy)return;
    busy=true;$('cancel').hidden=!['online','import','export'].includes(action);
    $('note').textContent='正在处理…';update();
    api.postMessage({action,id,ids:selected().map(r=>r.id),consent:$('consent').checked,rights:$('rights').checked});
  }
  function paint(data){
    const keep=selected().map(x=>x.id);
    const ids=data.requested|| (rows.length?keep:undefined);
    state=data;rows=data.rows;
    $('list').replaceChildren();$('sets').replaceChildren();$('other').replaceChildren();
    $('file').textContent=data.source||'';$('back').hidden=!data.source;
    $('go').textContent=data.source?'导入并安装':'在线安装并缓存';$('export').hidden=!!data.source;
    $('hint').textContent=data.requested?.length===0?'调试需要 Microsoft C/C++，请在下方安装扩展。':!rows.length?'请先安装并启用对应的品牌扩展':data.requested?.length&&!data.source?'已勾选本次操作缺少的组件，安装后请重试':'按系列选择，或逐项勾选';
    for(const r of rows){
      const row=add($('list'),'label','','row'+(r.enabled?'':' off')),box=r.box=add(row,'input');
      box.type='checkbox';box.checked=r.enabled&&(ids?ids.includes(r.id):!r.path&&(!data.arch||r.group.includes(data.arch)));
      box.onchange=reset;
      const desc=add(row,'div','','fill');add(desc,'b',r.title);add(desc,'small',r.detail);
      if(r.path)add(desc,'small',r.path);
      add(row,'small',size(r.size));
      const status=add(row,'div');add(status,'b',r.path?'本机可用':r.problem||'未安装',r.path?'ok':'warn');
      add(status,'small',!r.enabled?'包内不含':data.source?'包内已提供':r.cached?'已缓存 · 可导出':'未缓存');
    }
    for(const [key,text] of [['stc','STC8 / STC32'],['stm32','STM32F1'],['all','全部'],['missing','仅缺失'],['none','清空']]){
      if(!['all','missing','none'].includes(key)&&!rows.some(x=>x.group.includes(key)))continue;
      add($('sets'),'button',text).onclick=()=>{for(const r of rows)r.box.checked=r.enabled&&(key==='all'||key==='missing'&&!r.path||r.group.includes(key));reset();};
    }
    for(const id of data.brands)add($('other'),'button',id.toUpperCase()+' 本机配置').onclick=()=>act('manual',id);
    if(data.brands.includes('stm')){
      if(data.cpp)add($('other'),'span','✓ Microsoft C/C++ '+data.cpp,'ok');
      else add($('other'),'button','安装 Microsoft C/C++').onclick=()=>act('cpp');
    }
    add($('other'),'button','安装本地 VSIX…').onclick=()=>act('vsix');
  }
  for(const key of ['brands','refresh','choose','back','export'])$(key).onclick=()=>act(key);
  $('go').onclick=()=>act(state.source?'import':'online');
  $('cancel').onclick=()=>api.postMessage({action:'cancel'});
  $('consent').onchange=$('rights').onchange=update;
  window.addEventListener('message',({data})=>{
    $('note').textContent=data.progress||data.note||'';$('note').className=data.error?'error':'';
    if(data.progress)return;
    busy=false;$('cancel').hidden=true;
    if(data.rows)paint(data);reset();
  });
  act('refresh');
}
module.exports={create,html};
