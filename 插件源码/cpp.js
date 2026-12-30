'use strict';
// Per-file configuration for Microsoft's C/C++ extension. No changes to
// source files, global settings, or the real compiler's header search path.
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const p=require('./project'),standard=require('./standard');
const legacyProvider='mcu-classroom.stc-classroom';
// Only repair a stale selection in this project's own settings.json.
// A .code-workspace selection may also apply to unrelated folders.
function canSelectProvider(config,multi){
  const key='default.configurationProvider',selected=config.inspect(key);
  if(!selected||config.get('intelliSenseEngine')==='disabled'||
     [config.get('default.compileCommands')].flat().some(Boolean))return false;
  const active=config.get(key);
  const local=multi?selected.workspaceFolderValue:selected.workspaceValue;
  if(local===legacyProvider&&active===legacyProvider)return !v.extensions.getExtension(legacyProvider);
  return selected.workspaceFolderValue===undefined&&selected.workspaceValue===undefined&&
    selected.globalValue===undefined&&!active;
}
const {editorDefines}=require('./stc-compat');
function view(text){
  return '#pragma once\n'+text.replace(/^\s*(sfr32|sfr16|sfr|sbit)\s+(\w+)\s*=\s*([^;\r\n]+);/gm,(_,kind,name,address)=>
    'extern volatile '+(kind==='sfr32'?'unsigned long':kind==='sfr16'?'unsigned short':'unsigned char')+' '+name+'; /* '+kind+' '+address+' */');
}
function create(ctx,locate){
  const extension=v.extensions.getExtension('ms-vscode.cpptools');
  const home=path.join(ctx.globalStorageUri.fsPath,'intellisense','v27');
  const supplied=new Set();
  let api,work,closed=false;
  async function folder(uri){
    if(closed||!v.workspace.isTrusted||uri.scheme!=='file'||!v.workspace.getWorkspaceFolder(uri))return;
    const dir=await locate(uri);
    if(dir)return p.config(dir).then(cfg=>({dir,cfg}),()=>undefined);
  }
  const includes=({dir,cfg})=>[...new Set([...cfg.includePaths.map(d=>path.join(dir,d)),dir,home,...standard.dirs(cfg)])];
  async function browse(uri){
    const f=await folder(uri);
    if(!f)return null;
    return {browsePath:includes(f),compilerPath:'',standard:'c11'};
  }
  const provider={
    name:'STC助手',extensionId:ctx.extension.id,
    async canProvideConfiguration(uri){return !!(await folder(uri));},
    async provideConfigurations(uris,token){
      const items=[];
      for(const uri of uris){
        if(token?.isCancellationRequested)break;
        const f=await folder(uri);
        if(!f)continue;
        const cfg={includePath:includes(f),defines:editorDefines(f.cfg.chip),
          compilerPath:'',intelliSenseMode:'windows-msvc-x86',standard:'c11',forcedInclude:[]};
        supplied.add(p.key(uri.fsPath));
        items.push({uri,configuration:cfg});
      }
      return items;
    },
    async canProvideBrowseConfigurationsPerFolder(){return true;},
    provideFolderBrowseConfiguration:browse,
    async canProvideBrowseConfiguration(){return true;},
    async provideBrowseConfiguration(){
      const sets=await Promise.all((v.workspace.workspaceFolders||[]).map(w=>browse(w.uri)));
      const dirs=sets.filter(Boolean).flatMap(x=>x.browsePath);
      return dirs.length?{browsePath:[...new Set(dirs)],compilerPath:'',standard:'c11'}:null;
    },
    dispose(){}
  };
  // Only select our provider for a dedicated, trusted STC workspace folder.
  // Do not claim a mixed parent folder or replace an existing C/C++ setup.
  const examined=new Set();
  async function configure(){
    for(const {uri} of v.workspace.workspaceFolders||[]){
      if(closed||uri.scheme!=='file'||examined.has(uri.fsPath)||!v.workspace.isTrusted)continue;
      if(!v.workspace.getConfiguration('stcAssistant',uri).get('autoConfigureCpp',true))continue;
      const root=await folder(uri);
      if(!root||p.key(root.dir)!==p.key(uri.fsPath))continue;
      const settings=path.join(uri.fsPath,'.vscode');
      const stat=async f=>fs.lstat(f).catch(e=>{if(e.code!=='ENOENT')throw e;});
      const homeStat=await stat(settings),file=path.join(settings,'settings.json');
      if(homeStat&&!homeStat.isDirectory()||await stat(path.join(settings,'c_cpp_properties.json'))||
          (await stat(file))?.isSymbolicLink()||v.workspace.textDocuments.some(d=>d.isDirty&&p.key(d.fileName)===p.key(file)))continue;
      if(closed||!v.workspace.isTrusted)return;
      const config=v.workspace.getConfiguration('C_Cpp',uri);
      if(!canSelectProvider(config,!!v.workspace.workspaceFile))continue;
      examined.add(uri.fsPath);
      const target=v.workspace.workspaceFile?v.ConfigurationTarget.WorkspaceFolder:v.ConfigurationTarget.Workspace;
      await config.update('default.configurationProvider',provider.extensionId,target);
      api?.didChangeCustomConfiguration(provider);
    }
  }
  async function start(){
    if(!extension||closed||!v.workspace.isTrusted)return;
    if(work)return work;
    if(api){api.didChangeCustomConfiguration(provider);return configure();}
    work=(async()=>{
      const offline=require('./offline');
      const stc=path.join(home,'STC');
      await fs.mkdir(stc,{recursive:true});
      for(const folder of [home,stc]){
        if(!(await fs.lstat(folder)).isDirectory())throw Error('IntelliSense 目录异常。');
      }
      async function mirror(file,src){
        const stat=await fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
        if(stat&&(!stat.isFile()||stat.nlink!==1))throw Error('IntelliSense 缓存需要普通文件。');
        if(!stat||await fs.readFile(file,'utf8')!==src)await fs.writeFile(file,src,'utf8');
      }
      for(const name of new Set(Object.values(p.devices).map(c=>c.header))){
        const src=await offline.readHeader(ctx.globalStorageUri.fsPath,name);
        if(!src)return;
        await mirror(path.join(home,name),view(src));
        await mirror(path.join(stc,name),'#pragma once\n#include <'+name+'>\n');
      }
      await mirror(path.join(stc,'def.h'),'#pragma once\n#include <def.h>\n');
      const service=await extension.activate();
      if(closed||typeof service?.getApi!=='function')return;
      api=service.getApi(6);
      api.registerCustomConfigurationProvider(provider);
      api.notifyReady(provider);
      await configure();
    })().finally(()=>{work=undefined;});
    return work;
  }
  ctx.subscriptions.push({dispose(){closed=true;api?.dispose();}});
  function handles(doc){
    if(doc.languageId==='stc-c'||!supplied.has(p.key(doc.fileName)))return false;
    return v.workspace.getConfiguration('C_Cpp',doc.uri).get('intelliSenseEngine')!=='disabled';
  }
  // A parent folder can contain unrelated projects. In auto mode give just
  // the STC file its own language service instead of claiming the parent.
  async function nestedDialect(doc,dir){
    if(!extension||closed||supplied.has(p.key(doc.fileName)))return false;
    const root=v.workspace.getWorkspaceFolder(doc.uri)?.uri;
    if(!root||root.scheme!=='file'||p.key(root.fsPath)===p.key(dir))return false;
    if(!v.workspace.getConfiguration('stcAssistant',doc.uri).get('autoConfigureCpp',true))return false;
    const c=v.workspace.getConfiguration('C_Cpp',doc.uri);
    // Desktop C/C++ headers in user settings do not configure an STC
    // subproject. Honor include paths explicitly set by this workspace.
    const includes=c.inspect('default.includePath');
    if(c.get('intelliSenseEngine')==='disabled'||c.get('default.configurationProvider')||
       [c.get('default.compileCommands'),includes?.workspaceValue,includes?.workspaceFolderValue].flat().some(Boolean))return false;
    try{await fs.lstat(path.join(root.fsPath,'.vscode','c_cpp_properties.json'));return false;}
    catch(err){return err.code==='ENOENT';}
  }
  return {start,installed:!!extension,handles,nestedDialect};
}
module.exports={create,view,canSelectProvider};
