'use strict';
const swd=require('./swd');
// No flash write unless the caller explicitly provides and grants a write decision.
// Release the probe before asking and pin both UID and code partition on reconnect.
async function connect({config,image,expected,check=async()=>{},step=()=>{},log=()=>{},requestWrite}){
  await check();
  step('通过 Link1D 复位目标并核对已烧录程序');
  let link=await swd.connect(config,false,step,log);
  function verifyIdentity(){
    if(expected&&(link.info.uid!==expected.uid||link.info.limit!==expected.limit))
      throw Object.assign(Error('目标身份或程序分区已变化。'),{code:'TARGET'});
  }
  try{
    verifyIdentity();
    try{await swd.compare(link,image,step);}
    catch(e){
      if(e.code!=='STC_FIRMWARE_MISMATCH'||!requestWrite)throw e;
      expected={uid:link.info.uid,limit:link.info.limit};
      await link.end();link=null;step.check?.();
      const grant=await requestWrite(e);
      if(!grant)return;
      await check();
      await swd.program(config,grant.firmware,step,log,grant.reserve,expected);
      await check();
      step.check?.();link=await swd.connect(config,false,step,log);
      verifyIdentity();
      await swd.compare(link,image,step);
    }
    step.check?.();
    const r=await link.ask('state');
    if(r.running||r.pc!==swd.base)throw Error('CPU 未停在复位入口。');
    return link;
  }catch(e){if(link)await link.end().catch(()=>{});throw e;}
}
module.exports={connect};
