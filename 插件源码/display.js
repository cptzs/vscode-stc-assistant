'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path');
const f=require('./flash'),{createTask}=require('./task');
const titles={deployResources:'部署官方资源',install:'编译器管理',update:'离线更新编译器',devices:'检测串口与 USB',provision:'初始化下载模式',inspectBoard:'读取硬件参数',linkDebug:'Link1D 源码调试',probeBoard:'Link1D 识别芯片',check:'语法与存储检查',build:'编译',buildLib:'生成静态库',flash:'编译并下载'};
const finished={deployResources:'官方资源已就绪',install:'编译器已就绪',update:'编译器已就绪',devices:'设备列表已更新',provision:'串口写入完成，请重新上电验证',inspectBoard:'硬件参数已读取',probeBoard:'芯片识别完成',check:'检查通过',build:'已生成 HEX',buildLib:'已生成静态库',flash:'下载完成'};
function display(ctx,out){
  const port=v.window.createStatusBarItem('stcAssistant.port',v.StatusBarAlignment.Right,95);
  const status=v.window.createStatusBarItem('stcAssistant.operation',v.StatusBarAlignment.Right,96);
  const stopItem=v.window.createStatusBarItem('stcAssistant.stop',v.StatusBarAlignment.Right,97);
  port.name='STC 下载接口';status.name='STC 任务进度';status.command='stcAssistant.log';
  stopItem.name='停止 STC 任务';stopItem.color=new v.ThemeColor('debugIcon.stopForeground');
  let viewId=0,ended=false,hide,tick,current,change=()=>{};
  const state=()=>current?{id:current.id,title:current.title,stopping:current.step.stopping(),debug:!!current.session}:null;
  function notify(){
    if(ended)return;
    const a=state();
    void v.commands.executeCommand('setContext','stcAssistant.canStop',!!a&&!a.stopping);
    if(a){
      stopItem.command=a.stopping?undefined:{command:'stcAssistant.stop',title:'停止',arguments:[a.id]};
      stopItem.text=a.stopping?'$(loading~spin) 正在停止':'$(debug-stop) 停止';
      stopItem.tooltip=a.stopping?'等待任务安全结束':'停止'+a.title+'  ·  Shift+F5';
      stopItem.show();
    }else stopItem.hide();
    out.operation?.(a?{...a,dir:current.dir}:undefined);
    change();
  }
  async function stop(id){
    const task=current;
    if(!task||id!==undefined&&id!==task.id||task.step.stopping())return false;
    task.step.stop();
    if(task.session)await stopDebug(task);
    return true;
  }
  async function stopDebug(task){
    if(!task.session||task.session.type!=='stc-link1d'||task!==current||task.closing)return;
    task.closing=true;
    // Never call stopDebugging without the exact session, even if focus changed.
    try{await v.debug.stopDebugging(task.session);}
    catch(e){
      out.appendLine('结束调试会话时出错  '+e.message);
      task.adapter?.dispose();
    }
  }
  ctx.subscriptions.push(port,status,stopItem,
    v.commands.registerCommand('stcAssistant.log',()=>out.show(true)),
    v.commands.registerCommand('stcAssistant.stop',stop),{
    dispose(){ended=true;clearTimeout(hide);clearInterval(tick);current?.step.stop();}
  });
  async function view(dir){
    const id=++viewId;
    if(!dir||ended){port.hide();return;}
    let c;
    try{
      const t=JSON.parse((await fs.readFile(path.join(dir,'stc.json'),'utf8')).replace(/^\uFEFF/,'')).target;
      c=await f.read(dir,t);
    }catch{}
    if(id!==viewId||ended)return;
    const uart=c?.method==='uart';
    const label=!c?'下载配置':uart?(c.port||'选择串口'):c.method==='swd'?'SWD '+c.swdKHz+' kHz':'USB HID';
    port.text='$(plug) '+label;
    port.tooltip=(c?f.description(c)+'\n':'')+(uart?'点击检测并选择串口':'点击修改下载配置')+'\n'+dir;
    port.command={command:'stcAssistant.downloadMode',title:'下载模式',arguments:[v.Uri.file(dir)]};
    port.show();
  }
  async function run(action,dir,job){
    const title=titles[action];
    if(!title)return job();
    if(current)throw Error('正在'+current.title+'，请先停止当前任务。');
    clearTimeout(hide);
    const project=dir?path.basename(dir):['inspectBoard','probeBoard'].includes(action)?'STC-USB-Link1D':'本机';
    const start=Date.now(),ts=new v.CancellationTokenSource();
    const task={title,dir,id:out.start(title,dir,project,action)};
    current=task;
    const elapsed=()=>((Date.now()-start)/1000).toFixed(1)+' s';
    let rendering='',stage='',released=false;
    function paint(icon,text,detail){
      if(ended)return;
      status.text=icon+' '+text.slice(0,36)+'  '+elapsed();
      status.tooltip=project+' · '+title+'\n'+detail+'\n点击查看 STC 消息';
      status.show();
    }
    function update(text,n,stopping,critical){
      if(ended||current!==task)return;
      stage=text;
      const label=(Number.isFinite(n)?n+'%  ':'')+text;
      const msg=stopping?(critical?'已请求停止，等待固件写入和校验结束':task.session?'正在清除断点并断开 Link1D':'正在停止')+(text?' · '+label:''):label;
      if(rendering!==msg){
        rendering=msg;
        out.appendLine('['+elapsed()+'] '+msg);
        out.progress(msg,n,stopping);
        if(stopping&&!task.notified){task.notified=true;notify();}
      }
      paint('$(sync~spin)',rendering,rendering);
    }
    function finish(kind,detail,reason){
      if(released)return;
      released=true;
      clearInterval(tick);ts.dispose();
      if(current!==task)return;
      current=null;
      if(ended)return;
      const icon={success:'$(check)',error:'$(error)',stopped:'$(circle-slash)'}[kind];
      paint(icon,detail,reason||detail);
      out.appendLine('['+elapsed()+'] '+detail+(reason?'  '+reason:''));
      out.finish(kind,detail,reason);
      notify();hide=setTimeout(()=>status.hide(),18000);
    }
    const step=task.step=createTask(update,ts);
    step.bindDebug=(session,adapter)=>{
      task.session=session;task.adapter=adapter;notify();
      adapter.onStatus=message=>{if(!step.stopping())update(message);};
      adapter.onClose=err=>{
        if(err)finish('error','调试结束时发生错误',err.message);
        else finish('success','调试已结束，断点已清除，CPU 已恢复运行');
      };
      if(step.stopping())void stopDebug(task);
    };
    notify();
    step('准备'+title);
    tick=setInterval(()=>paint('$(sync~spin)',rendering,rendering),1000);
    try{
      const result=await job(step);
      if(released)return;
      if(task.session){
        if(step.stopping())await stopDebug(task);
        else if(stage==='打开 VS Code 源码调试面板')step('Link1D 调试中');
        return result;
      }
      step.check();
      if(!result)finish('stopped',title+'已取消');
      else finish('success',(action==='build'&&result.target==='STC32F12K54'?'兼容编译 · 已生成 HEX':finished[action]||title+'完成')+
        (Number.isInteger(result.bytes)?'  '+result.bytes+' B':'')+
        (action==='build'&&result.accelerationText&&(!result.acceleration||Object.values(result.acceleration).some(n=>n>0))?' · '+result.accelerationText:''));
      return result;
    }catch(e){
      if(e.code==='STC_STOP'){
        if(task.session&&!released)await stopDebug(task);
        else finish('stopped',step.didWrite()?'已安全结束，固件已写入'+(action==='linkDebug'?'，未进入调试':''):title+'已停止');
        return;
      }
      finish('error',title+'失败 · '+stage,e.message||String(e));
      // The panel already contains the error and any source locations.
      return;
    }
  }
  return {view,run,busy:()=>!!current,state,onChange:fn=>{change=fn;}};
}
module.exports={display};
