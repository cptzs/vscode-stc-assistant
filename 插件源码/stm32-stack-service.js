'use strict';
const path=require('node:path'),builder=require('./stm32-build'),stack=require('./stm32-stack');
const p=require('./stm32-project');
async function inspect(dir,options={}){
  const project=await p.metadata(dir),device=p.devices.get(project.part);
  const base=path.join(dir,'build',project.part,options.cli?'CLI-Build':'',project.build.profile);
  let model;
  try{model=await builder.model(base,dir,project,await builder.tools(options));}catch{/* A fresh project has no CMake database yet. */}
  const file=model?model.script:path.join(dir,device.linker);
  try{
    const prior=await stack.snapshot(dir,file,device);
    return {project,device,prior,file:path.relative(dir,file),size:prior.size};
  }catch(error){return {project,device,error};}
}
async function update(dir,prior,size,options={},check=()=>{},rebuild){
  const config=await builder.configure(dir,options);
  options.step?.check?.();
  check();
  return stack.apply(dir,prior,config,size,rebuild||(verifyLink=>builder.build(dir,{...options,check:false,verifyLink})));
}
module.exports={inspect,update};
