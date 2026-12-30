'use strict';
const {setTimeout:delay}=require('node:timers/promises');
const {randomBytes}=require('node:crypto');
const {reader,descriptor}=require('./stm32-trace');
const {fail}=require('./debug-inspect');
const {format,limit}=require('./trace-report');
function create(part,image,address,read){
  const desc=descriptor(image,address,part);
  const poll=reader(desc,read),streamId=randomBytes(16).toString('hex');
  let closed=false,busy=false,started=false,last;
  const info={streamId,source:'events',part,slots:desc.count};
  async function collect(duration){
    if(busy||closed)fail('STATE','已有采集任务或事件流已关闭。',6);
    if(!/^\d+$/.test(String(duration))||Number(duration)>30000)fail('ARGUMENT','事件读取时长为 0～30000 ms。');
    busy=true;
    const start=performance.now(),end=start+Number(duration);
    const rows=[];
    let resets=0,reason='duration';
    try{
      do{
        if(closed){reason='stopped';break;}
        if(rows.length+desc.count>limit){reason='limit';break;}
        try{last=await poll();}
        catch(e){
          if(!rows.length)throw Object.assign(Error(e.message),{code:'TRACE_READ',exit:8});
          return result('interrupted',e.message);
        }
        if(started&&last.reset)resets++;
        started=true;
        rows.push(...last.rows);
        if(closed){reason='stopped';break;}
        if(!Number(duration)){reason='snapshot';break;}
        const remaining=end-performance.now();
        if(remaining<=0)break;
        await delay(Math.min(50,Math.ceil(remaining)));
      }while(performance.now()<end);
      return result(reason);
    }finally{busy=false;}
    function result(why,error){
      const {loss,dropped,written,hz,cycles,comparators,enabled}=last;
      return {...info,format,reason:why,error,elapsedMs:Math.round(performance.now()-start),
        resets,loss,dropped,written,hz,cycles,comparators,enabled,capped:why==='limit',rows};
    }
  }
  return {info,collect,stop(){closed=true;return {streamId,stopped:true,reading:busy};}};
}
module.exports={create};

