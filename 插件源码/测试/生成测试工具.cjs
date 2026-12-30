'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dist=require('../distribution'),compat=require('../stc-compat');

// Use only an explicitly selected, verified installation. All builds go to the test directory.
async function compiler(dir){
  if(process.argv.includes('--installed')){
    const home=path.join(process.env.APPDATA,'Code','User','globalStorage','lidranger.stc-assistant');
    const entry={...dist.pinned,dir:dist.location(home,dist.pinned)};
    assert(await dist.verified(entry,true),'installed STC compiler must match pinned version');
    return entry;
  }
  const zip=fs.readFileSync(path.join(__dirname,'..','offline',dist.nameFor(dist.pinned.version)));
  return dist.deploy(dir,dist.readArchive(zip,dist.pinned.version));
}
function addModule(dir,files){
  for(const [name,content] of Object.entries(files)){
    if(name===compat.file)assert.equal(fs.readFileSync(path.join(dir,name),'utf8'),content);
    else if(name!=='main.c')fs.writeFileSync(path.join(dir,'drivers',name),content);
  }
}
module.exports={compiler,addModule};
