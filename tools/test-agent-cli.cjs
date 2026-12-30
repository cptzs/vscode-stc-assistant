'use strict';
// Launch only from an isolated profile created by tools/test-cli.ps1.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{join}=path;
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const [profile,...args]=process.argv.slice(2);
const base=fs.realpathSync(profile);
assert.equal(path.dirname(base).toLowerCase(),path.resolve(os.tmpdir()).toLowerCase());
assert.match(path.basename(base),/^mcu-cli-[a-f0-9]{32}$/);
const store=join(base,'user/User/globalStorage/lidranger.mcu-assistant'),home=join(store,'cli');
const read=(p,enc='utf8')=>fs.readFileSync(p,enc);
const reg=JSON.parse(read(join(home,'cli.json')));
assert.equal(reg.storage.toLowerCase(),store.toLowerCase());
let exe=join(home,'bin/mcu-assistant.exe');
assert.equal(exe.toLowerCase(),reg.exe.toLowerCase());
const run=(argv,exit=0)=>{
  let raw;
  try{raw=execFileSync(exe,['--format','json',...argv],{timeout:120000,windowsHide:true,encoding:'utf8'});}
  catch(e){if(!exit||e.status!==exit)throw e;raw=e.stdout;}
  const result=JSON.parse(raw);
  assert.equal(result.ok,!exit,argv.join(' '));
  return result.data;
};
async function test(){
  const schema=run(['schema']);
  assert.deepEqual(run(['help']).commands,Object.keys(schema.commands));
  assert(schema.commands['env apply'].params.plan.required);
  const testing=run(['agent','guide','--goal','test']);
  assert(testing.steps.some(s=>s.name==='test run')&&testing.testing.serial);
  const guide=run(['agent','guide','--part','STM32F103RCT6','--goal','debug']);
  assert(guide.steps.length&&!guide.deviceVerified);
  assert(guide.inspection.conditional.includes('watch add')&&guide.inspection.registerNames.includes('xpsr'));
  for(const part of ['STM32F103RCT6','STC32F12K54','STC8A8K64D4']){
    const cap=run(['capabilities','--part',part]);
    assert.equal(cap.abilities['debug fault'].supported,part.startsWith('STM32'));
    assert.equal(cap.abilities['debug disassemble'].supported,part.startsWith('STM32'));
    assert.equal(cap.testing.firmware,!part.startsWith('STC8'));
    assert.equal(cap.abilities['workflow run'].supported,!part.startsWith('STC8'));
    assert.equal(!!cap.workflow?.example,!part.startsWith('STC8'));
    assert.equal(cap.abilities['debug memory'].supported,!part.startsWith('STC8'));
    assert.equal(!!cap.inspection?.registerNames.includes('pc'),!part.startsWith('STC8'));
  }
  const trace=run(['agent','guide','--part','STM32F103RCT6','--goal','trace']);
  assert(trace.steps.some(s=>s.name==='trace read')&&trace.inspection.traceSources.includes('events'));
  assert(!run(['agent','guide','--part','STC32G12K128','--goal','trace']).steps.length);
  const old=run(['doctor','--part','STC8A8K64D4','--goal','debug']);
  assert(!old.ready&&old.missing.includes('debug'));
  const apply=(plan,exit)=>run(['env','apply','--plan',plan.planId,'--approval','INSTALL'],exit);
  apply(run(['env','plan','--components','stc']),7);
  apply({planId:'invalid'},4);
  console.log('PASS discovery, schema, unsupported debug and missing consent');
  const ids=[];
  if(args.includes('--online')){
    const plan=run(['env','plan','--components','ninja']);
    assert.equal(home.toLowerCase(),plan.toolsRoot.toLowerCase());
    const r=apply(plan);
    assert(r.items[0].ready&&r.items[0].cached);ids.push('ninja');
  }
  if(args.includes('--cache')){
    const cache=args[args.indexOf('--cache')+1];
    const downloads=require('../插件源码/stm-downloads.json');
    fs.mkdirSync(join(store,'downloads'),{recursive:true});
    for(const key of ['gcc','cmake','ninja','core','device','hal']){
      const name=downloads[key].sha+'.bin',dest=join(store,'downloads',name);
      if(!fs.existsSync(dest))fs.copyFileSync(join(cache,name),dest,fs.constants.COPYFILE_EXCL);
    }
    const plan=run(['env','plan','--source','cache','--components','gcc,cmake,ninja,firmware']);
    assert(!plan.mayDownload&&apply(plan).items.every(x=>x.ready));ids.push('gcc','cmake','firmware');if(!ids.includes('ninja'))ids.push('ninja');
  }
  if(!ids.length)return;
  const target=join(base,'offline-'+randomUUID()),file=target+'.mcuenv';
  const exportArgs=['env','export','--components',ids.join(','),'--out',file,'--approval','EXPORT'];
  assert(run(exportArgs).bytes>0);
  run(exportArgs,9);
  const [runtime,script]=read(join(home,'bin/mcu.host'),'utf16le').split('\n');
  const core=path.dirname(script);
  reg.storage=join(target,'storage/lidranger.mcu-assistant');
  for(const [key,ext] of Object.entries(reg.components)){
    ext.storage=join(target,'storage','lidranger.'+key+'-assistant');
    ext.tools={};
  }
  exe=await require(join(core,'mcu-cli-install.js')).install(join(target,'cli'),core,runtime,reg);
  const plan=run(['env','import','--file',file]);
  assert(!fs.existsSync(join(target,'storage')));
  const result=apply(plan);
  for(const item of result.items)assert(item.ready&&item.cached&&item.path.startsWith(target));
  console.log('PASS fresh profile export, preview, offline installation and discovery '+ids);
  if(ids.includes('gcc')){
    const dir=join(target,'demo'),op=['project','init','--part','STM32F103C8T6','--project',dir];
    run([...op,'--apply',run(op).planId]);
    const analyze=()=>run(['agent','guide','--goal','analyze','--project',dir]);
    assert(!analyze().ready&&analyze().next[0].args.goal==='build');
    const build=run(['build','--project',dir]);
    const a=analyze();
    assert(a.ready&&a.steps.some(s=>s.name==='memory report')&&!a.steps.some(s=>s.name==='artifact compare'));
    assert(a.commands.includes('stack set'));
    assert(build.artifactId);
    console.log('PASS offline STM32 build '+build.bytes+' bytes');
  }
}
test().catch(e=>{console.error(e.message.slice(0,800),e.stack.split('\n').slice(-4).join('\n'));process.exitCode=1;});
