'use strict';
const v=require('vscode');
const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
const stateKey=(dir,part)=>'stmAssistant.lastBuild.'+hash(dir.replaceAll('\\','/').toLowerCase()+'|'+part);

function overview(ctx,owner,post,visible){
  let dir,revision=0,active,closed;
  const live=new Map(),saved=new Map();
  async function show(){
    const n=++revision,base=dir;
    if(!base||closed||!visible())return;
    try{
      const backend=owner(base),m=await backend.metadata(base);
      if(n!==revision||closed)return;
      const key=stateKey(base,m.part);
      const c=backend.hardware.get(base),probe=require('./stm32-swd').identity(c.serial);
      post({type:'overview',settingsTitle:'打开 SWD 下载调试设置',project:m.name,target:m.part,latest:saved.get(key)||ctx.workspaceState.get(key),
        config:{link:'Arm GCC',setting:m.build.profile+' · SWD '+c.khz+' kHz'},diagnosis:live.get(base),
        device:{level:active?.debug&&active.dir===base?'ok':'off',label:probe.type,detail:probe.usbSerial||'自动选择唯一探针'}});
    }catch(e){if(!closed&&n===revision)post({type:'overview',problem:e.message});}
  }
  return {select(base){dir=base;void show();},visibility:show,operation(op){active=op;void show();},
    diagnosis(base,data){live.set(base,data);if(dir===base)void show();},
    record(base,result,published){
      const key=stateKey(base,result.target);
      if(!published&&(saved.has(key)||ctx.workspaceState.get(key)))return;
      const row={rows:result.memory.rows,time:Date.now(),bytes:result.bytes,published};
      saved.set(key,row);
      if(published)void ctx.workspaceState.update(key,row);
      if(dir===base)void show();
    },
    async action(name){
      if(active||!dir||closed||!v.workspace.isTrusted)return;
      if(['refresh','settings'].includes(name)){
        await v.commands.executeCommand(name==='refresh'?'stmAssistant.probe':'mcuAssistant.downloadMode',v.Uri.file(dir));
        await show();
      }
    },
    dispose(){closed=true;revision++;}
  };
}

async function activate(ctx){
  require('./stm-config').bind(ctx.globalStorageUri.fsPath);
  const core=await v.extensions.getExtension('lidranger.mcu-assistant')?.activate();
  if(core?.api!==2)throw Error('请安装配套版本的单片机开发助手。');
  const resources=require('./stm-resources').create(ctx,core);
  const environment=require('./stm-environment-view').create(ctx,core);
  const arm=require('./stm32-backend').create(ctx,core);
  const owner=dir=>arm.dirs().includes(dir)?arm:undefined;
  const provider={
    api:2,id:'stm',label:'STM助手',extensionId:ctx.extension.id,version:ctx.extension.packageJSON.version,
    detail:'STM32F103 · CubeMX · SWD',
    importLabel:'STM32CubeMX',
    inspectProject:dir=>require('./stm-project-info').info(dir,{metadataOnly:true}),
    manifest:'mcu.json',pattern:'**/{mcu.json,*.ioc,*.[chCH],*.ld}',
    scan:()=>arm.scan(),
    dirs:()=>arm.dirs(),arch:dir=>owner(dir)?.id,
    root:dir=>owner(dir).root(dir),children:node=>owner(node.projectDir)?.children(node)||[],
    isEditor:(uri,dir)=>!!owner(dir)?.isEditor(uri),canDebug:dir=>owner(dir)?.canDebug(dir),
    describe:dir=>owner(dir).describe(dir),port:dir=>owner(dir)?.port(dir),
    environment,resources:()=>resources.open(),overview:(post,visible)=>overview(ctx,owner,post,visible),
    toolbar:(info,dir)=>owner(dir)?.toolbar(info,dir)||{actions:[],status:'STM 开发组件',tips:{resources:'配置 STM32 工具链'}},
    async run(name,dir,...args){
      if(name==='newProject'||name==='import'){
        if(core.ui.busy())throw Error('请先停止当前任务。');
        if(!await environment.ensure(arm.id,['gcc','cmake','ninja']))return;
        return arm.run(name);
      }
      const backend=owner(dir);
      if(!backend)throw Error('命令与当前工程的芯片系列不符。');
      const needs=[];
      if(['build','check','flash','debug'].includes(name))needs.push('gcc','cmake','ninja');
      if(['flash','debug','stm32Probe','stm32Reset'].includes(name))needs.push('openocd');
      if(needs.length&&!await environment.ensure(backend.id,needs))return;
      if(name==='debug'&&!core.ui.sharing?.()&&!v.extensions.getExtension('ms-vscode.cpptools')){
        await core.environment(backend.id,[]);return;
      }
      return backend.run(name,dir,...args);
    }
  };
  ctx.subscriptions.push(core.registerPlatform(provider),
    v.commands.registerCommand('stmAssistant.resources',()=>resources.open()));
  for(const [cmd,action] of Object.entries({probe:'stm32Probe',reset:'stm32Reset'}))
    ctx.subscriptions.push(v.commands.registerCommand('stmAssistant.'+cmd,uri=>core.dispatch(provider.id,action,uri)));
}
module.exports={activate};
