'use strict';
// Exercise the split without installing VS Code or accessing a user profile.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const files=require('../packages.json'),shell=require('../mcu.package.json'),stc=require('../package.json'),arm=require('../stm.package.json');
const seen=new Set();
for(const [id,pkg] of Object.entries({mcu:shell,stc,stm:arm})){
  assert.equal(pkg.publisher+'.'+pkg.name,'lidranger.'+id+'-assistant');
  assert.equal(pkg.version,shell.version);
  assert.deepEqual(pkg.extensionDependencies||[],id==='mcu'?[]:['lidranger.mcu-assistant']);
  assert(files[id].includes(pkg.main.slice(2)));
  const c=pkg.contributes;
  for(const k of [...c.commands.map(x=>x.command),...Object.values(c.views||{}).flat().map(x=>x.id),
    ...Object.keys(c.configuration?.properties||{}).map(k=>'setting:'+k)]){
    assert(!seen.has(k),'duplicate contribution '+k);seen.add(k);
  }
  for(const f of files[id]){
    if(!f.endsWith('.js'))continue;
    const src=fs.readFileSync(path.join(__dirname,'..',f),'utf8');
    for(const [,name] of src.matchAll(/require\(['"]\.\/([^'"]+)['"]\)/g)){
      if(id==='stc'&&name==='offline/stdlib-manifest.json')continue;
      assert(files[id].includes(name)||files[id].includes(name+'.js'),id+'/'+f+' depends on missing '+name);
    }
  }
  if(id!=='stc')assert(!files[id].some(f=>!(id==='mcu'&&f==='mcu.exe')&&/\.exe$|^offline\//.test(f)));
  if(id!=='stm')assert(!files[id].some(f=>/^stm32|^trace\//.test(f)));
}
assert(shell.contributes.commands.some(x=>x.command==='mcuAssistant.build'));
assert(arm.contributes.breakpoints.some(x=>x.language==='c'));
assert(stc.contributes.languages.some(x=>x.id==='stc-c'));
const out=[],mux=require('../mcu-overview').create({},data=>out.push(data),()=>true);
function backend(id){
  let send;
  const subscription=mux.attach({id,dirs:()=>[id],overview:post=>{
    send=post;return {select:dir=>post(dir),operation(){},dispose(){},record:()=>post('saved '+id)};
  }});
  return {send,subscription};
}
const a=backend('stc'),b=backend('stm32');
mux.select('stc');mux.select('stm32');a.send('stale');mux.record('stc');b.send('active');
assert.deepEqual(out,['stc','stm32','active']);
mux.dispose();

const catalog=require('../platforms.json');
for(const [id,pkg] of Object.entries({mcu:shell,stc,stm:arm})){
  if(id!=='mcu')assert.equal(catalog[id].extension,pkg.publisher+'.'+pkg.name);
  const prefix=id+'Assistant.';
  for(const {command} of pkg.contributes.commands)assert(command.startsWith(prefix),command);
  for(const k of Object.keys(pkg.contributes.configuration?.properties||{}))assert(k.startsWith(prefix),k);
  for(const menu of Object.values(pkg.contributes.menus||{}))for(const {command} of menu)
    if(command?.includes('Assistant.'))assert(seen.has(command),command);
  for(const f of files[id].filter(f=>f.endsWith('.js'))){
    const src=fs.readFileSync(path.join(__dirname,'..',f),'utf8');
    assert.doesNotMatch(src,/restoreLegacy|migrateBackups|stcClass\.|stc\.previous\.|Migrate from earlier versions/);
    if(id!=='stc')assert.doesNotMatch(src,/stcAssistant\.|lidranger\.stc-assistant/);
  }
}
const {swdEvidence}=require('../layout');
assert.match(swdEvidence('STC32F12K54'),/兼容编译/);
assert.match(swdEvidence('STC32G12K128'),/35 MHz.*CLI.*100 kHz.*自动降速仍待实测/);
// Historical layout evidence must not enable the suspended interface.
assert.equal(require('../layout').supported('STC32G12K128'),true);
assert.equal(require('../swd').supported('STC32G12K128'),false);
assert.deepEqual(require('../flash').methods('STC32G12K128'),['uart']);
assert.match(swdEvidence('STC32G144K246'),/仅通过模拟.*暂不写入/);
for(const part of ['STC8A8K64D4','unknown','toString'])assert.equal(swdEvidence(part),'');
const swd=require('../stm32-swd');
assert.throws(()=>swd.validate(Buffer.alloc(64)),/器件/);
assert.throws(()=>swd.script(swd.settings({}),{serial:'ABC123'},'flash',64),/器件/);
assert.throws(()=>require('../stm32-firmware').forPart(),/器件/);
assert.throws(()=>require('../stm32-build').memory(Buffer.alloc(64)),/器件/);
assert.throws(()=>require('../stm32-trace').descriptor(Buffer.alloc(32),0x08000000),/器件/);
console.log('PASS component boundaries, command ownership, explicit device required');

const base=path.resolve('workspace'),child=path.join(base,'rc'),bad=path.join(child,'bad');
const left={dirs:()=>[base,bad]},right={dirs:()=>[child,bad]};
for(const list of [[left,right],[right,left]]){
  const index=require('../mcu-projects').index(list);
  assert.equal(index.owner(index.locate(path.join(child,'main.c'))),right);
  assert.equal(index.owner(index.locate(path.join(base,'other.c'))),left);
  assert.equal(index.locate(path.join(base+'2','main.c')),undefined);
  assert.deepEqual(index.conflicts,[bad]);
  assert.equal(index.locate(path.join(bad,'main.c')),undefined);
  assert.equal(index.owner(bad),undefined);
}
