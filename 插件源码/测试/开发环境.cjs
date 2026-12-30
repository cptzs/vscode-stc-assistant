'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {store}=require('../environment'),{entries,check}=require('../stm-environment');
const crypto=require('node:crypto');
const step=Object.assign(()=>{},{signal:new AbortController().signal,check(){}});
async function test(){
  const before=process.env.PATH;
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mcuenv-'));
  const packed=path.join(dir,'offline.mcuenv');
  const bytes=Buffer.alloc(2**21+117,71);
  const sha=crypto.createHash('sha256').update(bytes).digest('hex');
  const asset={id:'a',sha,size:bytes.length,url:'https://example.invalid/a',ranged:true};
  let hits=0,installed=0;
  const request=async(url,{headers})=>{
    hits++;assert.equal(url,asset.url);
    const [a,b]=headers.Range.slice(6).split('-').map(Number);
    return new Response(bytes.subarray(a,b+1),{status:206,headers:{'content-range':'bytes '+a+'-'+b+'/'+bytes.length}});
  };
  const items=[{id:'demo',title:'Test',files:[asset],async install([p]){
    assert.deepEqual(await fs.readFile(p),bytes);installed++;
  }}];
  const online=store(path.join(dir,'cache'),items,request);
  const offline=store(path.join(dir,'offline'),items,()=>assert.fail('unexpected network'));
  const ids=['demo'];
  await assert.rejects(offline.exportPack(packed,ids,step),/尚未缓存/);
  await online.online(ids,step);await online.online(ids,step);assert.equal(hits,3);
  await online.exportPack(packed,ids,step);
  await assert.rejects(online.exportPack(packed,ids,step),/已存在/);
  await offline.importPack(packed,ids,step);assert.equal(installed,3);
  const data=await fs.readFile(packed);
  const bad=path.join(dir,'bad.mcuenv');
  for(const corrupt of [data.subarray(0,-1),Buffer.concat([data,Buffer.alloc(1)]),
    Buffer.from(data.toString().replace('demo','../x')),Buffer.from(data.toString().replace(sha,'a'.repeat(64)))]){
    await fs.writeFile(bad,corrupt);
    await assert.rejects(offline.importPack(bad,ids,step));
  }
  data[data.length-1]^=1;
  await fs.writeFile(bad,data);await assert.rejects(offline.importPack(bad,ids,step),/校验/);
  assert.equal(installed,3);
  const exe=path.join(dir,'bin','openocd.exe');
  await fs.mkdir(path.dirname(exe));await fs.writeFile(exe,'');
  assert.equal(await check('openocd',exe,'stm32'),false);
  const files=['interface/cmsis-dap.cfg','target/stm32f1x.cfg'].map(n=>path.join(dir,'openocd/scripts',n));
  for(const f of files){await fs.mkdir(path.dirname(f),{recursive:true});await fs.writeFile(f,'');}
  assert.equal(await check('openocd',exe,'stm32'),true);
  assert.equal(await check('openocd',exe,'stlink-v2'),false);
  files.push(path.join(dir,'openocd/scripts/interface/stlink.cfg'));
  await fs.writeFile(files.at(-1),'');
  assert.equal(await check('openocd',exe,'stlink-v2'),true);
  assert.equal(await check('openocd',exe,'invalid'),false);
  for(const f of [packed,bad,exe,...files,...['cache','offline'].map(d=>path.join(dir,d,sha+'.bin'))])await fs.unlink(f);
  for(const sub of ['bin','openocd/scripts/interface','openocd/scripts/target','openocd/scripts','openocd','cache','offline',''])await fs.rmdir(path.join(dir,sub));
  const catalog=entries(dir,()=>{});
  for(const e of catalog)for(const a of e.files){assert.match(a.sha,/^[0-9a-f]{64}$/);assert.match(a.url,/^https:/);assert(a.size>0);}
  assert.deepEqual(catalog.map(e=>e.id),['gcc','cmake','ninja','firmware','openocd']);
  assert(catalog.every(e=>e.group==='stm32'));
  const page=require('../environment-panel').html('test');
  new (require('node:vm').Script)(page.match(/<script nonce="test">([\s\S]*)<\/script>/)[1]);
  assert.equal(process.env.PATH,before);
  console.log('PASS environment catalog, ranged transport, cache, offline import, rejection of corruption, script probe and panel');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
