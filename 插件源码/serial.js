'use strict';
const windows=require('./system-ports');
const {create,validate,payload,runWorker}=require('./serial-session');
function attach(ctx,ui,out){
  const v=require('vscode');
  let panel,session,closing;
  const stateKey='mcu.serial.options';
  async function open(){
    if(panel){panel.reveal();return;}
    if(closing)await closing;
    if(panel||!v.workspace.isTrusted)return;
    const win=panel=v.window.createWebviewPanel('mcuAssistant.serial','串口助手',v.ViewColumn.Active,
      {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[],enableCommandUris:false});
    const post=m=>{if(win===panel)void win.webview.postMessage(m).then(undefined,()=>{});};
    const active=session=create(m=>{
      post(m);
      if(m.type==='state'&&m.phase==='open'&&m.note.startsWith('已连接'))void ctx.globalState.update(stateKey,active.config);
    });
    let scanning=false,opening=false;
    async function scan(){
      if(scanning)return;
      scanning=true;
      try{post({type:'ports',ports:await windows.list(),saved:ctx.globalState.get(stateKey)});}
      catch{post({type:'ports',ports:[],saved:ctx.globalState.get(stateKey),message:'系统未返回串口。请检查设备连接和端口权限。'});}
      finally{scanning=false;}
    }
    const receiver=win.webview.onDidReceiveMessage(async m=>{
      if(!v.workspace.isTrusted||panel!==win||!m)return;
      try{
        if(m.action==='ready'){active.report();return await scan();}
        if(m.action==='scan')return await scan();
        if(m.action==='close')return await active.close();
        if(m.action==='stop')return active.cancel();
        if(m.action==='clear')return active.clear();
        if(m.action==='ack')return active.ack(m.seq);
        if(m.action==='open'){
          if(opening||active.config||ui.busy()||!win.visible)throw Error('请等待当前任务结束再打开串口。');
          const c=validate(m.config);
          opening=true;
          try{
            const list=await windows.list();
            if(!list.some(d=>d.port===c.port))throw Error('所选串口已断开，请刷新列表。');
            await active.connect(c,'editor',()=>{
              if(!win.visible||panel!==win||ui.busy()||!v.workspace.isTrusted)throw Error('连接已取消。');
            });
          }finally{opening=false;}
        }
        if(m.action==='send'&&win.visible)active.write(m);
        if(m.action==='copy'&&win.visible&&typeof m.text==='string'&&m.text.length<=3500000){
          await v.env.clipboard.writeText(m.text);active.report('已复制当前显示的记录。');
        }
      }catch(e){active.report(e.message||'操作失败',true);}
    });
    const visibility=win.onDidChangeViewState(()=>active.visible(win.visible));
    win.onDidDispose(()=>{receiver.dispose();visibility.dispose();if(panel===win){panel=undefined;closing=active.dispose();}});
    win.webview.html=require('./serial-panel').html();
  }
  ctx.subscriptions.push({dispose(){panel?.dispose();}});
  return {open,connected:()=>!!session?.config,releaseForDownload:async(port,step)=>{
    if(!session||!await session.releaseForDownload(port,step))return false;
    out.appendLine('已关闭串口助手的 '+port+'，下载后不会自动打开。');
    return true;
  }};
}
module.exports={attach,create,validate,payload,runWorker};
