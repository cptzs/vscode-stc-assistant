'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');

async function publish(file,data){
  const content=Buffer.from(data);
  const old=await fs.readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(old?.equals(content))return;
  const tmp=file+'.'+randomUUID()+'.tmp';
  await fs.writeFile(tmp,content,{flag:'wx'});
  await fs.rename(tmp,file);
}
async function install(home,root,runtime,registration){
  const bin=path.join(home,'bin'),exe=path.join(bin,'mcu-assistant.exe');
  await fs.mkdir(bin,{recursive:true});
  const launcher=await fs.readFile(path.join(root,'mcu.exe'));
  await publish(exe,launcher);
  await publish(path.join(bin,'mcu.exe'),launcher); // Existing scripts use this private absolute path.
  await publish(path.join(home,'cli.json'),JSON.stringify({...registration,exe,protocol:'mcu/1'},null,2)+'\n');
  await publish(path.join(bin,'mcu.host'),Buffer.from(runtime+'\n'+path.join(root,'mcu-cli.js'),'utf16le'));
  return exe;
}
module.exports={install};
