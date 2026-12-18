'use strict';
const dist=require('./distribution'),offline=require('./offline'),source=require('./stc-source');
const fs=require('node:fs/promises'),path=require('node:path');
const zip=path.join(offline.root,dist.nameFor(dist.pinned.version));
async function available(){
  const st=await fs.lstat(zip).catch(e=>{if(e.code!=='ENOENT')throw e;});
  return !!st?.isFile()&&st.size<=8_388_608&&dist.sha(await fs.readFile(zip))===dist.pinned.sha256;
}
async function check(home,tools){
  const [active,headers]=await Promise.all([tools.running(),offline.inspect(home)]);
  const ready=!!active&&!active.legacy;
  const local=!ready&&await available();
  const rows=[{name:'STC251-CLI '+(ready?active.version:dist.pinned.version),
    purpose:'工程编译与静态库',state:ready?'ready':local?'local':'missing'}];
  // Present one library. Keep per-file checks and repair only the missing parts.
  const state=headers.items.some(x=>!x.data)?'missing':
    headers.items.every(x=>x.cached)?'ready':'local';
  rows.push({name:'STC芯片头文件库',purpose:'STC8 / STC32 的寄存器补全与定义跳转',state});
  return {rows,headers,ready,local};
}
async function deploy(home,tools,consent,step,provider=source){
  if(consent!==true)throw Error('请先勾选资源使用确认。');
  step('检查本机资源',0);
  const {headers,ready,local}=await check(home,tools);
  const missing=headers.items.filter(x=>!x.data).map(x=>x.name);
  step.check();
  let data;
  if(!ready&&!local){
    step('下载 STC251-CLI 0.93',10);
    data=await provider.compiler(step.signal);
    if(dist.sha(data)!==dist.pinned.sha256)throw Error('官方编译器原包校验失败。');
  }
  step.check();
  const incoming=new Map();
  if(missing.length){
    step('下载 STC芯片头文件库',40);
    const result=await provider.headers(missing,headers.files,step.signal);
    for(const name of missing){
      const bytes=result.get(name);
      if(!bytes||dist.sha(bytes)!==headers.files[name])throw Error('校验失败  '+name);
      incoming.set(name,bytes);
    }
  }
  step.check();
  if(!ready){
    step('校验编译器并运行试编译',65);
    await tools.setup({data,step});
  }
  step('校验并部署 STC芯片头文件库',90);
  await offline.headers(home,incoming);
  const after=await check(home,tools);
  if(after.rows.some(x=>x.state!=='ready'))throw Error('仍有资源未就绪，请重新检查。');
  step('官方资源已就绪',100);
  return true;
}
module.exports={check,deploy,available};
