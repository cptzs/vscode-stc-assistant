'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const run = promisify(require('node:child_process').execFile);
const pinned = {
  version:'0.93', aid:'151945',
  sha256:'86c6bd233151f08d52d41dcbea51979743317c4b44366c7021e4ec8aa8b07a67',
  project:'cdfa68d6e9460c1d84f96ac6d11e1850825a7a87cbf7ef565acf6b64732e539c',
  library:'9da9ec4977bc2fb3d85309b77bacc45c7efd18dcd902bd958da00e73eb20d1c0'
};
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const compare = (a,b) => {
  const x=a.split('.').map(Number), y=b.split('.').map(Number);
  for(let i=0;i<Math.max(x.length,y.length);i++) if((x[i]||0)!==(y[i]||0))return (x[i]||0)-(y[i]||0);
  return 0;
};
const versionRE=/^(\d{1,5}(?:\.\d{1,5}){1,3})$/;
const nameFor = v => 'STC251-CLI-'+v+'.zip';

function readArchive(data,expected){
  if(data.length<22 || data.length>24*1024*1024)throw Error('请选择官方原版 CLI ZIP。');
  const hash=sha(data);
  if(expected===pinned.version && hash!==pinned.sha256)throw Error('官方 0.93 原包的 SHA-256 不匹配。');
  const end=data.lastIndexOf(Buffer.from([80,75,5,6]));
  if(end<0 || end+22>data.length || data.readUInt16LE(end+10)>128)throw Error('无效的编译器 ZIP。');
  const files={};
  for(let p=data.readUInt32LE(end+16);p+46<=end && data.readUInt32LE(p)===0x02014b50;){
    const len=data.readUInt16LE(p+28);
    const name=data.toString('utf8',p+46,p+46+len).split(/[\\/]/).pop();
    if(['README.txt','build_project.mjs','build_lib.mjs'].includes(name)){
      if(files[name])throw Error('压缩包中出现同名工具。');
      const loc=data.readUInt32LE(p+42),type=data.readUInt16LE(p+10);
      if(loc+30>end || data.readUInt32LE(loc)!==0x04034b50)throw Error('归档头无效。');
      const at=loc+30+data.readUInt16LE(loc+26)+data.readUInt16LE(loc+28);
      const raw=data.subarray(at,at+data.readUInt32LE(p+20));
      const unzipped=type===0?raw:type===8?zlib.inflateRawSync(raw,{maxOutputLength:32*1024*1024}):null;
      if(!unzipped?.length || unzipped.length!==data.readUInt32LE(p+24))throw Error('归档条目损坏。');
      let crc=0xffffffff;
      for(const v of unzipped)crc=(crc>>>8)^crcTable[(crc^v)&255];
      if(((crc^0xffffffff)>>>0)!==data.readUInt32LE(p+16))throw Error('压缩包 CRC 校验失败。');
      files[name]=unzipped;
    }
    p+=46+len+data.readUInt16LE(p+30)+data.readUInt16LE(p+32);
  }
  const head=files['README.txt']?.toString('utf8').slice(0,280)||'';
  const version=/STC251[^\r\n\d]{0,40}(\d+(?:\.\d+){1,3})/i.exec(head)?.[1];
  if(!versionRE.test(version) || expected && version!==expected)throw Error('编译器版本与发布记录不一致。');
  const main=files['build_project.mjs'],lib=files['build_lib.mjs'];
  if(!main || !lib)throw Error('原包中缺少工程编译器或建库工具。');
  const entry={version,sha256:hash,project:sha(main),library:sha(lib)};
  if(version===pinned.version && (hash!==pinned.sha256 || entry.project!==pinned.project || entry.library!==pinned.library))
    throw Error('0.93 原包或工具文件校验失败。');
  return {entry,main,lib};
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let k=0;k<8;k++)i=i&1?(i>>>1)^0xedb88320:i>>>1;
  return i>>>0;
});
function location(base,entry){
  if(!entry || !versionRE.test(entry.version)||!/^[a-f\d]{64}$/.test(entry.sha256))
    throw Error('编译器版本记录无效。');
  return path.join(base,'toolchains',entry.version+'-'+entry.sha256.slice(0,16));
}
async function verified(entry,withLibrary=false) {
  if(!entry?.dir)return false;
  try {
    if(sha(await fs.readFile(path.join(entry.dir,'build_project.mjs')))!==entry.project)return false;
    return !withLibrary || !!entry.library && sha(await fs.readFile(path.join(entry.dir,'build_lib.mjs')))===entry.library;
  } catch { return false; }
}
async function execute(entry,folder,out,args,library=false,trace,signal,withMap=true,acceleration) {
  if(!await verified(entry,library))throw Error('工具文件缺失或校验不符，请运行“STC助手：编译器管理”修复。');
  const script=path.join(entry.dir,library?'build_lib.mjs':'build_project.mjs');
  const preload=path.join(__dirname,'export-map.cjs');
  const arithmetic=trace&&acceleration&&!library?['arithmetic.cjs','mdu16.cjs','acceleration.js'].map(f=>'--allow-fs-read='+path.join(__dirname,f)):[];
  const options=['--permission','--allow-fs-read='+entry.dir,'--allow-fs-read='+folder,'--allow-fs-write='+out,...arithmetic,...(trace?['--allow-fs-read='+preload,'--require',preload]:[]),script,...args];
  const opts={cwd:folder,windowsHide:true,timeout:60000,maxBuffer:3*1024*1024,
    env:{...(arithmetic.length?{STC_ARITHMETIC:JSON.stringify(acceleration)}:{}),...(trace?{STC_MAP_BUILD:trace,STC_MAP_DETAILS:withMap?'1':'0'}:{}),ELECTRON_RUN_AS_NODE:'1',NODE_OPTIONS:'',NODE_PATH:'',SystemRoot:process.env.SystemRoot||'C:\\Windows',
      windir:process.env.windir||'C:\\Windows',TEMP:process.env.TEMP||'',TMP:process.env.TMP||''}};
  try{
    signal?.throwIfAborted();
    const work=run(process.execPath,options,opts);
    // execFile invokes this compiler directly. Wait for close before unlocking its cache.
    const cancel=()=>{if(work.child.exitCode===null)work.child.kill();};
    signal?.addEventListener("abort",cancel,{once:true});
    const x=await work.finally(()=>signal?.removeEventListener("abort",cancel));
    signal?.throwIfAborted();
    return x.stdout+'\n'+x.stderr;
  } catch(e){
    signal?.throwIfAborted();
    const err=Error(library?'建库失败。':'编译失败。');
    err.transcript=(e.stdout || '')+'\n'+(e.stderr || e.message);
    throw err;
  }
}
async function deploy(base,pack,step) {
  const {entry,main,lib}=pack;
  const dir=location(base,entry);
  await fs.mkdir(dir,{recursive:true});
  const record={...entry,dir};
  step?.check?.();
  if(!await verified(record,true)){
    await fs.writeFile(path.join(dir,'build_project.mjs'),main);
    await fs.writeFile(path.join(dir,'build_lib.mjs'),lib);
  }
  const test=path.join(dir,'verify');
  await fs.mkdir(test,{recursive:true});
  for(const [target,header] of [['STC8A8K64D4','STC8A8K64D4.H'],['STC32G12K128','STC32G.H'],['STC32G144K246','STC32G144K246.H']]){
    step?.('试编译 '+target);
    const src='#include "'+header+'"\nsbit LED=P1^0;\nbit ready;\nvoid step(void);\nvoid main(void){ready=1;step();for(;;){ LED=ready; }}\n';
    await fs.writeFile(path.join(test,'check.c'),src);
    await fs.writeFile(path.join(test,'step.c'),'void step(void){}\n');
    const file=target+'.hex';
    const text=await execute(record,test,test,['check.c','step.c',file,'--target',target,'--verbose'],false,undefined,step?.signal);
    const hex=await fs.readFile(path.join(test,file),'utf8');
    if(!text.includes(target)||!/^ROM:\s*\d+.*edata:.*xdata:/m.test(text)||!/^:[A-F0-9]{12,}\r?$/im.test(hex)||!hex.trimEnd().endsWith(':00000001FF'))
      throw Error(target+' 试编译未通过，保留原版本。');
  }
  return record;
}
module.exports={pinned,nameFor,compare,readArchive,location,verified,execute,deploy,sha};
