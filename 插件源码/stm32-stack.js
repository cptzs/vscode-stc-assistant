'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const symbol='_Min_Stack_Size';
function valid(size,ram){
  if(!Number.isSafeInteger(size)||size<8||size%8||size>=ram)
    throw Error('请输入 8 字节对齐的正整数，且预留量必须小于 SRAM 容量。');
}
function parse(raw){
  const clean=raw.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,s=>s.replace(/[^\r\n]/g,' '));
  const matches=[...clean.matchAll(/^[ \t]*_Min_Stack_Size\s*=\s*(0x[\da-fA-F]+|[1-9]\d*)\s*;/gm)];
  if(matches.length!==1||!/\.\s*\+=\s*_Min_Stack_Size\s*;/.test(clean))return;
  const m=matches[0],start=m.index+m[0].indexOf(m[1]);
  return {size:Number(m[1]),replace:n=>raw.slice(0,start)+(m[1].startsWith('0x')?'0x'+n.toString(16):String(n))+raw.slice(start+m[1].length)};
}
// dev.9 used a single anonymous reservation. Only migrate that exact template.
function read(raw,d){
  const parsed=parse(raw);
  if(parsed)return parsed;
  const current=require('./stm32-template').files(false,d).result[d.linker];
  const legacy=current.replace('_Min_Stack_Size = 1024;\n','').replace('    . += 512;\n    . += _Min_Stack_Size;','    . += 512 + 1024;');
  if(raw.replace(/\r\n/g,'\n')===legacy)return parse(raw.includes('\r\n')?current.replace(/\n/g,'\r\n'):current);
}
function templateValue(text,template){
  const normal=text.replace(/\r\n/g,'\n'),p=parse(normal);
  if(p&&p.replace(1024)===template)return p.size;
  if(normal===template.replace('_Min_Stack_Size = 1024;\n','').replace('    . += 512;\n    . += _Min_Stack_Size;','    . += 512 + 1024;'))return 1024;
}
async function snapshot(dir,script,d){
  const root=await fs.realpath(dir);
  if(!script||!script.toLowerCase().endsWith('.ld'))throw Error('未找到唯一的 GNU 链接脚本。');
  const stat=await fs.lstat(script);
  if(!stat.isFile()||stat.nlink!==1||stat.size>1048576||
     !require('./stm32-project').inside(root,await fs.realpath(script)))throw Error('仅支持工程内的普通链接脚本。');
  const before=await fs.readFile(script),raw=before.toString('utf8');
  const value=read(raw,d);
  if(!value||!Buffer.from(raw).equals(before))throw Error('自定义脚本未识别到唯一的 _Min_Stack_Size 和对应的栈预留段，保留原文件。');
  return {before,script,...value};
}
async function replace(f,from,to){
  const temp=f+'.'+randomUUID()+'.tmp';
  if(!(await fs.readFile(f)).equals(from))throw Error('链接脚本已被修改，请重新读取。');
  await fs.writeFile(temp,to,{flag:'wx'});
  try{await fs.rename(temp,f);}catch(e){await fs.unlink(temp).catch(()=>{});throw e;}
}
async function linkedSize(file,gcc){
  const nm=path.join(path.dirname(gcc),process.platform==='win32'?'arm-none-eabi-nm.exe':'arm-none-eabi-nm');
  const {stdout}=await exec(nm,['--defined-only',file],{cwd:path.dirname(file),windowsHide:true,timeout:15000,maxBuffer:8388608});
  const found=stdout.match(/^([\da-f]+)\s+[Aa]\s+_Min_Stack_Size\s*$/mi);
  return found?parseInt(found[1],16):null;
}
async function apply(dir,prior,config,size,build){
  const {device,script,elf}=config;
  valid(size,device.ramSize);
  const current=await snapshot(dir,script,device);
  if(prior.script!==script||!prior.before.equals(current.before))throw Error('目标或脚本已改变，请重新读取。');
  if(size===current.size)throw Error('栈预留量没有变化。');
  const bytes=Buffer.from(current.replace(size));
  const backup=elf+'.'+randomUUID()+'.previous';
  const exists=await require('./stm32-project').file(elf);
  // CubeMX does not always add LINK_DEPENDS. A missing ELF forces a fresh link.
  if(exists)await fs.rename(elf,backup);
  let edited=false,verified=false;
  try{
    await replace(script,current.before,bytes);edited=true;
    const result=await build(async(file,gcc)=>{
      if(file!==elf||!(await fs.readFile(script)).equals(bytes))throw Error('编译期间目标或脚本已改变。');
      const linked=await linkedSize(file,gcc);
      if(linked!==size)throw Error('ELF 中的 '+symbol+' 与设置不符。');
      verified=true;
    });
    if(!result||!verified)throw Error('未完成链接校验。');
    if(exists)await fs.unlink(backup);
    return result;
  }catch(e){
    if(edited)await replace(script,bytes,current.before);
    if(exists)await fs.rename(backup,elf);
    throw e;
  }
}
module.exports={linkedSize,read,snapshot,apply,valid,templateValue,parse};
