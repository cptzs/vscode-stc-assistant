'use strict';
const path=require('node:path'),crypto=require('node:crypto');
const {request}=require('./session-service');
const {valid}=require('./debug-handoff');
const {Adapter}=require('./shared-adapter');
const type='mcu-shared';
function attach(ctx,v,ui,dirs,startDebug,canReceive){
  const {window,commands,workspace,debug}=v;
  let active,pending;
  const sub=x=>ctx.subscriptions.push(x);
  function register(id,fn){
    sub(commands.registerCommand('mcuAssistant.'+id,async()=>{
      try{
        if(!workspace.isTrusted)throw Error('请先核对工作区信任。');
        await fn();
      }catch(e){void window.showErrorMessage(e.message);}
    }));
  }
  sub(debug.registerDebugAdapterDescriptorFactory(type,{
    createDebugAdapterDescriptor(session){
      if(!pending||session.configuration.channel!==pending.channel)throw Error('请通过单片机开发助手启动共享调试。');
      const {adapter,step}=pending;
      pending=null;active=adapter;step.bindDebug(session,adapter);
      return new v.DebugAdapterInlineImplementation(adapter);
    }
  }));
  async function show(dir,step,connect){
    if(active||pending)throw Error('请先结束当前共享调试。');
    const channel=crypto.randomUUID();
    const adapter=new Adapter(v,dir,connect,item=>{if(active===item)active=null;});
    pending={adapter,step,channel};
    try{
      const ok=await debug.startDebugging(workspace.getWorkspaceFolder(v.Uri.file(dir)),{
        name:'共享调试 · '+path.basename(dir),type,request:'attach',channel,internalConsoleOptions:'neverOpen'
      });
      if(!ok||pending)throw Error('共享调试窗口启动失败。');
      return {summary:'共享调试'};
    }catch(e){
      if(active===adapter)adapter.dispose();
      throw e;
    }finally{if(pending?.channel===channel)pending=null;}
  }
  ui.setShared(async(dir,step,launch)=>{
    const initial=await launch(ctx.globalStorageUri.fsPath);
    try{
      step.check();
      await show(dir,step,async()=>initial);
      return initial.summary;
    }catch(e){
      // Only the still-authorized owner can close a failed launch.
      await request(dir,{cmd:'debug close',session:initial.session,stop:initial.stopId,leave:'halt'}).catch(()=>{});
      throw e;
    }
  });
  register('debugShared',()=>ui.launchShared(startDebug));
  register('debugReceive',async()=>{
    if(ui.busy()||active||pending)throw Error('请先结束当前窗口的任务。');
    const roots=dirs();
    const dir=roots.length===1?roots[0]:await window.showQuickPick(roots,{title:'接收 CLI 调试 · 选择原工程'});
    if(!dir)return;
    if(!await canReceive(dir))throw Error('当前工程不支持接收调试会话。');
    const ticket=(await window.showInputBox({title:'接收 CLI 调试控制权',prompt:'确认接管 '+dir+' 的暂停会话。粘贴 debug offer 返回的一次性凭据。',password:true,ignoreFocusOut:true,
      validateInput:t=>valid(t.trim())?undefined:'请填写 40 位移交凭据。'}))?.trim();
    if(!ticket||!workspace.isTrusted)return;
    await receiveDebug(dir,ticket);
  });
  // Brand extensions can pass a user-provided one-time credential without persisting it in launch.json.
  async function receiveDebug(dir,ticket){
    if(!workspace.isTrusted||!workspace.getWorkspaceFolder(v.Uri.file(dir))||!valid(ticket))
      throw Error('请在受信任的原工程窗口使用有效的移交凭据。');
    if(!await canReceive(dir))throw Error('当前工程不支持接收调试会话。');
    if(ui.busy()||active||pending)throw Error('请先结束当前窗口的任务。');
    return ui.run('debug',dir,step=>show(dir,step,()=>request(dir,{cmd:'debug accept',ticket,approval:'HANDOFF',to:'gui'})));
  }
  function current(){
    if(!active?.connected||active.ended)throw Error('请先启动可移交调试，或接收 CLI 的暂停会话。');
    return active;
  }
  register('debugOffer',async()=>{
    const item=current();
    const action='生成并复制凭据';
    if(await window.showWarningMessage('将 '+item.part+' 的调试控制权交给 CLI？',
      {modal:true,detail:'暂停现场与断点将保留。60 秒内持有凭据的进程可接管此目标。仅交给可信 Agent。确认接管后可以关闭 VS Code。空闲 10 分钟会释放探针，目标可能仍暂停。'},action)!==action)return;
    const r=await item.offer();
    try{await v.env.clipboard.writeText(r.ticket);}
    catch(e){await item.revoke();throw e;}
    void window.showInformationMessage('凭据已复制。CLI 在原工程运行 debug accept --ticket - --approval HANDOFF，通过标准输入传入。60 秒内有效。');
  });
  register('debugRevoke',async()=>{await current().revoke();});
  register('debugPoints',async()=>{
    const item=current(),r=await item.enqueue(()=>item.ask('debug resources'));
    const choices=[{label:'$(add) 添加共享监视变量'},...r.monitors.map(p=>({label:'移除监视 · '+p.expr,cmd:'watch remove',point:p.pointId})),
      ...r.points.map(p=>({label:'移除断点 · '+(p.location||p.expr||p.address),cmd:'break remove',point:p.pointId}))];
    const choice=await window.showQuickPick(choices,{title:'共享监视和断点 · 暂停时设置，移交后保留'});
    if(!choice)return;
    const expr=!choice.cmd?await window.showInputBox({title:'监视变量名'}):undefined;
    if(!choice.cmd&&!expr)return;
    await item.enqueue(()=>item.ask(choice.cmd||'watch monitor',{point:choice.point,expr}));
    item.event('invalidated',{areas:['variables']});
  });
  return receiveDebug;
}
module.exports={attach};
