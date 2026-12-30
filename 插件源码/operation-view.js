'use strict';
// Read the same public progress channel as other clients. Never open a second probe.
const bus=require('./operation-bus');
function attach(ctx,v){
  ctx.subscriptions.push(v.commands.registerCommand('mcuAssistant.operations',async()=>{
    const home=ctx.globalStorageUri.fsPath,ui=v.window;
    try{
      const [tasks,sessions]=await Promise.all([bus.list(home),bus.list(home,'debug')]);
      if(!tasks.length&&!sessions.length)return ui.showInformationMessage('当前配置暂无 CLI 任务或调试会话。');
      const pick=await ui.showQuickPick([...sessions,...tasks].map(r=>({
        label:(r.kind==='debug'?'$(debug-alt) ':'$(terminal) ')+r.command+'  '+(r.part||r.project||''),
        description:r.state+' · '+r.started,detail:r.last?.step,job:r.job
      })),{title:'后台任务与调试会话',placeHolder:'选择任务查看最近进度或请求停止'});
      if(!pick)return;
      const record=await bus.query(home,pick.job,'observe');
      const lines=record.events.slice(-10).map(e=>e.step).join('\n');
      const view=record.view;
      const detail=view?[
        '当前控制端　'+(view.owner==='gui'?'VS Code':'CLI'),
        view.hostPid&&'独立宿主 PID　'+view.hostPid,
        '目标状态　'+({halted:'已暂停',running:'运行中'}[view.targetState]||'待核实'),
        view.transfer?'正在移交给 '+(view.transfer.to==='gui'?'VS Code':'CLI')+' · '+view.transfer.expires:'',
        view.busy?'正在执行任务':'',view.func&&('函数　'+view.func),view.line&&('行号　'+view.line),
        view.time&&('最近快照　'+view.time)
      ].filter(Boolean).join('\n'):lines;
      const stop='请求停止';
      const receive='接收 CLI 调试';
      const choice=await ui.showInformationMessage(record.command+' · '+record.state,{modal:true,detail},
        ...(record.cancellable?[stop]:view?.transfer?.to==='gui'?[receive]:[]));
      if(choice===stop)await bus.query(home,pick.job,'cancel');
      if(choice===receive)await v.commands.executeCommand('mcuAssistant.debugReceive');
    }catch(e){ui.showErrorMessage(e.message);}
  }));
}
module.exports={attach};
