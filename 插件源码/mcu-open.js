'use strict';
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const {window,workspace,commands,Uri}=v;
const {identify}=require('./mcu-projects'),catalog=require('./platforms.json');
const pendingKey='mcu.openPending',recentKey='mcu.recentProjects';
const same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
const manifests=Object.values(catalog).map(c=>c.manifest).join(' / ');
const singleRoot=()=>workspace.workspaceFolders?.length===1&&!workspace.workspaceFile&&
  workspace.workspaceFolders[0].uri.scheme==='file'?workspace.workspaceFolders[0].uri.fsPath:undefined;
function create(ctx,{providers,owner,toolbar,scan,blocked}){
  const state=ctx.globalState;
  const recent=()=>state.get(recentKey,[]).filter(r=>typeof r?.dir==='string'&&path.isAbsolute(r.dir));
  let opening=false;
  async function reveal(dir,provider){
    const info=await provider.inspectProject(dir);
    toolbar.select(dir);
    const item={dir,part:info.part};
    await state.update(recentKey,[item,...recent().filter(r=>!same(dir,r.dir))].slice(0,6));
    if(info.main){
      const file=path.resolve(dir,info.main);
      const inside=path.relative(dir,file);
      if(!inside.startsWith('..')&&!path.isAbsolute(inside)&&
          (await fs.lstat(file).catch(()=>null))?.isFile()&&same(await fs.realpath(file),file)){
        await window.showTextDocument(Uri.file(file),{preview:false,preserveFocus:true});
      }
    }
    await commands.executeCommand('mcuAssistant.toolbar.focus');
  }
  // openFolder restarts the extension host. Only the selected, trusted root may consume this intent.
  async function resume(){
    const pending=state.get(pendingKey),dir=singleRoot();
    if(!pending||!dir||!workspace.isTrusted||!same(pending.dir,dir))return;
    if(Date.now()-pending.at>120000)return state.update(pendingKey,undefined);
    const provider=owner(dir);
    if(!provider||provider.id!==pending.key)return;
    await state.update(pendingKey,undefined);
    const found=await identify(dir);
    if(found.key!==provider.id)throw Error('工程清单已变化，请重新打开。');
    await reveal(dir,provider);
  }
  function check(){
    if(!workspace.isTrusted)throw Error('请在受信任的工作区打开工程。');
    const reason=blocked();
    if(reason)throw Error(reason);
  }
  async function open(uri){
    if(!uri)return;
    if(uri.scheme!=='file')throw Error('请选择本地助手工程。');
    check();
    const {dir,key}=await identify(uri.fsPath);
    const provider=providers.get(key);
    if(!provider?.inspectProject)throw Error('请在「组件管理」安装或更新 '+catalog[key].label+'，再打开该工程。');
    const here=singleRoot();
    if(here&&same(here,dir)){
      await scan();
      if(owner(here)!==provider)throw Error('当前工程未能加载，请核对清单。');
      return reveal(here,provider);
    }
    await provider.inspectProject(dir);
    check();
    await state.update(pendingKey,{dir,key,at:Date.now()});
    try{
      check();
      await commands.executeCommand('vscode.openFolder',Uri.file(dir),{forceReuseWindow:true});
    }catch(e){await state.update(pendingKey,undefined);throw e;}
  }
  async function choose(direct,uri){
    if(opening)return;
    opening=true;
    try{
      check();
      if(uri)return await open(uri);
      const list=[
        {label:'$(folder-opened) 打开已有助手工程',description:'选择工程文件夹',detail:'在当前窗口打开原目录，不复制文件',id:'folder'},
        {label:'$(json) 选择工程配置文件',description:manifests,id:'file'}
      ];
      const history=recent();
      if(history.length)list.push({kind:v.QuickPickItemKind.Separator,label:'最近打开'},...history.map(r=>({
        label:'$(history) '+path.basename(r.dir),description:r.part,detail:r.dir,dir:r.dir})));
      if(!direct&&providers.size)list.push({kind:v.QuickPickItemKind.Separator,label:'从其他格式导入'},
        ...[...providers.values()].map(p=>({label:'$(import) '+p.label,description:p.importLabel||p.detail,provider:p})));
      const choice=await window.showQuickPick(list,{title:direct?'打开已有助手工程':'导入工程',
        placeHolder:'选择原工程、搜索最近项目或导入其他格式',matchOnDetail:true,matchOnDescription:true});
      if(!choice)return;
      check();
      if(choice.provider)return await choice.provider.run('import');
      if(choice.dir)return await open(Uri.file(choice.dir));
      const file=choice.id==='file';
      const selected=await window.showOpenDialog({title:file?'选择 '+manifests:'选择含 '+manifests+' 的工程文件夹',
        openLabel:'在当前窗口打开',canSelectFiles:file,canSelectFolders:!file,canSelectMany:false,
        filters:file?{'助手工程配置':['json']}:undefined});
      return await open(selected?.[0]);
    }catch(e){
      const message=e.code==='ENOENT'?'目录或文件已移动，请重新选择工程。':e.message;
      void window.showErrorMessage('打开工程失败 · '+message);
    }finally{opening=false;}
  }
  return {choose,resume};
}
module.exports={create};
