'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path');
const {createTask}=require('./task');
const commonTitles={check:'语法与存储检查',build:'编译',flash:'编译并下载',debug:'源码调试'};
const commonFinished={check:'检查通过',build:'已生成固件',flash:'下载完成'};
function display(ctx,out,describePort){
  const scope=new (require('node:async_hooks').AsyncLocalStorage)();
  let share;
  const sharing=()=>!!share&&(scope.getStore()===true||v.workspace?.getConfiguration?.('mcuAssistant')?.get?.('sharedDebug')===true);
  const port=v.window.createStatusBarItem('mcuAssistant.port',v.StatusBarAlignment.Right,95);
  const status=v.window.createStatusBarItem('mcuAssistant.operation',v.StatusBarAlignment.Right,96);
  const stopItem=v.window.createStatusBarItem('mcuAssistant.stop',v.StatusBarAlignment.Right,97);
  port.name='MCU 下载接口';status.name='MCU 任务进度';status.command='mcuAssistant.log';
  stopItem.name='停止 MCU 任务';stopItem.color=new v.ThemeColor('debugIcon.stopForeground');
  let viewId=0,ended=false,hide,tick,current,change=()=>{};
  const state=()=>current?{id:current.id,title:current.title,stopping:current.step.stopping(),debug:!!current.session}:null;
  function notify(){
    if(ended)return;
    const a=state();
    void v.commands.executeCommand('setContext','mcuAssistant.canStop',!!a&&!a.stopping);
    if(a){
      stopItem.command=a.stopping?undefined:{command:'mcuAssistant.stop',title:'停止',arguments:[a.id]};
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
    if(!task.session||task!==current||task.closing)return;
    task.closing=true;
    // Never call stopDebugging without the exact session, even if focus changed.
    try{await v.debug.stopDebugging(task.session);}
    catch(e){
      out.appendLine('结束调试会话时出错  '+e.message);
      task.adapter?.dispose();
    }
  }
  ctx.subscriptions.push(port,status,stopItem,
    v.commands.registerCommand('mcuAssistant.log',()=>out.show(true)),
    v.commands.registerCommand('mcuAssistant.stop',stop),{
    dispose(){ended=true;clearTimeout(hide);clearInterval(tick);current?.step.stop();}
  });
  async function view(dir){
    const id=++viewId;
    if(!dir||ended){port.hide();return;}
    const data=await describePort?.(dir);
    if(id!==viewId||ended)return;
    if(!data){port.hide();return;}
    port.text='$(plug) '+data.label;
    port.tooltip=data.tip+'\n'+dir;
    port.command={command:'mcuAssistant.downloadMode',title:'下载模式',arguments:[v.Uri.file(dir)]};
    port.show();
  }
  async function run(action,dir,job,profile={}){
    const title=profile.titles?.[action]||commonTitles[action];
    if(!title)return job();
    if(current)throw Error('正在'+current.title+'，请先停止当前任务。');
    clearTimeout(hide);
    const project=dir?path.basename(dir):profile.device?.[action]||'本机';
    const start=Date.now(),ts=new v.CancellationTokenSource();
    const task={title,dir,id:out.start(title,dir,project,action)};
    current=task;
    const elapsed=()=>((Date.now()-start)/1000).toFixed(1)+' s';
    let rendering='',stage='',released=false;
    function paint(icon,text,detail){
      if(ended)return;
      status.text=icon+' '+text.slice(0,36)+'  '+elapsed();
      status.tooltip=project+' · '+title+'\n'+detail+'\n点击查看 MCU 消息';
      status.show();
    }
    function update(text,n,stopping,critical){
      if(ended||current!==task)return;
      stage=text;
      const label=(Number.isFinite(n)?n+'%  ':'')+text;
      const msg=stopping?(critical?'已请求停止，等待固件写入和校验结束':task.session?'正在断开调试器':'正在停止')+(text?' · '+label:''):label;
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
    if(action==='debug'&&sharing())step.share=launch=>share(dir,step,launch);
    step.bindDebug=(session,adapter)=>{
      task.session=session;task.adapter=adapter;notify();
      adapter.onStatus=message=>{if(!step.stopping())update(message);};
      adapter.onClose=(err,message)=>{
        if(err)finish('error','调试结束时发生错误',err.message);
        else finish('success',message||profile.debugEnd||'调试已结束');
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
        else if(stage==='打开 VS Code 源码调试面板')step(title+'中');
        return result;
      }
      step.check();
      if(!result)finish('stopped',title+'已取消');
      else finish('success',(result.summary|| profile.finished?.[action]||commonFinished[action]||title+'完成')+
        (Number.isInteger(result.bytes)?'  '+result.bytes+' B':'')+
        (action==='build'&&result.accelerationText&&(!result.acceleration||Object.values(result.acceleration).some(n=>n>0))?' · '+result.accelerationText:''));
      return result;
    }catch(e){
      if(e.code==='MCU_STOP'){
        if(task.session&&!released)await stopDebug(task);
        else finish('stopped',step.didWrite()?'已安全结束，固件已写入'+(action==='debug'?'，未进入调试':''):title+'已停止');
        return;
      }
      finish('error',title+'失败 · '+stage,e.message||String(e));
      // The panel already contains the error and any source locations.
      return;
    }
  }
  const shared={busy:()=>!!current,state};
  return {view,run,...shared,sharing,setShared:fn=>{share=fn;},launchShared:fn=>scope.run(true,fn),onChange:fn=>{change=fn;},
    scope:profile=>({...shared,run:(name,dir,job)=>run(name,dir,job,profile)})};
}
module.exports={display};
