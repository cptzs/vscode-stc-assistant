'use strict';
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const p=require('./stm32-project'),builder=require('./stm32-build');
const {workspace,window,commands,Uri}=v;
function options(){
  const c=require('./stm-config').current();
  return {onConfigured:require('./stm-editor-config').intelligence,...Object.fromEntries(['gcc','ninja','cmake','firmware'].map(k=>[k,c.get(k)||undefined]))};
}
async function selectFolder(title){
  return (await window.showOpenDialog({title,canSelectFiles:false,canSelectFolders:true,canSelectMany:false}))?.[0];
}
const {pick}=require('./stm32-picker');
async function resolveCube(ioc){
  const desc=await p.inspect(ioc);
  if(!desc.choices)return desc;
  const selected=await pick(desc.choices);
  if(selected)return p.inspect(ioc,selected.part);
}
async function wizard(importing,out,ui,ctx){
  let opt=options(),ioc,framework,target;
  if(!importing){
    const choice=await window.showQuickPick([
      {id:'cmsis',label:'CMSIS 空白工程',description:'器件头文件和空循环'},
      {id:'hal',label:'HAL 基础工程',description:'HAL_Init 和 SysTick 时基，不初始化外设'},
      {id:'cube',label:'导入 STM32CubeMX 生成结果',description:'CMake + GCC · 选择 .ioc'}
    ],{title:'STM32F103 · 选择工程来源'});
    if(!choice)return;
    framework=choice.id;importing=framework==='cube';
    if(!importing){
      target=(await pick())?.part;
      if(!target)return;
    }
  }
  if(importing){
    const selected=await window.showOpenDialog({title:'选择 CubeMX 已生成的 CMake + GCC 工程',canSelectMany:false,filters:{STM32CubeMX:['ioc']}});
    if(!selected?.length)return;
    ioc=selected[0].fsPath;
    const config=await resolveCube(ioc);
    if(!config)return;
    target=config.part;
    const reply=await window.showInformationMessage('导入 '+config.part+' · '+path.basename(ioc),{modal:true,
      detail:(config.confirm?'请核对 '+target+' 的封装和容量，末尾 x 代表未指定温度等级。\n':'')+'将源码复制到独立目录，然后运行 CMake 配置智能提示。CMake 脚本能执行本机命令，仅导入可信工程。'},'确认并导入');
    if(!reply)return;
  }else if(!opt.firmware){
    try{opt.firmware=await p.firmware(undefined,target);}catch{
      await commands.executeCommand('mcuAssistant.components','stm32',['firmware']);return;
    }
  }
  await builder.tools(opt);
  const dest=await selectFolder('选择空文件夹 · 在当前窗口打开 '+target);
  if(!dest||!workspace.isTrusted||ui.busy())return;
  const dir=dest.fsPath;
  await window.withProgress({location:v.ProgressLocation.Notification,title:target+' · 创建工程并配置智能提示'},async()=>{
    if(ioc)await p.importCube(ioc,dir,true,target);
    else await p.create(dir,framework,opt.firmware,target);
    try{await builder.configure(dir,{...opt,log:s=>out.appendLine(s)});}
    catch(e){
      out.appendLine(e.message);
      await window.showWarningMessage('源码已保存。CMake 配置未完成，请修正后按 F7 重试。'+e.message);
    }
  });
  if(ui.busy())return out.info('请在任务结束后打开 '+dir);
  await ctx.globalState.update('stm32.openMain',dir);
  await commands.executeCommand('vscode.openFolder',dest,{forceReuseWindow:true});
}
function attach(ctx,out){
  const problems=v.languages.createDiagnosticCollection('STM32 GCC');
  const published=new Map();
  let roots=[];
  const locate=uri=>uri?.scheme==='file'&&roots.find(dir=>p.inside(dir,uri.fsPath));
  function report(dir){
    const diags=v.languages.getDiagnostics().filter(([uri])=>locate(uri)===dir).flatMap(([,rows])=>rows).filter(d=>d.severity===v.DiagnosticSeverity.Error);
    const cfg=workspace.getConfiguration('C_Cpp',Uri.file(dir));
    const available=v.extensions.getExtension('ms-vscode.cpptools')&&cfg.get('intelliSenseEngine')!=='disabled';
    out.diagnosis(dir,diags.length?{kind:'error',text:diags.length+' 个错误',detail:diags[0].message}:
      available?{kind:'ok',text:'当前无错误',detail:'Microsoft C/C++ · 查看问题'}:{kind:'warn',text:'请启用 Microsoft C/C++'});
  }
  ctx.subscriptions.push(problems,v.languages.onDidChangeDiagnostics(e=>{
    for(const dir of new Set(e.uris.map(locate).filter(Boolean)))report(dir);
  }),workspace.onDidChangeTextDocument(e=>{
    if(e.contentChanges.length&&locate(e.document.uri))problems.delete(e.document.uri);
  }));
  async function scan(){
    const found=[];
    for(const f of workspace.workspaceFolders||[]){
      const dir=f.uri.fsPath;
      if(f.uri.scheme!=='file'||!await p.file(path.join(dir,'mcu.json')))continue;
      try{
        const m=JSON.parse(await p.text(path.join(dir,'mcu.json')));
        if(m.platform==='stm32'&&p.devices.get(m.part))found.push(dir);
      }catch{}
    }
    roots=found;
    await commands.executeCommand('setContext','stmAssistant.hasProject',roots.length>0);
    const pending=ctx.globalState.get('stm32.openMain');
    const opened=pending&&found.find(d=>d.toLowerCase()===pending.toLowerCase());
    if(opened){
      await ctx.globalState.update('stm32.openMain',undefined);
      const m=await p.read(opened);
      await window.showTextDocument(Uri.file(path.join(opened,m.main)),{preview:false});
      if(!v.extensions.getExtension('ms-vscode.cpptools')){
        void window.showInformationMessage('STM32 实时提示需要启用 Microsoft C/C++ 扩展。','查看扩展')
          .then(answer=>answer&&commands.executeCommand('extension.open','ms-vscode.cpptools'));
      }
    }
    for(const dir of roots)report(dir);
    return roots;
  }
  async function build(dir,step,check,verifyLink){
    step('保存 STM32 工程文件');
    for(const doc of workspace.textDocuments){
      if(doc.isDirty&&locate(doc.uri)===dir&&/\.(?:c|cc|cpp|h|hpp|inc|s|ld|cmake|txt|json|ioc)$/i.test(doc.fileName)){
        step.check();if(!await doc.save())throw Error('保存失败 '+doc.fileName);
      }
    }
    for(const uri of published.get(dir)||[])problems.delete(uri);
    const byFile=new Map();
    function log(line){
      out.appendLine(line);
      require('./stm-editor-diagnostics').append(byFile,dir,line,'Arm GCC');
    }
    try{
      const result=await builder.build(dir,{...options(),events:hardware.get(dir).events,step,check,log,verifyLink});
      out.usage(dir,result,!check);
      return result;
    }finally{
      const items=[...byFile].map(([f,rows])=>[Uri.file(f),rows]);
      problems.set(items);published.set(dir,items.map(([uri])=>uri));out.problems(items);
    }
  }
  const traces=require('./stm32-trace-view').register(ctx,locate);
  const hardware=require('./stm32-debug').controller(ctx,out,build,options,traces);
  async function changeTarget(dir,ui){
    const m=await p.metadata(dir),from=p.devices.get(m.part);
    let to;
    if(m.build.owner==='cubemx'){
      const ioc=path.join(dir,m.ioc);
      const op=await window.showQuickPick(['用 CubeMX 打开 .ioc','同步重新生成的工程'],{title:from.part+' · 在 CubeMX 中更换芯片并生成 CMake 工程'});
      if(!op)return;
      if(op.startsWith('用')){
        if(!await p.file(ioc)||!await v.env.openExternal(Uri.file(ioc)))throw Error('请使用 CubeMX 打开 '+ioc);
        return;
      }
      const desc=await resolveCube(ioc);
      if(!desc)return;
      to=p.devices.get(desc.part);
      if(desc.confirm&&to.ref===from.ref)to=from;
    }else to=await pick(p.devices.list,from);
    if(!to)return;
    const show=d=>d.part+' · '+d.pkg+' · '+d.flashKiB+' KiB Flash · '+d.ramKiB+' KiB SRAM · '+d.macro;
    if(!await window.showWarningMessage('更新目标器件并重新配置 CMake？',{modal:true,
      detail:[show(from),'→ '+show(to),'保留用户源码。请核对引脚、时钟及外设。不会烧录。'].join('\n')},'确认更新'))return;
    if(!workspace.isTrusted||ui.busy())return;
    if(workspace.textDocuments.some(doc=>doc.isDirty&&locate(doc.uri)===dir))throw Error('请先保存工程文件。');
    return ui.run('stm32Target',dir,async step=>{
      const opt=options();
      step('更新目标器件',5);
      await p.retarget(dir,from.part,to.part,opt.firmware,()=>builder.configure(dir,{...opt,step,log:s=>out.appendLine(s)}));
      for(const uri of published.get(dir)||[])problems.delete(uri);
      return {summary:'已切换到 '+to.part+' · 按 F7 重新编译'};
    });
  }
  const manage=require('./stm32-manager').create(ctx,options,build,changeTarget);
  return {locate,scan,build,manage,hardware,has:dir=>roots.includes(dir),dirs:()=>roots};
}
module.exports={attach,wizard};
