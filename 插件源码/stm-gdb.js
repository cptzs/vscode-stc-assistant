'use strict';
const v=require('vscode');
async function attachGdb(ctx,dir,config,server,step,traces,c,desc){
  // Only own the session using this server's unique endpoint.
  const matches=s=>s.type==='cppdbg'&&s.configuration.miDebuggerServerAddress===config.miDebuggerServerAddress;
  let session,closed=false;
  const adapter={dispose(){void server.stop();}};
  const dispose=async err=>{
    if(closed)return;
    closed=true;
    start.dispose();end.dispose();traces?.end(session);
    await server.stop();
    adapter.onClose?.(err);
  };
  const start=v.debug.onDidStartDebugSession(s=>{
    if(!matches(s))return;
    session=s;step.bindDebug(s,adapter);
    void traces?.begin(s,server,c,desc).catch(e=>v.window.showWarningMessage('事件跟踪 · '+e.message));
    adapter.onStatus?.(config.name+' · GDB 源码调试');
  });
  const end=v.debug.onDidTerminateDebugSession(s=>{if(matches(s))void dispose();});
  const cleanup={dispose:()=>void dispose()};
  ctx.subscriptions.push(cleanup);
  server.closed.then(()=>{
    const i=ctx.subscriptions.indexOf(cleanup);
    if(i>=0)ctx.subscriptions.splice(i,1);
  });
  server.closed.then(()=>{if(!closed)void dispose(Error('OpenOCD 已断开。'));});
  try{
    const ok=await v.debug.startDebugging(v.workspace.getWorkspaceFolder(v.Uri.file(dir)),config);
    if(!ok||!session)throw Error('调试器启动失败，请查看 VS Code 调试控制台。');
  }catch(e){await dispose(e);throw e;}
}
module.exports={attachGdb};
