'use strict';
const swd=require('./swd'),flash=require('./flash'),maps=require('./source-map');
const {connect}=require('./stc-debug-service'),{adapter}=require('./link-control');
async function open(o,io){
  const {part,dir,settings,firmware,reserve,meta,original}=o;
  flash.assertAccessible(part,'swd');
  if(o.platform!=='stc'||part!==settings.target||settings.method!=='swd'||!swd.supported(part))throw Error('需要 STC32 Link1D 调试工程。');
  flash.validate(settings,part,true);
  const image=swd.image(firmware,settings,reserve),map=await maps.bind(dir,image,meta);
  const fresh=()=>maps.verify(dir,map.meta);
  const link=await connect({config:settings,image,step:io.step,log:io.log,
    async check(){
      await io.check();
      await fresh();
      if(JSON.stringify(await flash.read(dir,part))!==original)throw Error('下载参数已变化，请重新调试。');
      io.step.check();
    },
    async requestWrite(e){
      if(await io.approve(e.message))return {firmware,reserve};
    }});
  if(!link)throw Object.assign(Error('已取消下载。'),{code:'MCU_STOP'});
  try{
    return {image:firmware,device:adapter(link,map),fresh,
      summary:{id:link.info.id,bytes:image.bytes,lines:map.meta.lines.length}};
  }catch(e){await link.end();throw e;}
}
module.exports={open,controller:()=>require('./embedded-control').controller};
