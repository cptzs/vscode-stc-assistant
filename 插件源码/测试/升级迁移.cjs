'use strict';
const assert=require('node:assert/strict'),os=require('node:os'),path=require('node:path'),fs=require('node:fs/promises');
const pkg=require('../package.json'),dist=require('../distribution'),offline=require('../offline');
const u=require('../upgrade'),p=require('../project'),forms=require('../formats');
async function run(){
  assert.equal(pkg.publisher+'.'+pkg.name,u.currentId);
  assert.doesNotMatch(JSON.stringify(pkg),/classroom|stcClass\./i);
  const settings={stcClass:{check:{workspaceValue:'save'},systemPortsOnly:{globalValue:true}},stcAssistant:{}};
  const workspace={getConfiguration:section=>({
    inspect:key=>settings[section][key]||{},
    get:(key,fallback)=>settings[section][key]?.workspaceValue??fallback
  })};
  const opts=u.options(workspace);
  assert.equal(opts.get('check','typing'),'save');
  assert.equal(opts.get('systemPortsOnly',false),true);
  settings.stcAssistant.check={workspaceValue:'build'};
  assert.equal(opts.get('check','typing'),'build');
  const cmds=new Map();
  u.aliases({extension:{packageJSON:pkg},subscriptions:[]},{
    registerCommand:(name,cb)=>cmds.set(name,cb),executeCommand:(...args)=>args
  });
  assert.equal(cmds.size,pkg.contributes.commands.length);
  assert.deepEqual(cmds.get('stcClass.build')('a'),['stcAssistant.build','a']);
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'stc-update-'));
  const old=path.join(tmp,u.legacyId),home=path.join(tmp,u.currentId);
  const uri={scheme:'vscode-userdata',fsPath:home};
  assert.equal(await u.migrate(uri),0);
  const src=dist.location(old,dist.pinned),dest=dist.location(home,dist.pinned);
  await fs.mkdir(src,{recursive:true});
  await fs.mkdir(path.join(old,'include'));
  const original={...dist.pinned},manifest=offline.manifest;
  try{
    dist.pinned.project=dist.sha('valid');dist.pinned.library=dist.sha('lib');
    offline.manifest=async()=>({files:{'STC.H':dist.sha('header')}});
    await fs.writeFile(path.join(src,'build_project.mjs'),'valid');
    await fs.writeFile(path.join(src,'build_lib.mjs'),'bad');
    await fs.writeFile(path.join(old,'include','STC.H'),'bad');
    assert.equal(await u.migrate(uri),0);
    await fs.writeFile(path.join(src,'build_lib.mjs'),'lib');
    await fs.writeFile(path.join(old,'include','STC.H'),'header');
    assert.equal(await u.migrate({...uri,scheme:'https'}),0);
    assert.equal(await u.migrate(uri),3);
    assert.equal(await u.migrate({...uri,scheme:'file'}),0);
    assert(await dist.verified({...dist.pinned,dir:dest},true));
    assert(await dist.verified({...dist.pinned,dir:src},true));
    await fs.writeFile(path.join(home,'include','STC.H'),'existing');
    assert.equal(await u.migrate(uri),0);
    assert.equal(await fs.readFile(path.join(home,'include','STC.H'),'utf8'),'existing');
  }finally{Object.assign(dist.pinned,original);offline.manifest=manifest;}
  for(const target of Object.keys(p.devices)){
    const dir=path.join(tmp,target);
    await fs.mkdir(dir);
    await forms.create(dir,target,'modular');
    const file=path.join(dir,'stc.json'),data=JSON.parse(await fs.readFile(file,'utf8'));
    assert.equal(data.layout,'modular');
    data.layout='classroom';
    const oldProject=JSON.stringify(data);
    await fs.writeFile(file,oldProject);
    assert.equal((await p.snapshot(dir)).config.target,target);
    assert.equal(await fs.readFile(file,'utf8'),oldProject);
  }
  console.log('PASS previous settings, command aliases, verified cache migration, repeat runs and legacy projects');
}
run().catch(err=>{console.error(err);process.exitCode=1;});
