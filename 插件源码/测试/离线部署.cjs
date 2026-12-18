'use strict';
// Teacher regression. No USB/serial/HID device is opened.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dist=require('../distribution'),local=require('../offline');
const pkg=require('../package.json');
async function main(){
  const read=f=>fs.readFileSync(path.join(local.root,f));
  const bytes=read(dist.nameFor(dist.pinned.version));
  const {entry}=dist.readArchive(bytes,dist.pinned.version);
  assert.equal(entry.sha256,dist.pinned.sha256);
  const bad=Buffer.from(bytes);bad[500]^=1;
  assert.throws(()=>dist.readArchive(bad,dist.pinned.version),/SHA-256/);
  for(const f of ['toolchain.js','distribution.js','workflow.js','extension.js']){
    const body=fs.readFileSync(path.join(__dirname,'..',f),'utf8');
    assert.doesNotMatch(body,/https?:\/\/|openExternal\s*\(|\bfetch\s*\(|dist\.(download|latest)\s*\(/);
  }
  assert.equal(pkg.contributes.configuration.properties['stcClass.autoUpdateCheck'],undefined);
  const inc=JSON.parse(read('include-manifest.json'));
  assert.equal(Object.keys(inc.files).filter(k=>k.endsWith('.H')).length,3);
  for(const [name,sha] of Object.entries(inc.files))assert.equal(dist.sha(read('include/'+name)),sha);
  assert.equal(local.serve,undefined);
  for(const f of ['site','site-manifest.json','../bridge.js'])assert.equal(fs.existsSync(path.join(local.root,f)),false);
  const ids=pkg.contributes.commands.map(c=>c.command);
  assert.ok(ids.includes('stcClass.export')&&ids.includes('stcClass.import'));
  assert.doesNotMatch(JSON.stringify(pkg),/stcClass\.(web|closeBridge)"/);
  const base=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'stc-headers-'));
  assert.equal(await local.headers(base),inc.version);
  fs.writeFileSync(path.join(base,'include','STC8A8K64D4.H'),'bad copy');
  await local.headers(base);
  for(const [name,sha] of Object.entries(inc.files))assert.equal(dist.sha(fs.readFileSync(path.join(base,'include',name))),sha);
  console.log('PASS CLI ZIP, register headers, offline repair and project exchange commands without browser');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
