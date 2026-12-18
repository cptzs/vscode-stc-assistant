'use strict';
// The symbol list comes exclusively from the compiler invocation used for this session.
const {addr,unit}=require('./layout'),{devices}=require('./project');
const indexType=s=>/^(.+?)\[(\d+)\]$/.exec(s.type);
const explicit=s=>s.kind==='sfr'||s.kind==='bit'&&s.address>=128;
const label=s=>s.name+(s.file?'@'+s.file:'');
function element(sym,index){
  const m=indexType(sym),n=Number(m?.[2]),size=sym.bytes/n;
  if(!Number.isInteger(size)||size<=0||!Number.isSafeInteger(index)||index<0||index>=n)
    throw Error('数组下标越界或元素类型不受支持。');
  return {...sym,type:m[1],bytes:size,address:sym.address+index*size};
}
function value(type,b){
  const hex='0x'+b.toString('hex').toUpperCase();
  let n;
  if(type==='float'&&b.length===4)n=b.readFloatBE();
  else if(type==='double'&&b.length===8)n=b.readDoubleBE();
  else if(/^(?:[su](?:8|16|32|64)|bit|ptr.*|sfr)$/.test(type))n=type.startsWith('s')&&type!=='sfr'?BigInt.asIntN(b.length*8,BigInt(hex)):BigInt(hex);
  else return hex;
  return String(n)+' ('+hex+')';
}
class Watch {
  constructor(link,map){
    this.link=link;this.map=map;this.symbols=map.symbols;
    this.refs=new Map();this.arrays=new Map();
    this.items=this.symbols.filter(s=>!explicit(s));
    this.peripherals=this.symbols.filter(explicit);
  }
  scopes(){
    const scopes=[{name:'变量与 PC',variablesReference:1,expensive:false,namedVariables:this.items.length+1}];
    if(this.peripherals.length)scopes.push({name:'寄存器与引脚位 · 展开时读取',variablesReference:2,expensive:true,namedVariables:this.peripherals.length});
    return scopes;
  }
  async read(s){
    let {address:a,bytes:n,kind:k}=s;
    if(!Number.isSafeInteger(a)||a<0||!Number.isInteger(n)||n<1||n>8)throw Error('不能直接读取此类型，请展开数组或选择元素。');
    if(k==='bit'){
      if(a>=256)throw Error('位地址超出范围。');
      const b=a<128?await this.link.ram(32+(a>>3)):await this.link.sfr(a&248);
      return Buffer.from([(b[0]>>(a&7))&1]);
    }
    if((k==='edata'||k==='data'||k==='idata')&&a+n<=this.link.info.edata)return this.link.ram(a,n);
    if(k==='xdata'&&a+n<=devices[this.link.target].xdata)return this.link.xram(a,n);
    if(k==='sfr'&&n===1&&a>=128&&a<256)return this.link.sfr(a);
    if(k==='flash'){
      const buf=Buffer.alloc(n);
      for(let j=0;j<n;j++){
        const p=a+j,v=this.map.pages.get(p-p%unit)?.get(p%unit);
        if(v===undefined)throw Error('常量不在当前已核对的程序中。');
        buf[j]=v;
      }
      return buf;
    }
    throw Error('该地址或存储区无法可靠读取。');
  }
  async variable(s,evaluateName=label(s),name=evaluateName){
    const meta={name,evaluateName,type:s.type+' · '+s.kind.toUpperCase()+' '+addr(s.address)};
    const m=indexType(s);
    if(m){
      element(s,0);
      if(!this.refs.has(evaluateName)){
        const ref=10+this.refs.size;
        this.refs.set(evaluateName,ref);this.arrays.set(ref,{s,evaluateName});
      }
      return {...meta,value:s.type,variablesReference:this.refs.get(evaluateName),indexedVariables:Number(m[2])};
    }
    return {...meta,value:value(s.type,await this.read(s)),variablesReference:0};
  }
  async variables(a,pc){
    const ref=a.variablesReference,arr=this.arrays.get(ref);
    const list=ref===1?[null,...this.items]:ref===2?this.peripherals:[];
    if(a.filter===(arr?'named':'indexed'))return [];
    const total=arr?Number(indexType(arr.s)[2]):list.length;
    const start=Number.isSafeInteger(a.start)&&a.start>=0?a.start:0;
    const end=Math.min(total,start+(a.count>0?a.count:total));
    const result=[];
    for(let i=start;i<end;i++){
      if(!arr&&!list[i]){result.push({name:'PC',evaluateName:'PC',value:addr(pc),variablesReference:0});continue;}
      const ix='['+i+']',name=arr?ix:label(list[i]);
      try{
        result.push(arr?await this.variable(element(arr.s,i),arr.evaluateName+ix,ix):await this.variable(list[i]));
      }catch(e){
        if(e.message.startsWith('Link1D'))throw e;
        result.push({name,value:e.message,variablesReference:0});
      }
    }
    return result;
  }
  async evaluate(input,pc){
    const k=String(input||'').trim();
    if(/^pc$/i.test(k))return {result:addr(pc),variablesReference:0};
    const raw=/^(edata|xdata)\[(0x[0-9a-f]{1,6}|\d{1,6})\]$/i.exec(k);
    let sym;
    if(raw)sym={kind:raw[1].toLowerCase(),type:'u8',bytes:1,address:Number(raw[2])};
    else{
      const id=k.replace(/(?:\[\d+\])+$/,'');
      const where=this.map.byPc.get(pc)?.file;
      const candidates=this.symbols.filter(s=>s.name===id||label(s)===id);
      sym=candidates.find(s=>s.file&&s.file===where)??candidates.find(s=>!s.file);
      if(!sym&&candidates.length===1)sym=candidates[0];
      if(!sym&&candidates.length>1)throw Error('有同名静态变量，请用 '+label(candidates[0])+' 等完整名称。');
      if(!sym)throw Error('当前编译结果无此固定地址变量。可输入变量名、数组元素、PC 或 edata[0x40]。');
      for(const m of k.slice(id.length).matchAll(/\[(\d+)\]/g))sym=element(sym,Number(m[1]));
    }
    const {value:result,type,variablesReference,indexedVariables}=await this.variable(sym,k);
    return {result,type,variablesReference,...(indexedVariables?{indexedVariables}:{})};
  }
}
module.exports={Watch};
