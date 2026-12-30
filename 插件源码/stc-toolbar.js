'use strict';
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const p=require('./project'),flash=require('./flash'),swd=require('./swd');
function blockedLabel(c){
  return flash.accessBlock(c.target,c.method)?(c.method==='usb'?'USB ISP':'SWD')+' · 已暂停':'USB ISP · 只读';
}
async function describe(dir){
  if(!dir)return {};
  const {name,target}=await fs.readFile(path.join(dir,'stc.json'),'utf8')
    .then(s=>JSON.parse(s.replace(/^\uFEFF/,''))||{}).catch(()=>({}));
  if(!Object.hasOwn(p.devices,target))return {name:path.basename(dir),target:'配置异常',port:'',valid:false};
  const cfg=await flash.read(dir,target).catch(()=>null);
  const writeBlock=flash.writeBlock(target,cfg?.method);
  const port=writeBlock?blockedLabel(cfg):!cfg?'检查下载配置':cfg.method==='swd'?'SWD '+cfg.swdKHz+' kHz':cfg.method==='usb'?'USB HID':cfg.port||'未选串口';
  return {target,name:typeof name==="string"&&name||path.basename(dir),port,valid:true,writeBlock,ispUnavailable:cfg?.method==='swd'?'':require('./isp-state').notice()};
}

async function port(dir){
  const f=flash;
    let c;
    try{
      const t=JSON.parse((await fs.readFile(path.join(dir,'stc.json'),'utf8')).replace(/^\uFEFF/,'')).target;
      c=await f.read(dir,t);
    }catch{}

    const reason=c&&f.writeBlock(c.target,c.method);
    if(reason)return {label:blockedLabel(c),tip:reason};
    const uart=c?.method==='uart';
    const label=!c?'下载配置':uart?(c.port||'选择串口'):c.method==='swd'?'SWD '+c.swdKHz+' kHz':'USB HID';
    return {label,tip:(c?f.description(c)+'\n':'')+(uart?'点击检测并选择串口':'点击修改下载配置')};
}
function state(tools,resources,info,dir){
  const s=tools.status,setup=resources?.state||{},version=s.current?.version||setup.version;
  const tips={resources:'检查并部署官方资源 · '+s.label};
  const actions=['resources','generateCode'];
  if(dir){
    actions.push('manage');
    if(info.valid){
      actions.push('build','check','downloadMode','newModule');
      if(!info.writeBlock&&!info.ispUnavailable)actions.push('flash');else tips.flash=info.writeBlock||info.ispUnavailable;
      if(swd.supported(info.target))actions.push('debug');else tips.debug=flash.accessBlock(info.target,'swd')||'源码调试需要支持 Link1D 的 STC32 工程';
    }
  }
  return {actions,tips,status:setup.needed?'部署官方资源':s.available?'可更新 '+s.available.version:version?'CLI '+version+' · 官方资源':'检查官方资源',
    needed:!!setup.needed,ready:setup.needed===false||(!setup.needed&&!!version)};
}
module.exports={describe,port,state};
