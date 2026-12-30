'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {join,resolve,dirname}=path;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function inputs(files){
  const h=crypto.createHash('sha256');
  for(const f of files)h.update(f).update(hash(await fs.readFile(f)));
  return h.digest('hex');
}
async function dependencies(dir,r){
    const base=dirname(r.elf);
    const deps=await exec(r.ninja,['-t','deps'],{cwd:base,windowsHide:true,timeout:15000,maxBuffer:32*1024*1024});
    const rows=JSON.parse(await fs.readFile(r.database,'utf8'));
    const files=new Set([r.script,r.database,join(dir,'mcu.json'),join(dir,'CMakeLists.txt'),
      join(dir,'cmake','gcc-arm-none-eabi.cmake'),...rows.map(row=>resolve(row.directory,row.file))]);
    for(const line of deps.stdout.split(/\r?\n/))if(line.startsWith('    ')&&line.trim())files.add(resolve(base,line.trim()));
    for(const line of (await fs.readFile(join(base,'build.ninja'),'utf8')).split(/\r?\n/)){
      if(!line.startsWith('build build.ninja: RERUN_CMAKE'))continue;
      for(const f of line.split(' | ').at(-1).replaceAll('$ ','\0').split(' ')){
        const file=resolve(base,f.replaceAll('\0',' ').replaceAll('$:',':'));
        if(/\.cmake$|CMakeLists\.txt$/i.test(file))files.add(file);
      }
    }
    return files;
}
async function snapshot(dir,result){
  const files=await dependencies(dir,result);
  files.add(result.elf);files.add(result.bin);
  return {files:[...files],expected:await inputs(files)};
}
function fromSnapshot({files,expected}){
  return async()=>{
    if(await inputs(files)!==expected)throw Object.assign(Error('工程或调试映像已改变。'),{code:'STALE',exit:4});
  };
}
async function guard(dir,result){return fromSnapshot(await snapshot(dir,result));}
module.exports={inputs,dependencies,guard,snapshot,fromSnapshot};
