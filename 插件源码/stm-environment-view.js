'use strict';
const path=require('node:path'),{join}=path;
const {entries}=require('./stm-environment');
function create(ctx,core){
  const v=require('vscode'),config=()=>require('./stm-config').current();
  const base=process.env.LOCALAPPDATA?join(process.env.LOCALAPPDATA,'MCU-Assistant'):ctx.globalStorageUri.fsPath;
  async function folder(id){
    if(id!=='gcc'||/^[\x20-\x7e]+$/.test(base))return base;
    const key='armAsciiRoot';
    const old=ctx.globalState.get(key);
    if(old&&path.isAbsolute(old)&&/^[\x20-\x7e]+$/.test(old))return old;
    const dir=(await v.window.showOpenDialog({title:'Arm GCC 不支持中文安装路径，请选择本人可写的英文目录',canSelectFolders:true,canSelectFiles:false,canSelectMany:false}))?.[0];
    if(dir?.scheme!=='file'||!/^[\x20-\x7e]+$/.test(dir.fsPath))throw Error('请为 Arm GCC 选择全英文路径。');
    const root=join(dir.fsPath,'MCU-Assistant');
    await ctx.globalState.update(key,root);
    return root;
  }
  const items=entries(folder,(id,f)=>config().update(id,f,v.ConfigurationTarget.Global));
  async function inspect(arch){
    const cfg=config();
    return require('./stm-environment').inspect(Object.fromEntries(items.map(e=>[e.id,cfg.get(e.id)||undefined])),arch);
  }
  async function ensure(arch,ids){
    const rows=await inspect(arch);
    const missing=rows.filter(x=>ids.includes(x.id)&&!x.path).map(x=>x.id);
    if(!missing.length)return true;
    await core.environment(arch,missing);
    return false;
  }
  return {items,inspect,ensure};
}
module.exports={create};
