'use strict';
const v=require('vscode'),path=require('node:path');
const {html}=require('./messages-panel');
// This feed is local to one window. Only host-owned operation and problem IDs cross back.
const viewId='mcuAssistant.messages';
function create(ctx,makeOverview=require('./mcu-overview').create){
  const raw=v.window.createOutputChannel('单片机开发助手');
  let view,serial=0,active,system,disposed=false,timer;
  const overview=makeOverview(ctx,data=>{if(view?.visible)void view.webview.postMessage(data);},()=>!disposed&&!!view?.visible);
  const history=[],locations=new Map();
  function send(full=false){
    if(disposed||!view?.visible)return;
    const messages=full?history:history.slice(-1);
    void view.webview.postMessage({type:full?'reset':'patch',messages,first:history[0]?.id,active:active?.id});
  }
  function schedule(){
    if(!disposed&&view?.visible&&!timer)timer=setTimeout(()=>{timer=null;send();},50);
  }
  function add(title,project,kind){
    const item={id:++serial,title,project,kind,time:Date.now(),text:'',log:'',problems:[]};
    history.push(item);
    if(history.length>30)locations.delete(history.shift().id);
    return item;
  }
  function append(text){
    if(disposed)return;
    raw.append(text);
    const item=active||(system??=add('环境与配置','','info'));
    item.log=(item.log+text).slice(-65536);
    if(!active&&text.trim()){
      const line=text.trim().split(/\r?\n/).at(-1);
      item.text=line.slice(0,240);
    }
    schedule();
  }
  const appendLine=text=>append(text+'\n');
  async function show(preserveFocus=true){
    if(disposed)return;
    try{
      if(!view?.visible)await v.commands.executeCommand(viewId+'.focus',{preserveFocus});
      else if(!preserveFocus)view.show(false);
    }catch{raw.show(preserveFocus);}
  }
  function start(title,dir,project,action){
    // Reset the feed once at task start, never between build and programming.
    // Keep the Output channel, the last good memory report and SWD diagnosis.
    if(action==='build'||action==='flash'||action==='debug'){
      clearTimeout(timer);timer=null;
      history.length=0;locations.clear();
    }
    system=null;
    active=add(title,project,'running');
    active.dir=dir;
    appendLine('\n['+title+']  '+(dir||project));
    send(true);void show();return active.id;
  }
  function progress(text,percent,stopping){
    if(!active)return;
    Object.assign(active,{text,percent,stopping,paused:/^(入口暂停|已暂停|单步|命中断点)/.test(text)});schedule();
  }
  function summary(text){if(active){active.note=text;schedule();}}
  function usage(dir,result,published){
    overview.record(dir,result,published);
    if(!active||!active.dir||active.dir.toLowerCase()!==dir.toLowerCase())return;
    active.target=result.target;
    if(result.mapError)active.note='源码调试信息不可用。'+result.mapError;
    schedule();
  }
  function problems(entries,notices=[]){
    if(!active?.dir)return;
    const list=entries.flatMap(([uri,rows])=>rows.map(d=>({uri,range:d.range,message:d.message,warning:d.severity!==v.DiagnosticSeverity.Error}))).slice(0,32);
    locations.set(active.id,list);
    active.notices=notices.slice(0,16).map(s=>s.slice(0,600));
    active.problems=list.map(d=>({file:path.relative(active.dir,d.uri.fsPath).replaceAll('\\','/'),line:d.range.start.line+1,message:d.message.slice(0,600),warning:d.warning}));
    schedule();
  }
  function finish(kind,text,error){
    if(!active)return;
    const errors=active.problems.filter(x=>!x.warning).length;
    if(kind==='error'&&errors)text=active.title+'失败 · '+errors+' 处错误';
    Object.assign(active,{kind,text,error,done:Date.now(),percent:undefined});
    active=undefined;send();
  }
  function clear(){
    overview.clearFault();
    history.splice(0,history.length-(active?1:0));system=null;
    for(const key of locations.keys())if(key!==active?.id)locations.delete(key);
    send(true);
  }
  async function dispatch(m){
    if(disposed||!v.workspace.isTrusted)return;
    if(m?.action==='ready'){send(true);overview.visibility();return;}
    if(m?.action==='problems')return v.commands.executeCommand('workbench.actions.view.problems');
    if(['refresh','settings','quickChange','quickMode','quickFlash'].includes(m?.action))return overview.action(m.action,m);
    if(m?.action==='clear'){clear();return;}
    if(m?.action==='raw'){raw.show(true);return;}
    const item=history.find(x=>x.id===m?.id);
    if(!item)return;
    if(m.action==='stop'&&item===active&&!item.stopping)return v.commands.executeCommand('mcuAssistant.stop',item.id);
    if(m.action==='copy')return v.env.clipboard.writeText(item.log);
    if(m.action==='locate'&&Number.isInteger(m.index)){
      const loc=locations.get(item.id)?.[m.index];
      if(!loc||!v.workspace.getWorkspaceFolder(loc.uri))return;
      const rel=path.relative(item.dir,loc.uri.fsPath);
      if(rel.startsWith('..')||path.isAbsolute(rel))return;
      const doc=await v.workspace.openTextDocument(loc.uri);
      const sel=doc.validateRange(loc.range);
      await v.window.showTextDocument(doc,{selection:sel,preview:false});
    }
  }
  const provider={resolveWebviewView(next){
    view=next;
    const web=view.webview;
    // Set the policy before VS Code renders the webview with its new options.
    web.html='<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;">';
    web.options={enableScripts:true,localResourceRoots:[]};
    const listen=web.onDidReceiveMessage(m=>{
      if(view===next)void dispatch(m).catch(e=>{if(!disposed)appendLine('操作未完成  '+e.message);});
    });
    const visible=next.onDidChangeVisibility(()=>{if(view===next){send(true);overview.visibility();}});
    next.onDidDispose(()=>{listen.dispose();visible.dispose();if(view===next){view=undefined;overview.visibility();}});
    web.html=html();send(true);
  }};
  ctx.subscriptions.push(raw,overview,v.window.registerWebviewViewProvider(viewId,provider),
    v.commands.registerCommand('mcuAssistant.clearMessages',clear),
    v.commands.registerCommand('mcuAssistant.rawLog',()=>raw.show(true)),
    {dispose(){disposed=true;clearTimeout(timer);locations.clear();history.length=0;view=undefined;}});
  return {overview,select:overview.select,diagnosis:overview.diagnosis,operation:overview.operation,show,append,appendLine,start,progress,summary,usage,problems,finish,
    info(text){if(!active)system=null;appendLine(text);if(!active){system.text=text.slice(0,480);send(true);void show();}else summary(text);}};
}
module.exports={create};
