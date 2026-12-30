'use strict';
// Exercise VS Code profile recovery without touching the user's files or network.
const assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
const home=path.resolve('mock-profile'),root=path.resolve('workspace'),dir=path.join(root,'board');
const files=new Map(),settings=new Map(),paths={globalValue:['desktop-headers']};
const vscode={
  extensions:{getExtension:()=>({})},
  workspace:{
    getWorkspaceFolder:()=>({uri:{scheme:'file',fsPath:root}}),
    getConfiguration:section=>({
      get:(key,fallback)=>settings.get(section+'.'+key)??fallback,
      inspect:key=>key==='default.includePath'?paths:undefined
    })
  }
};
const fs={
  async readFile(file){
    if(!files.has(file))throw Object.assign(Error('missing'),{code:'ENOENT'});
    return files.get(file);
  },
  async lstat(file){await this.readFile(file);return {};}
};
const load=Module._load;
Module._load=function(name,...rest){
  if(name==='vscode')return vscode;
  if(name==='node:fs/promises')return fs;
  return load.call(this,name,...rest);
};
const cpp=require('../cpp'),intel=require('../intelligence'),tools=require('../toolchain'),dist=require('../distribution');
Module._load=load;

async function test(){
  const old='mcu-classroom.stc-classroom',current='lidranger.stc-assistant';
  function auto(scope,multi=false,commands=[],engine='default'){
    const values={'default.configurationProvider':scope.workspaceFolderValue??scope.workspaceValue??scope.globalValue,
      'default.compileCommands':commands,intelliSenseEngine:engine};
    return cpp.canSelectProvider({inspect:()=>scope,get:key=>values[key]},multi);
  }
  assert.equal(auto({workspaceValue:old}),false,'preserve installed provider');
  vscode.extensions.getExtension=id=>id==='ms-vscode.cpptools'?{}:undefined;
  assert.equal(auto({}),true);
  assert.equal(auto({workspaceValue:old}),true);
  assert.equal(auto({workspaceFolderValue:old},true),true);
  assert.equal(auto({workspaceValue:old},true),false,'do not replace shared workspace settings');
  assert.equal(auto({globalValue:old}),false);
  assert.equal(auto({workspaceValue:old,workspaceFolderValue:'other'},true),false);
  assert.equal(auto({workspaceValue:old},false,['db.json']),false);
  assert.equal(auto({workspaceValue:old},false,[],'disabled'),false);
  for(const workspaceValue of [current,'other',''])assert.equal(auto({workspaceValue}),false);
  let prefs,writes=0;
  const ctx={globalStorageUri:{fsPath:home},subscriptions:[],extension:{id:'lidranger.stc-assistant'},
    globalState:{get:(key,fallback)=>prefs??fallback,update:async(key,value)=>{prefs=value;writes++;}}};
  for(const header of ['STC8A8K64D4.H','STC32G.H','STC32G144K246.H','stc_fixed.h','stc\\stc32g.h','STC/def.h']){
    assert(intel.usesTargetHeaders('  # include "'+header+'"'));
    assert(intel.usesTargetHeaders('#include <'+header+'>'));
  }
  for(const source of ['#include <stdio.h>','// #include <STC32G.H>','/*\n#include "stc_fixed.h"\n*/','"STC32G.H"']){
    assert.equal(intel.usesTargetHeaders(source),false);
  }
  const provider=cpp.create(ctx,()=>dir),doc={uri:{scheme:'file'},fileName:path.join(dir,'main.c')};
  const check=()=>provider.nestedDialect(doc,dir);
  assert.equal(await provider.nestedDialect(doc,root),false);
  settings.set('C_Cpp.default.includePath',paths.globalValue);
  assert.equal(await check(),true);
  for(const key of ['workspaceValue','workspaceFolderValue']){
    paths[key]=['my-includes'];assert.equal(await check(),false);delete paths[key];
  }
  for(const [key,value] of [['C_Cpp.default.configurationProvider','other'],['C_Cpp.default.compileCommands',['db.json']],
    ['stcAssistant.autoConfigureCpp',false],['C_Cpp.intelliSenseEngine','disabled']]){
    settings.set(key,value);assert.equal(await check(),false);settings.delete(key);
  }
  files.set(path.join(root,'.vscode','c_cpp_properties.json'),'{}');
  assert.equal(await check(),false);

  const compiler=tools.create(ctx,{appendLine(){}},()=>{});
  const pinned=dist.pinned,base=dist.location(home,pinned);
  const main=path.join(base,'build_project.mjs'),lib=path.join(base,'build_lib.mjs');
  const original={...pinned};
  try{
    pinned.project=dist.sha('main');pinned.library=dist.sha('lib');
    assert.equal(await compiler.running(),undefined);
    files.set(main,'main');files.set(lib,'corrupt');
    assert.equal(await compiler.running(),undefined);
    files.set(main,'corrupt');files.set(lib,'lib');
    assert.equal(await compiler.running(),undefined);
    files.set(main,'main');
    assert.equal((await compiler.running()).dir,base);
    assert.equal(writes,0);
    assert.equal((await compiler.ensure()).dir,base);
    assert.equal(prefs.selected,pinned.sha256);
    await compiler.ensure();
    assert.equal(writes,1);
    const other={...pinned,sha256:dist.sha('other')};
    prefs={selected:other.sha256,list:[other]};
    assert.equal(await compiler.running(),undefined);
    const selected=dist.location(home,other);
    files.set(path.join(selected,'build_project.mjs'),'main');
    files.set(path.join(selected,'build_lib.mjs'),'lib');
    assert.equal((await compiler.ensure()).dir,selected);
    assert.equal(writes,1);
  }finally{Object.assign(pinned,original);}
  console.log('Nested STC files, C/C++ overrides and verified offline compiler recovery passed.');
}
test().catch(err=>{console.error(err);process.exitCode=1;});
