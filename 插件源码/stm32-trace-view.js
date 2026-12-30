'use strict';
const v=require('vscode'),crypto=require('node:crypto');
const trace=require('./stm32-trace');
function html(){
  const nonce=crypto.randomBytes(16).toString('hex');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'nonce-${nonce}';script-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body{padding:0 12px;display:flex;flex-direction:column;height:100vh;font:var(--vscode-font-size)/1.5 var(--vscode-font-family);color:var(--vscode-foreground)}
header{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;padding:6px 0}
strong,#diff{color:var(--vscode-textLink-foreground)}small{color:var(--vscode-descriptionForeground)}
button,select{color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid transparent;border-radius:3px;padding:3px 9px;font:inherit;cursor:pointer}
button:hover,select:focus{border-color:var(--vscode-focusBorder)}
main{flex:1;overflow:auto;min-height:0}table{width:100%;border-collapse:collapse;white-space:nowrap;font:var(--vscode-editor-font-size)/1.55 var(--vscode-editor-font-family)}
td,th{padding:2px 8px;text-align:right}td:nth-child(2),th:nth-child(2){text-align:left}
th{position:sticky;top:0;background:var(--vscode-panel-background);font-weight:400;color:var(--vscode-descriptionForeground)}
tr:hover{background:var(--vscode-list-hoverBackground);cursor:pointer}tr.active{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0}#warn{color:var(--vscode-editorWarning-foreground)}
</style>
<header><strong>Event Recorder</strong><span id="stats"></span><small id="cycles"></small>
<button id="pause">暂停显示</button><button id="clear">清屏</button>
<select id="format" aria-label="数值格式"><option>十进制</option><option>十六进制</option></select>
<select id="filter" aria-label="过滤事件"><option>全部事件</option><option>应用</option><option>中断</option><option>系统</option></select>
<button id="base">设为基准</button><span id="diff"></span></header>
<div id="hit"></div><div id="warn"></div><main><pre id="itm"></pre><table><thead><tr><th>序号</th><th>事件</th><th>周期计数</th><th>间隔 µs</th><th>值 1</th><th>值 2</th><th>上下文</th></tr></thead><tbody></tbody></table></main>
<script nonce="${nonce}">
const api=acquireVsCodeApi(),$=id=>document.getElementById(id),body=document.querySelector('tbody');
let state,paused=false,selected,base;
const hex=(n,len=8)=>'0x'+n.toString(16).toUpperCase().padStart(len,'0');
const names=['初始化','开始记录','停止记录','时钟变更'];
function draw(){
 if(!state)return;
 const {rows,hz,cycles,written,loss,dropped,swo,output,error,end}=state;
 $('stats').textContent=hz?'写入 '+written+' · 覆盖 '+loss+' · 固件丢弃 '+dropped:'';
 $('cycles').textContent=hz?'DWT '+hz/1e6+' MHz · '+cycles:'';
 $('warn').textContent=[end?'调试已结束':'',error,swo].filter(Boolean).join('　');
 $('itm').textContent=output||'';
 const f=$('filter').selectedIndex,fmt=n=>$('format').selectedIndex?hex(n):n;
 const visible=rows.filter(e=>[true,e.id<0xff00,e.irq,e.id>=0xff00][f]).slice(-160);
 const fragment=document.createDocumentFragment();
 for(const e of visible){
   const row=document.createElement('tr');
   if(e.key===selected?.key)row.className='active';
   const name=names[e.id-0xff00]||hex(e.id,4);
   for(const val of [e.index+1,e.single?name:'分片 · '+name,fmt(e.ts),e.delta===null?'—':(e.delta*1e6/e.hz).toFixed(3),fmt(e.x),fmt(e.y),e.irq?'中断':'线程']){
     const cell=row.insertCell();cell.textContent=val;
   }
   row.onclick=()=>{selected=e;paused=true;draw()};
   fragment.append(row);
 }
 body.replaceChildren(fragment);
 $('pause').textContent=paused?'继续显示':'暂停显示';
 $('base').disabled=!selected;
 $('diff').textContent='';
 if(selected&&base){
   const d=selected.total-base.total;
   $('diff').textContent=selected.epoch===base.epoch?d+' 周期 · '+(d*1e6/selected.hz).toFixed(3)+' µs':'跨时钟或丢失区间';
 }
 if(!paused)document.querySelector('main').scrollTop=1e7;
}
$('base').onclick=()=>{base=selected;draw()};
$('filter').onchange=$('format').onchange=draw;
$('pause').onclick=()=>{paused=!paused;if(!paused)api.postMessage('sync');draw()};
$('clear').onclick=()=>{selected=base=null;paused=false;api.postMessage('clear')};
window.addEventListener('message',e=>{$('hit').textContent=e.data.hit||'';if(e.data.fresh){selected=base=null;paused=false}if(!paused||e.data.end){state=e.data;draw()}});
api.postMessage('sync');
</script></html>`;
}
function register(ctx,locate){
  const watches=new Map();
  let hit='';
  let view,session,source,timer,total=0,epoch=0,rows=[],state={error:'在「下载调试 → 事件跟踪」启用后按 F5。'},fresh=true;
  function send(){
    if(view?.visible){void view.webview.postMessage({...state,rows,fresh,hit});fresh=false;}
  }
  function update(data){
    state=data;
    if(data.reset){rows=[];fresh=true;epoch++;total=0;}
    for(const e of data.rows){
      if(e.delta===null){epoch++;total=0;}
      total+=e.delta||0;rows.push({...e,total,epoch});
    }
    if(rows.length>256)rows=rows.slice(-256);
    if(!timer)timer=setTimeout(()=>{timer=null;send();},140);
  }
  ctx.subscriptions.push(v.window.registerWebviewViewProvider('stmAssistant.traceView',{resolveWebviewView(panel){
    view=panel;panel.webview.options={enableScripts:true,localResourceRoots:[]};
    panel.webview.onDidReceiveMessage(m=>{
      if(m==='clear'){rows=[];fresh=true;state={...state,output:''};source?.clear();}
      send();
    });
    panel.onDidChangeVisibility(send);
    panel.onDidDispose(()=>{if(panel===view)view=null;});
    panel.webview.html=html();
  }}));
  ctx.subscriptions.push(v.debug.registerDebugAdapterTrackerFactory('cppdbg',{createDebugAdapterTracker(s){
    let text='';
    return {onDidSendMessage(m){
      if(session?.id!==s.id||m.type!=='event')return;
      if(m.event==='continued'){text='';hit='';send();}
      if(m.event==='output')text=(text+(m.body?.output||'')).slice(-1800);
      if(m.event!=='stopped')return;
      const match=text.match(/(?:Hardware .*?)?watchpoint (\d+):\s*(\w+)/i);
      if(!match)return;
      const old=text.match(/Old value = ([^\r\n]+)/)?.[1],next=text.match(/New value = ([^\r\n]+)/)?.[1];
      hit='DWT 数据断点 · '+match[2]+(old&&next?'　'+old+' → '+next:'');
      v.window.setStatusBarMessage(hit,8000);send();text='';
    }};
  }}));
  const modes={traceWatch:'watch',traceRead:'rwatch',traceAccess:'awatch',traceRemove:'delete',traceFunction:''};
  for(const [name,cmd] of Object.entries(modes)){
    ctx.subscriptions.push(v.commands.registerCommand('stmAssistant.'+name,async()=>{
      try{
        const ed=v.window.activeTextEditor;
        const root=ed&&locate(ed.document.uri);
        if(!root||!v.workspace.isTrusted)throw Error('请在受信任的 STM32 工程内选择标识符。');
        const range=ed.selection.isEmpty?ed.document.getWordRangeAtPosition(ed.selection.active):ed.selection;
        const symbol=range&&ed.document.getText(range);
        if(!/^[A-Za-z_][A-Za-z_0-9]{0,119}$/.test(symbol||''))throw Error('请选中单个变量名或函数名。');
        if(!cmd){
          const existing=v.debug.breakpoints.filter(b=>b instanceof v.FunctionBreakpoint&&b.functionName===symbol);
          if(existing.length)v.debug.removeBreakpoints(existing);
          else v.debug.addBreakpoints([new v.FunctionBreakpoint(symbol)]);
          return;
        }
        if(!session||v.debug.activeDebugSession!==session||session.workspaceFolder?.uri.fsPath!==root)throw Error('请先在本工程 F5 调试并暂停。');
        const threads=await session.customRequest('threads');
        const stack=await session.customRequest('stackTrace',{threadId:threads.threads[0].id,levels:1});
        const frameId=stack.stackFrames[0].id;
        if(cmd==='delete'){
          const ids=watches.get(symbol);
          if(!ids?.length)throw Error('本次会话没有通过右键设置该变量的数据断点。');
          for(const id of ids)await session.customRequest('evaluate',{expression:'-exec delete '+id,context:'repl',frameId});
          watches.delete(symbol);hit='';send();return;
        }
        await session.customRequest('evaluate',{expression:'&'+symbol,context:'watch',frameId});
        const res=await session.customRequest('evaluate',{expression:'-exec '+cmd+' '+symbol,context:'repl',frameId});
        const id=res.result?.match(/watchpoint (\d+):/i)?.[1];
        if(id)watches.set(symbol,[...(watches.get(symbol)||[]),id]);
        void v.window.showInformationMessage((res.result||'已向 GDB 提交 '+cmd+' '+symbol)+' · 在调试控制台用 -exec info breakpoints 查看。');
        return res.result;
      }catch(e){void v.window.showErrorMessage('STM32 断点 · '+e.message);}
    }));
  }
  return {
    async begin(s,server,c,desc){
      session=s;watches.clear();hit='';
      if(!server.tracePort){rows=[];fresh=true;state={error:'未启用事件跟踪。可使用函数断点和数据断点。'};send();return;}
      rows=[];fresh=true;state={error:'正在连接跟踪通道…'};
      void v.commands.executeCommand('stmAssistant.traceView.focus',{preserveFocus:true}).then(undefined,()=>{});
      const task=await trace.start(server,c,desc,d=>{if(session===s)update(d);});
      if(session!==s)task.dispose();else source=task;
    },
    end(s){
      if(!s||s!==session)return;
      session=null;source?.dispose();source=null;
      if(!timer&&!rows.length)return;
      clearTimeout(timer);timer=null;state={...state,end:true};send();
    }
  };
}
module.exports={register,html};
