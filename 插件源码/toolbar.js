'use strict';
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const p=require('./project'),flash=require('./flash'),layout=require('./layout');
const {html,actions}=require('./toolbar-panel');
const standalone=new Set(['resources','log','import','newProject','serialMonitor','generateCode']);
const permitted=new Set([...actions,...standalone,'project','stop']);
async function describe(dir){
  if(!dir)return {};
  const {name,target}=await fs.readFile(path.join(dir,'stc.json'),'utf8')
    .then(s=>JSON.parse(s.replace(/^\uFEFF/,''))||{}).catch(()=>({}));
  if(!Object.hasOwn(p.devices,target))return {name:path.basename(dir),target:'配置异常',port:'',valid:false};
  const cfg=await flash.read(dir,target).catch(()=>null);
  const port=!cfg?'检查下载配置':cfg.method==='swd'?'SWD '+cfg.swdKHz+' kHz':cfg.method==='usb'?'USB HID':cfg.port||'未选串口';
  return {target,name:typeof name==="string"&&name||path.basename(dir),port,valid:true,ispUnavailable:cfg?.method==='swd'?'':require('./isp-state').notice()};
}
function attach(ctx,tools,dirs,output,ui,resources){
  const compactKey='stcAssistant.iconsOnly';
  let view,selected,disposed=false,generation=0,revision=0,last,executing='';
  const current=()=>{
    const all=dirs();
    return all.find(x=>selected&&p.key(x)===p.key(selected))||(all.length===1?all[0]:undefined);
  };
  async function refresh(){
    if(disposed||!view?.visible)return;
    const gen=++generation,dir=current(),info=await describe(dir);
    if(disposed||gen!==generation||!view?.visible)return;
    const multi=dirs().length>1;
    const op=ui.state?.();
    const debugging=!!op?.debug||v.debug.activeDebugSession?.type==='stc-link1d';
    const tips={project:dir?(multi?'选择工程\n':'')+dir+'\n'+info.target+' · '+info.port:'选择要操作的 STC 工程',
      resources:'检查并部署官方资源 · '+tools.status.label};
    if(op)tips.stop=op.stopping?'等待当前任务安全结束':'停止'+op.title+'  ·  Shift+F5';
    const enabled=[];
    for(const key of permitted){
      if(key==='log'){enabled.push(key);continue;}
      if(key==='stop'){if(op&&!op.stopping)enabled.push(key);continue;}
      if(executing||ui.busy())continue;
      if(key==='project'){if(multi)enabled.push(key);continue;}
      if(!standalone.has(key)&&!info.valid&&!(key==='manage'&&dir)){
        tips[key]=dir?'请先修正 stc.json':multi?'请先选择上方工程':'请先新建或导入 STC 工程';continue;
      }
      if(info.ispUnavailable&&key==='flash'){tips[key]=info.ispUnavailable;continue;}
      if(key==='linkDebug'&&!layout.supported(info.target)){tips[key]='源码调试需要支持 Link1D 的 STC32 工程';continue;}
      if(debugging&&['linkDebug','flash','downloadMode'].includes(key)){tips[key]='请先结束 Link1D 调试';continue;}
      enabled.push(key);
    }
    const s=tools.status,setup=resources?.state||{},version=s.current?.version||setup.version;
    const state={type:'state',revision:++revision,enabled,tips,op,
      target:dir?(multi?info.name:info.target):multi?'选择工程':'尚未打开工程',
      port:dir?(multi&&p.key(info.name)!==p.key(info.target)?info.target:info.port):'',
      status:setup.needed?'部署官方资源':s.available?'可更新 '+s.available.version:version?'CLI '+version+' · 官方资源':'检查官方资源',
      needed:!!setup.needed,ready:setup.needed===false||(!setup.needed&&!!version),compact:ctx.globalState.get(compactKey,false)};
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
    if(key==='log')return v.commands.executeCommand('stcAssistant.log');
    if(key==='stop'){
      if(msg.id&&msg.id===last.state.op?.id&&msg.id===ui.state?.()?.id)return v.commands.executeCommand('stcAssistant.stop',msg.id);
      return;
    }
    if(executing||ui.busy()||msg.revision!==last.state.revision||last.dir!==current()){update();return;}
    const dir=last.dir;
    executing=key;update();
    try{
      if(key==='project'){
        const list=dirs();
        const items=await Promise.all(list.map(async d=>{
          const x=await describe(d),label=x.name;
          return {label,description:p.key(label)===p.key(x.target)?x.port:x.target,detail:d,dir:d};
        }));
        const choice=await v.window.showQuickPick(items,{title:'选择工具栏操作的工程',matchOnDetail:true});
        if(choice&&dirs().includes(choice.dir))selected=choice.dir;
      }else if(standalone.has(key))await v.commands.executeCommand('stcAssistant.'+key);
      else if(dir&&dirs().includes(dir))await v.commands.executeCommand('stcAssistant.'+key,v.Uri.file(dir));
    }finally{executing='';update();}
  }
  const provider={
    resolveWebviewView(next){
      view=next;last=undefined;
      const web=next.webview;
      web.options={enableScripts:true,localResourceRoots:[]};
      const receive=web.onDidReceiveMessage(m=>{
        if(view===next)void dispatch(m).catch(e=>v.window.showErrorMessage('STC助手  '+e.message));
      });
      const show=()=>{
        update();
        if(next.visible&&resources)void resources.suggest().catch(e=>output.appendLine(e.message));
      };
      const visible=next.onDidChangeVisibility(show);
      next.onDidDispose(()=>{
        receive.dispose();visible.dispose();
        if(view===next){view=undefined;last=undefined;generation++;}
      });
      web.html=html();show();
    }
  };
  ctx.subscriptions.push(v.window.registerWebviewViewProvider('stcAssistant.toolbar',provider),
    v.commands.registerCommand('stcAssistant.toggleLabels',async()=>{
      await ctx.globalState.update(compactKey,!ctx.globalState.get(compactKey,false));update();
    }),
    v.debug.onDidChangeActiveDebugSession(update),
    {dispose(){disposed=true;generation++;view=undefined;last=undefined;}});
  return {select,update,current,onDidSelectProject:selection?.event};
}
module.exports={attach,describe};
