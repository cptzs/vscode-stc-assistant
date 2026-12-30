'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),{join}=require('node:path');
const {createHash}=require('node:crypto'),os=require('node:os');
const history=require('../artifact-history'),memory=require('../memory-analysis'),cli=require('../mcu-cli');
function make(n,part='STM32F103C8T6'){
  const hex=Buffer.from('example image '+n);
  const artifactId='sha256:'+createHash('sha256').update(part).update('hex').update(hex).digest('hex');
  return history.snapshot({part,platform:'stm32',profile:'Debug'},
    {artifactId,bytes:n,files:{hex:'build/output.hex'},memory:[{key:'Flash',used:n,limit:63488},{key:'RAM',used:200+n,limit:20480}]},
    {digest:'source-'+n,generation:'round-'+n},{hex},{reserved:1024+n*8,capacity:65536,linkLimit:63488,pageBytes:1024},'test');
}
async function main(){
  const base=await fs.mkdtemp(join(os.tmpdir(),'MCU history 构建 '));
  const file=history.location(base,join(base,'project'));
  assert.deepEqual(await history.load(file),[]);
  assert.notEqual(file,history.location(base,join(base,'other')));
  assert.throws(()=>history.select([]),{code:'NO_HISTORY'});
  const first=make(1),same=make(1),next=make(2);
  assert.equal(first.meta.artifactId,same.meta.artifactId);
  assert.notEqual(first.meta.buildId,same.meta.buildId);
  for(const entry of [first,same,next])await history.append(file,entry);
  const entries=await history.load(file);
  assert.equal(history.select(entries,'latest').meta.buildId,next.meta.buildId);
  assert.equal(history.select(entries,first.meta.artifactId).meta.buildId,same.meta.buildId);
  assert.equal(history.select(entries,'previous').meta.buildId,same.meta.buildId);
  assert.equal(history.select(entries,first.meta.buildId).meta.buildId,first.meta.buildId);
  assert.throws(()=>history.select(entries,'../../other'),{code:'NO_ARTIFACT'});
  assert.throws(()=>history.compare(first.meta,make(1,'STM32F103RCT6').meta),{code:'CONFLICT'});
  const d=history.compare(first.meta,next.meta);
  assert.equal(d.bytes,1);assert.equal(d.stack.reservedDelta,8);
  assert.equal(d.regions[0].freeDelta,-1);assert.equal(d.flash.after.reservedPages,2);
  assert(d.firmwareChanged&&d.inputsChanged);
  assert.equal(history.compare(first.meta,same.meta).firmwareChanged,false);
  assert.equal(history.list(entries,2).items.length,2);
  const out=join(base,'image.hex');
  await history.exportImage(first,out);
  await assert.rejects(history.exportImage(next,out),{code:'EXISTS'});
  assert.equal(await fs.readFile(out,'utf8'),'example image 1');
  await assert.rejects(history.exportImage(first,out+'.bin'),{code:'FORMAT'});
  const tampered=structuredClone(first);tampered.images.hex=next.images.hex;
  await assert.rejects(history.exportImage(tampered,join(base,'bad.hex')),{code:'HISTORY'});
  for(let i=0;i<21;i++)await history.append(file,make(i));
  assert.equal((await history.load(file)).length,20);
  await fs.writeFile(file,'broken');
  await assert.rejects(history.append(file,next),{code:'HISTORY'});
  assert.equal(await fs.readFile(file,'utf8'),'broken');
  const stc=prefix=>memory.analyze('stc',[{key:'STACK',prefix,used:32,limit:168},{key:'DATA',used:0,limit:120}]);
  assert.equal(stc('≤').stack.kind,'upper-bound');
  assert.equal(stc('≥').stack.kind,'lower-bound');
  assert.equal(stc('≤').stack.peak,null);
  assert.equal(stc('≤').regions[0].free,null);
  assert.equal(stc('≤').regions[1].free,120);
  assert.equal(memory.compare(stc('≤'),stc('≥')).stack.estimateDelta,null);
  const small=memory.analyze('stm32',[{key:'RAM',used:null,limit:1024}]);
  assert.equal(small.regions[0].free,null);
  assert.equal(small.stack.available,null);
  assert.throws(()=>cli.parse(['artifact','list','--limit','21']),{exit:2});
  assert.throws(()=>cli.parse(['stack','set','--bytes','1025']),{exit:2});
  assert.throws(()=>cli.parse(['artifact','export','--artifact','latest','--out','f.hex','--approval','WRITE']),{exit:7});
  console.log('PASS bounded artifact history, repeated builds, snapshots, export, corruption, memory and stack evidence');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
