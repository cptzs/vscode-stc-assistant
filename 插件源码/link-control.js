'use strict';
const path=require('node:path'),swd=require('./swd'),project=require('./project'),maps=require('./source-map');
const {Watch}=require('./watch'),{reject}=require('./session-service');
const sfr={sp:0x81,dpl:0x82,dph:0x83,psw:0xd0,acc:0xe0,b:0xf0};
const inspection=()=>({registerNames:['pc',...Object.keys(sfr)],memorySpaces:['edata','xdata'],conditional:[],hitsAndOnce:[]});
function adapter(link,map){
  const watch=new Watch(link,map);
  return {
    registerNames:inspection().registerNames,
    async registers(keys,pc){
      const result={pc};
      for(const k of keys)if(Object.hasOwn(sfr,k))result[k]=(await link.sfr(sfr[k])).readUInt8();
      return result;
    },
    regions:()=>[
      {space:'edata',start:0,end:link.info.edata,chunk:56,read:link.ram},
      {space:'xdata',explicit:true,start:0,end:project.devices[link.target].xdata,chunk:56,read:link.xram}
    ],
    symbols:()=>({variables:map.symbols.map(v=>({...v,expr:v.name+(v.file?'@'+v.file:'')}))}),
    state:()=>link.ask('state'),go:()=>link.ask('go'),pause:()=>link.ask('halt'),step:()=>link.ask('step'),
    arm:pc=>link.ask('break '+pc),clear:()=>link.ask('clear'),stop:()=>link.end(),
    fresh:()=>maps.verify(map.dir,map.meta),
    frame(pc){const f=map.byPc.get(pc);return {addr:swd.addr(pc),file:f?.file,line:f?.line};},
    resolve(location){
      const m=/^(.+):([1-9]\d*)$/.exec(location);
      return m?map.files.get(project.key(path.resolve(map.dir,m[1])))?.lines.get(+m[2]):undefined;
    },
    returnPc(pc){const op=map.ops.get(pc);if(op&&/^(A|L|E)?CALL$/.test(op.op))return pc+op.len;},
    async read(expr,pc){
      const v=await watch.evaluate(expr,pc);
      if(v.indexedVariables)reject('EXPRESSION','监视数组请明确下标。',2);
      return {value:v.result,type:v.type};
    }
  };
}
module.exports={adapter,inspection};
