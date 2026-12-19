'use strict';
const v=require('vscode'), path=require('node:path'),fs=require('node:fs/promises');
const dist=require('./distribution');
const bundled=require('node:fs').existsSync(path.join(__dirname,'offline',dist.nameFor(dist.pinned.version)));
const key='stcAssistant.compilers.1';
function create(ctx,out,refresh){
  const home=ctx.globalStorageUri.fsPath;
  const options=()=>require('./upgrade').options(v.workspace);
  const legacy={version:'0.93',dir:path.join(home,'0.93'),project:dist.pinned.project,legacy:true};
  const prefs=()=>ctx.globalState.get(key,{list:[]});
  const describe=(it)=>({...it,dir:dist.location(home,it)});
  const status={label:'等待打开工程',current:null,available:null,detail:''};
  let operation, started=false, lastFailure=0;
  function set(label,detail=''){
    status.label=label;status.detail=detail;
    refresh();
  }
  async function running(){
    const active=prefs();
    const record=active.list.find(i=>i.sha256===active.selected);
    if(record && await dist.verified(describe(record),true))return describe(record);
    // VS Code may lose the profile's version list while keeping globalStorage
    // on disk. Recover only the known release, never an arbitrary directory.
    if(!record&&!active.selected&&!active.list.length){
      const cached=describe(dist.pinned);
      if(await dist.verified(cached,true))return cached;
    }
    if(!record && await dist.verified(legacy))return legacy;
  }
  async function activate(entry){
    const old=prefs();
    const {dir,...meta}=entry;
    const list=[meta,...old.list.filter(i=>i.sha256!==entry.sha256)];
    await ctx.globalState.update(key,{list,selected:entry.sha256});
    status.current=entry;
    if(status.available && dist.compare(status.available.version,entry.version)<=0)status.available=null;
    set('已就绪',dir);
    out.appendLine('当前 STC251-CLI '+entry.version+'   '+entry.sha256);
    return entry;
  }
  async function switchTo(meta){
    const entry=describe(meta);
    if(!await dist.verified(entry,true))throw Error('该版本文件已损坏，请重新部署。');
    return activate(entry);
  }
  async function setup({data,step}={}){
    if(operation)return operation;
    operation=(async()=>{
      const old=await running();
      try{
        step?.('校验离线编译器');set('正在校验和部署');
        const bytes=data || await fs.readFile(path.join(__dirname,'offline',dist.nameFor(dist.pinned.version)));
        const pack=dist.readArchive(bytes,data?undefined:dist.pinned.version);
        const entry=pack.entry;
        const known=entry.sha256===dist.pinned.sha256 || prefs().list.some(i=>i.sha256===entry.sha256);
        if(!known){
          const action='确认来源并试编译';
          const choice=await v.window.showWarningMessage('检查 STC251-CLI '+entry.version+' 的来源', {
            modal:true,detail:'此版本没有随插件预置的可信摘要。请核对官方发布记录和下列 SHA-256。确认后会在本机执行包内编译器，通过三款试编译后才切换。\n\n'+entry.sha256
          },action);
          if(choice!==action){set(old?'已就绪':'已取消');return old;}
        }
        step?.check?.();
        const result=await dist.deploy(home,pack,step);
        step?.check?.();
        return await activate(result);
      } catch(e){
        if(e.code==='STC_STOP'){status.current=old;set(old?'已就绪':'未部署');throw e;}
        lastFailure=Date.now();status.current=old;
        set(old?'继续使用原版本':'需要配置',e.message);
        out.appendLine('部署未完成  '+e.message);
        throw e;
      }
    })();
    try{return await operation;}finally{operation=null;}
  }
  async function readZip(file){
    if(!path.isAbsolute(file)||!file.toLowerCase().endsWith('.zip'))throw Error('请选择本机的官方 ZIP 文件。');
    const stat=await fs.stat(file);
    if(!stat.isFile()||stat.size>24*1024*1024)throw Error('请选择官方原始 ZIP。');
    return fs.readFile(file);
  }
  async function local(step){
    step?.('等待选择本地编译器原包');
    const choice=await v.window.showOpenDialog({title:'选择官方 STC251-CLI 原版 ZIP',filters:{'官方命令行工具':['zip']},canSelectMany:false});
    if(!choice)return;
    step?.check?.();return setup({data:await readZip(choice[0].fsPath),step});
  }
  async function checkUpdates(step){
    const item=await local(step);
    if(item)out.info('当前使用 STC251-CLI '+item.version+'。');
    return item;
  }
  async function ensure(manual=false,step){
    if(operation){try{return await operation;}catch(e){if(!manual)return;}}
    let current=await running();
    if(current&&!current.legacy){
      // Keep the read-only resource check side-effect free. Register the
      // recovered entry only when the compiler is actually requested.
      const known=prefs();
      if(!known.selected&&!known.list.length&&current.sha256===dist.pinned.sha256)return activate(current);
      status.current=current;
      if(status.label!=='已就绪')set('已就绪',current.dir);
      return current;
    }
    if(!manual && lastFailure && Date.now()-lastFailure<300000)return current;
    if(!current && prefs().list.length) {
      for(const meta of prefs().list)if(await dist.verified(describe(meta),true)){
        const fallback=await switchTo(meta);
        v.window.showWarningMessage('当前编译器文件异常，已回到校验通过的 '+fallback.version+'。');
        return fallback;
      }
    }
    if(bundled&&options().get('autoDeploy',true)){
      try {
        out.appendLine('离线部署  使用 VSIX 随附的 STC251-CLI '+dist.pinned.version);
        const entry=await setup({step});
        return entry;
      }catch(e){
        if(e.code==='STC_STOP')throw e;
        lastFailure=Date.now();
        out.appendLine('自动部署未完成  '+e.message);
        if(current?.legacy){status.current=current;set('兼容旧版，仅编译工程');return current;}
        set('需要配置',e.message);
        if(!manual) {
          v.window.showWarningMessage('本地编译器部署未完成，请检查官方资源。','编译器管理')
            .then(a=>{if(a)v.commands.executeCommand('stcAssistant.install');});
          return;
        }
      }
    }
    status.current=current;
    if(!current)set('未部署');
    else set('兼容旧版，仅编译工程',current.dir);
    if(manual&&!current){
      if(!bundled){await v.commands.executeCommand('stcAssistant.resources');return;}
      return manage(step);
    }
    return current;
  }
  async function start(){
    if(started||!v.workspace.isTrusted)return;
    started=true;
    set('正在检查');
    try{
      const current=await ensure();
      if(current){
        if(dist.compare(dist.pinned.version,current.version)>0)status.available=dist.pinned;
        refresh();
      }
    }catch(e){set('检查失败',e.message);out.appendLine(e.message);}
  }
  async function chooseVersion(step){
    step?.('选择编译器操作');
    const current=await running();
    const choices=[
      {label:'$(cloud-download) 检查并部署官方资源',description:'编译器和寄存器头文件',cmd:'resources'},
      ...(bundled?[{label:'$(package) 从本机原包部署或修复 0.93',description:'无需联网',cmd:'install'}]:[]),
      {label:'$(folder-opened) 从本地 ZIP 部署或更新',cmd:'local'},
      {label:'$(history) 切换或回退已安装版本',cmd:'switch'}
    ];
    if(bundled&&status.available)choices.unshift({label:'$(arrow-up) 更新至 '+status.available.version,cmd:'update'});
    const pick=await v.window.showQuickPick(choices,{title:'STC助手  ·  编译器管理',placeHolder:current?'当前 '+current.version+'  ·  '+current.dir:'未检测到可用编译器',ignoreFocusOut:true},step?.token);
    step?.check?.();
    switch(pick?.cmd){
      case 'resources':await v.commands.executeCommand('stcAssistant.resources');return;
      case 'install':return setup({step});
      case 'update':return setup({step});
      case 'local':return local(step);
      case 'switch':{
        const versions=prefs().list.map(meta=>({label:'STC251-CLI '+meta.version,description:meta.sha256.slice(0,16)+(meta.sha256===current?.sha256?'  当前':''),meta}));
        if(!versions.length){out.info('尚无已部署的版本。');return;}
        const picked=await v.window.showQuickPick(versions,{title:'选择本机已校验版本',ignoreFocusOut:true},step?.token);
        if(picked)return switchTo(picked.meta);
      }
    }
  }
  async function manage(step){
    const item=await chooseVersion(step);
    if(item)out.info('当前使用 STC251-CLI '+item.version+'。');
    return item;
  }
  return {ensure,start,manage,status,setup,checkUpdates,switchTo,running};
}
module.exports={create};
