'use strict';
const v=require('vscode');
const keyOf=s=>String(s||'').toLowerCase();
const {html,actions}=require('./toolbar-panel');
const standalone=new Set(['resources','log','import','newProject','serialMonitor','generateCode']);
const permitted=new Set([...actions,...standalone,'project','stop']);
function attach(ctx,platforms,dirs,output,ui){
  const describeProject=dir=>dir?platforms.forDir(dir)?.describe(dir)||{}:{};
  const compactKey='mcuAssistant.iconsOnly';
  let view,selected,disposed=false,generation=0,revision=0,last,executing='';
  const current=()=>{
    const all=dirs();
    return all.find(x=>selected&&keyOf(x)===keyOf(selected))||(all.length===1?all[0]:undefined);
  };
  async function refresh(){
    if(disposed||!view?.visible)return;
    const gen=++generation,dir=current(),info=await describeProject(dir);
    if(disposed||gen!==generation||!view?.visible)return;
    const multi=dirs().length>1;
    const op=ui.state?.();
    const platform=platforms.forDir(dir);
    const cfg=platform?.toolbar(info,dir)||{actions:[],status:'组件管理',tips:{resources:'管理开发组件'}};
    const tips={...cfg.tips,resources:'开发环境管理中心 · 在线安装与离线包',project:dir?(multi?'选择工程\n':'')+dir+'\n'+info.target+' · '+info.port:'选择工程'};
    if(op)tips.stop=op.stopping?'等待当前任务安全结束':'停止'+op.title+'  ·  Shift+F5';
    const enabled=['log'];
    if(op&&!op.stopping)enabled.push('stop');
    if(!executing&&!ui.busy()){
      enabled.push('newProject','import','serialMonitor','resources');
      if(multi)enabled.push('project');
      for(const key of cfg.actions)if(!enabled.includes(key))enabled.push(key);
      if(v.debug.activeDebugSession&&dir){
        for(const key of ['debug','flash','manage','downloadMode'])if(enabled.includes(key))enabled.splice(enabled.indexOf(key),1);
      }
    }
    const state={type:'state',revision:++revision,enabled,tips,op,
      target:dir?(multi?info.name:info.target):multi?'选择工程':'尚未打开工程',
      port:dir?(multi&&keyOf(info.name)!==keyOf(info.target)?info.target:info.port):'',
      status:cfg.status,needed:!!cfg.needed,ready:!!cfg.ready,compact:ctx.globalState.get(compactKey,false),downloadLabel:cfg.downloadLabel};
    last={state,dir};
    await view.webview.postMessage(state);
  }
  const selection=v.EventEmitter?new v.EventEmitter():null;
  if(selection)ctx.subscriptions.push(selection);
  let lastProject;
  const update=()=>{
    const project=current();
    if(lastProject!==project){lastProject=project;selection?.fire(project);}
    output.select?.(project);void refresh().catch(e=>output.appendLine('工具栏刷新失败  '+e.message));};
  function select(dir){
    if(dir)selected=dir;
    update();
  }
  async function dispatch(msg){
    if(!v.workspace.isTrusted||disposed)return;
    const key=msg?.action;
    if(key==='ready'){update();return;}
    if(!permitted.has(key)||!last||!last.state.enabled.includes(key))return;
    if(key==='log')return v.commands.executeCommand('mcuAssistant.log');
    if(key==='stop'){
      if(msg.id&&msg.id===last.state.op?.id&&msg.id===ui.state?.()?.id)return v.commands.executeCommand('mcuAssistant.stop',msg.id);
      return;
    }
    if(executing||ui.busy()||msg.revision!==last.state.revision||last.dir!==current()){update();return;}
    const dir=last.dir;
    executing=key;update();
    try{
      if(key==='project'){
        const list=dirs();
        const items=await Promise.all(list.map(async d=>{
          const x=await describeProject(d),label=x.name;
          return {label,description:keyOf(label)===keyOf(x.target)?x.port:x.target,detail:d,dir:d};
        }));
        const choice=await v.window.showQuickPick(items,{title:'选择工具栏操作的工程',matchOnDetail:true});
        if(choice&&dirs().includes(choice.dir))selected=choice.dir;
      }else if(key==='resources'){
        await v.commands.executeCommand('mcuAssistant.components');
      }
      else {
        const action=platforms.forDir(dir)?.commands?.[key]||'mcuAssistant.'+key;
        if(standalone.has(key))await v.commands.executeCommand(action);
        else if(dir&&dirs().includes(dir))await v.commands.executeCommand(action,v.Uri.file(dir));
      }
    }finally{executing='';update();}
  }
  const provider={
    resolveWebviewView(next){
      view=next;last=undefined;
      const web=next.webview;
      // VS Code can render the initial empty document as soon as scripts are enabled.
      web.html='<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;">';
      web.options={enableScripts:true,localResourceRoots:[]};
      const receive=web.onDidReceiveMessage(m=>{
        if(view===next)void dispatch(m).catch(e=>v.window.showErrorMessage('单片机开发助手  '+e.message));
      });
      const show=()=>{
        update();
        if(next.visible)void platforms.forDir(current())?.suggest?.().catch(e=>output.appendLine(e.message));
      };
      const visible=next.onDidChangeVisibility(show);
      next.onDidDispose(()=>{
        receive.dispose();visible.dispose();
        if(view===next){view=undefined;last=undefined;generation++;}
      });
      web.html=html();show();
    }
  };
  ctx.subscriptions.push(v.window.registerWebviewViewProvider('mcuAssistant.toolbar',provider),
    v.commands.registerCommand('mcuAssistant.toggleLabels',async()=>{
      await ctx.globalState.update(compactKey,!ctx.globalState.get(compactKey,false));update();
    }),
    v.debug.onDidChangeActiveDebugSession(update),
    {dispose(){disposed=true;generation++;view=undefined;last=undefined;}});
  return {select,update,current,onDidSelectProject:selection?.event};
}
module.exports={attach};
