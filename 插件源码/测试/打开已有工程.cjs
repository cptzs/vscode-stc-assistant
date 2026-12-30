'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {identify}=require('../mcu-projects'),{project}=require('../mcu-cli');
const stm=require('../stm32-project');
const {join}=path;
const calls=[],warnings=[],state=new Map();
let pick,chosen,busy,active;
const uri=fsPath=>({fsPath,scheme:'file'});
const fake={Uri:{file:uri},QuickPickItemKind:{Separator:-1},workspace:{isTrusted:true},
  window:{
    showQuickPick:async rows=>rows.find(p=>p.id===pick||pick==='recent'&&p.dir||pick==='external'&&p.provider),
    showOpenDialog:async opts=>{assert.equal(opts.canSelectFolders,pick==='folder');return chosen?[uri(chosen)]:undefined;},
    showErrorMessage:msg=>warnings.push(msg),showTextDocument:async f=>calls.push(['edit',f.fsPath])
  },commands:{executeCommand:async(...args)=>calls.push(args)}};
const load=Module._load;
Module._load=function(id,...args){return id==='vscode'?fake:load.call(this,id,...args);};
const create=require('../mcu-open').create;Module._load=load;
const providers=new Map([['stc',{id:'stc',inspectProject:require('../stc-project-service').entry,run:n=>calls.push([n])}],
  ['stm',{id:'stm',inspectProject:dir=>require('../stm-project-info').info(dir,{metadataOnly:true})}]]);
const ctx={globalState:{get:(k,d)=>state.get(k)??d,update:async(k,v)=>state.set(k,v)}};
const open=()=>create(ctx,{providers,owner:dir=>dir===active?.dir&&providers.get(active.key),
  toolbar:{select:dir=>calls.push(['select',dir])},scan:async()=>{},blocked:()=>busy});
async function setRoot(dir){fake.workspace.workspaceFolders=[{uri:uri(dir)}];active=await identify(dir);}
async function createStmSamples(root,rc,c8){
  const pack=await require('./STM32固件样本.cjs')(root);
  await assert.rejects(stm.create(rc,'cmsis',pack,'STM32F103C6T6'),/startup_stm32f103x6\.s/);
  assert.deepEqual(await fs.readdir(rc),[]);
  for(const [dir,part] of [[rc,'STM32F103RCT6'],[c8,'STM32F103C8T6']]){
    const {header,startup}=stm.devices.get(part),marker='/* '+part+' */\n';
    await stm.create(dir,'cmsis',pack,part);
    assert.equal((await stm.metadata(dir)).part,part);
    assert.equal(await stm.text(join(dir,startup)),marker);
    assert.equal(await stm.text(join(dir,'Drivers/CMSIS/Device/ST/STM32F1xx/Include',header)),marker);
  }
}
async function test(){
  const root=await fs.realpath(await fs.mkdtemp(join(os.tmpdir(),'mcu-open-')));
  const dirs=['旧工程 1217','STM32 RC','STM32 C8','冲突'].map(d=>join(root,d));
  for(const dir of dirs)await fs.mkdir(dir);
  await require('../formats').create(dirs[0],'STC8A8K64D4','ide');
  await createStmSamples(root,dirs[1],dirs[2]);
  for(const name of ['stc.json','mcu.json'])await fs.writeFile(join(dirs[3],name),'{}');
  await assert.rejects(identify(join(dirs[3],'stc.json')),e=>e.projectCode==='CONFLICT');
  await assert.rejects(identify(join(dirs[0],'main.c')),e=>e.projectCode==='PROJECT');
  await assert.rejects(identify(join(dirs[1],'Core','Src')),e=>e.projectCode==='NO_PROJECT');
  assert.equal((await project(join(dirs[1],'Core','Src'))).key,'stm');
  for(const [i,dir] of dirs.slice(0,3).entries()){
    const manifest=join(dir,i?'mcu.json':'stc.json'),initial=await fs.readFile(manifest);
    assert.deepEqual(await project(manifest),await identify(dir));
    pick=i?'file':'folder';chosen=i?manifest:dir;
    await open().choose(false);
    assert.deepEqual(calls.splice(0),[['vscode.openFolder',uri(dir),{forceReuseWindow:true}]]);
    await open().resume();assert.equal(calls.length,0);
    await setRoot(dir);await open().resume();await open().resume();
    const main=(await providers.get(active.key).inspectProject(dir)).main;
    assert.deepEqual(calls.splice(0),[['select',dir],['edit',join(dir,main)],['mcuAssistant.toolbar.focus']]);
    assert.deepEqual(await fs.readFile(manifest),initial);
  }
  pick='recent';await open().choose(false);assert.equal(calls.splice(0).at(-1)[0],'mcuAssistant.toolbar.focus');
  pick='cancel';await open().choose(false);pick='file';chosen=undefined;await open().choose(false);
  assert.equal(calls.length,0);assert.equal(warnings.length,0);
  pick='external';await open().choose(false);assert.deepEqual(calls.splice(0),[['import']]);
  busy='busy';await open().choose(true,uri(dirs[0]));busy=undefined;
  await open().choose(true,uri(root));
  await open().choose(true,uri(dirs[3]));
  providers.delete('stc');await open().choose(true,uri(dirs[0]));
  assert.equal(warnings.length,4);assert.equal(calls.length,0);assert.match(warnings.at(-1),/STC助手/);
  console.log('PASS existing STC/STM32 roots, file, recent, reload, cancellation, conflict and busy guards');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
