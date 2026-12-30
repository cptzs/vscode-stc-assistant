'use strict';
// Editor-only sinks. Headless builds never create or modify editor settings.
const fs=require('node:fs/promises'),path=require('node:path'),{join}=path;
const p=require('./stm32-project');
const slash=s=>s.replaceAll('\\','/');
async function intelligence(dir,data,gcc,log){
  log('IntelliSense  '+data.database);
  const folder=await require('./stm32-build').directory(dir,'.vscode'),file=join(folder,'c_cpp_properties.json');
  const config={version:4,configurations:[{name:data.device.part,compilerPath:slash(gcc),compilerArgs:['-mcpu=cortex-m3','-mthumb','-mfloat-abi=soft'],
    intelliSenseMode:'windows-gcc-arm',cStandard:'gnu11',compileCommands:[slash(data.database)],defines:data.defines,includePath:data.includePath}]};
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  const marker='// stm-assistant · generated ';
  const body=p.json(config);
  const content=marker+hash(body)+'\n'+body;
  if(!await p.file(file))return p.write(file,content);
  const before=await p.text(file);
  if(before===content)return;
  const first=before.indexOf('\n');
  if(first<0||before.slice(0,first)!==marker+hash(before.slice(first+1))||(await fs.lstat(file)).nlink!==1){
    log('保留现有 C/C++ 配置，请将 compileCommands 指向 '+data.database);return;
  }
  const tmp=file+'.'+require('node:crypto').randomUUID()+'.tmp';
  await p.write(tmp,content);await fs.rename(tmp,file);
}
module.exports={intelligence};
