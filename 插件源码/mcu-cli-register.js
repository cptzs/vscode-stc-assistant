'use strict';
const path=require('node:path'),catalog=require('./platforms.json');
const {install}=require('./mcu-cli-install');
function activate(ctx,v){
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA||v.env.remoteName)return;
  const storage=ctx.globalStorageUri.fsPath;
  const standard=path.join(process.env.APPDATA||'','Code','User','globalStorage');
  const home=path.dirname(storage).toLowerCase()===standard.toLowerCase()
    ?path.join(process.env.LOCALAPPDATA,'MCU-Assistant'):path.join(storage,'cli');
  async function register(){
    const components={};
    for(const [key,item] of Object.entries(catalog)){
      const ext=v.extensions.getExtension(item.extension);
      if(!ext||ext.extensionUri.scheme!=='file')continue;
      const config=v.workspace.getConfiguration(key+'Assistant');
      const tools={};
      for(const id of item.tools){
        const tool=config.inspect(id)?.globalValue;
        if(typeof tool==='string'&&path.isAbsolute(tool))tools[id]=tool;
      }
      components[key]={dir:ext.extensionPath,version:ext.packageJSON.version,tools,
        ...(key==='stc'?{systemPortsOnly:config.inspect('systemPortsOnly')?.globalValue===true}:{}),
        storage:path.join(path.dirname(storage),item.extension)};
    }
    return install(home,ctx.extensionPath,process.execPath,{version:ctx.extension.packageJSON.version,storage,components});
  }
  let pending=Promise.resolve();
  function refresh(){
    const result=pending.then(register);
    pending=result.catch(e=>console.warn('MCU CLI registration:',e.message));
    return result;
  }
  void refresh();
  ctx.subscriptions.push(v.extensions.onDidChange(refresh),v.workspace.onDidChangeConfiguration(e=>{
    if(Object.keys(catalog).some(key=>e.affectsConfiguration(key+'Assistant')))void refresh();
  }),v.commands.registerCommand('mcuAssistant.cli',async()=>{
    const file=await refresh();
    await v.env.clipboard.writeText("& '"+file.replaceAll("'","''")+"' --format json project info");
    v.window.showInformationMessage('已复制 CLI 工程识别命令。在工程目录的 PowerShell 中运行。');
  }));
}
module.exports={activate,install};
