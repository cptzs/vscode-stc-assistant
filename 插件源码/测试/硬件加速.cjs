'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const math=require('../acceleration'),project=require('../project'),dist=require('../distribution');
const cases={
  STC8A8K64D4:['MDU16',false],
  STC32F12K54:['MDU32',true],
  STC32G12K128:['MDU32',false],
  STC32G144K246:['DSP32',true]
};
const disabled={integer:false,float:false,trig:false,sqrt:false};
const empty={integer:0,float:0,trig:0,sqrt:0};
function panel(){
  // Exercise the shipped webview's controls without a browser or VS Code.
  const html=require('../management-panel').html();
  const ids=new Map(),posted=[];
  class Element{
    constructor(tag){
      this.tag=tag;this.value='';this.children=[];this.classList={toggle(){},add(){},remove(){}};
    }
    append(...a){this.children.push(...a);}
    replaceChildren(...a){this.children=a;}
    setAttribute(k,v){this[k]=v;}
    add(o){if(o.selected)this.value=o.value;this.append(o);}
    querySelector(){return null;}
    querySelectorAll(){return [];}
  }
  const get=id=>ids.get(id);
  for(const [,key] of html.matchAll(/ id="(\w+)"/g))ids.set(key,new Element(key));
  const document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),
    createTextNode:s=>s,createDocumentFragment:()=>new Element('fragment'),getElementById:get,addEventListener(){}};
  let send;
  const window={addEventListener:(name,fn)=>{if(name==='message')send=data=>fn({data});}};
  class Option{constructor(s,v,_,b){this.value=v;this.selected=b;}}
  const script=html.split(/<script[^>]*>/)[1].split('</script>')[0];
  new Function('document','window','Option','acquireVsCodeApi',script)(document,window,Option,()=>({postMessage:m=>posted.push(m)}));
  assert.equal(posted.pop().action,'ready');
  const inputs=()=>get('rows').children[0].children.filter(x=>x.tag==='label').map(x=>x.children[0]);
  for(const [target,[unit,tfpu]] of Object.entries(cases)){
    const raw={target};
    const show=(view,unsupportedCLI)=>send({type:'state',view,data:{
      target,name:target,stamp:'abc',groups:[],files:[],folders:['.'],includes:[],inactive:[],missing:[],excluded:[],
      acceleration:math.resolve(target,raw.acceleration),unsupportedCLI}});
    show(['all']);
    const nav=get('shortcuts').children.find(x=>x.title==='硬件加速');
    nav.onclick({stopPropagation(){}});
    const enabled=[true,tfpu,tfpu,tfpu];
    assert.deepEqual(inputs().map(x=>x.checked),enabled);
    assert.deepEqual(inputs().map(x=>!x.disabled),enabled);
    assert.equal(get('bar').hidden,true);
    const [integer]=inputs();
    integer.checked=false;integer.onchange();
    assert.deepEqual(posted.pop(),{action:'acceleration',key:'integer',enabled:false,stamp:'abc'});
    math.update(raw,'integer',false);show();
    assert.equal(inputs()[0].checked,false);
    assert.equal(math.settings(target,raw.acceleration).integer,false);
    get('extras').children[0].onclick({stopPropagation(){}});
    assert.equal(posted.pop().key,'defaults');
    math.update(raw,'defaults');assert.equal(raw.acceleration,undefined);
    if(!tfpu){
      assert.throws(()=>math.update(raw,'trig',true));
      assert.equal(math.settings(target,{sqrt:true}).sqrt,false);
    }
    show(undefined,'other');assert(inputs().every(x=>x.disabled&&!x.checked));
    show(['all']);assert.equal(get('bar').hidden,false);
    assert.equal(math.resolve(target)[0].unit,unit);
  }
  for(const bad of [null,[],3,{trig:'yes'},{triggg:true},{integer:1}])
    assert.throws(()=>math.settings('STC32F12K54',bad));
  assert.throws(()=>math.resolve('not-a-chip'));
  const adapter=require('../arithmetic.cjs').adapter({target:'STC8A8K64D4'});
  assert.throws(()=>adapter.attach('unsupported version'),/接口不匹配/);
  console.log('PASS four device profiles, project controls, reset, unsupported flags, config and adapter validation');
}
async function integration(arg){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'stc-math-'));
  const entry=arg==='--bundled'?await dist.deploy(root,dist.readArchive(fs.readFileSync(
    path.resolve(__dirname,'../offline',dist.nameFor(dist.pinned.version))),dist.pinned.version)):
    {...dist.pinned,dir:path.resolve(arg)};
  assert(await dist.verified(entry));
  const {build}=require('../compiler'),map=require('../source-map');
  for(const [target,[unit,tfpu]] of Object.entries(cases)){
    const dir=path.join(root,target),chip=project.devices[target];
    fs.mkdirSync(dir);
    const main=path.join(dir,'main.c'),cfg=path.join(dir,'stc.json');
    function source(text){fs.writeFileSync(main,'#include <'+chip.header+'>\n#include <stdint.h>\n'+text);}
    source((chip.edata?'#include <math.h>\nvolatile float f,g,t;\n':'')+
      'volatile uint32_t a,b,p,q,r;\nvolatile uint16_t x,y,m,n;\nvoid main(void)\n{\n'+
      '    p=a*b;\n    q=a/b;\n    r=a%b;\n    m=x*y;\n    n=x/y;\n'+
      (chip.edata?'    t=f*g;\n    t=sin(f);\n    t=cos(f);\n    t=tan(f);\n    t=atan(f);\n    t=sqrt(f);\n':'')+
      '    while(1){}\n}\n');
    const run=async(acceleration,write=true)=>{
      fs.writeFileSync(cfg,JSON.stringify({target,acceleration}));
      const snap=await project.snapshot(dir);
      const result=await build(snap,path.join(root,'cache'),entry,()=>{},write);
      assert(result.acceleration&&result.bytes>0);
      if(chip.edata&&write){assert(result.debugMeta,result.mapError);await map.verify(dir,result.debugMeta);}
      return result;
    };
    const first=await run();
    const {integer,float,trig,sqrt}=first.acceleration;
    assert(integer>0&&first.accelerationText.includes(unit));
    assert.deepEqual([float,trig,sqrt],tfpu?[1,4,1]:[0,0,0]);
    const bytes=Buffer.from([...map.memory(first.firmware).values()]).toString('hex');
    for(const seq of ({MDU16:['7480f0a37401f0','74a0f0a37401f0','74c0f0a37401f0'],MDU32:['75ed02','75ed04'],DSP32:['75d89a','75d89f']})[unit])
      assert(bytes.includes(seq),seq);
    if(tfpu)for(const op of ['20','2d','2e','2f','30'])assert(bytes.includes('75ed'+op));
    const off=await run(disabled);
    assert.deepEqual(off.acceleration,empty);assert.notEqual(off.hexDigest,first.hexDigest);
    if(chip.edata)await assert.rejects(map.verify(dir,first.debugMeta));
    assert.deepEqual((await run(undefined,false)).acceleration,first.acceleration);
    if(!chip.edata){
      const expression='volatile uint16_t a,b;\nvolatile uint32_t x,y;\nvoid main(void){\n a*=b;\n a/=b;\n a%=b;\n x*=y;\n x/=y;\n x%=y;\n while(1){} }\n';
      for(const flags of [undefined,disabled]){
        source(expression);
        const compound=await run(flags);
        source(expression.replace(/([ax])([*%/])=/g,'$1=$1$2'));
        assert.equal((await run(flags)).hexDigest,compound.hexDigest);
      }
    }
    if(tfpu){
      for(const key of Object.keys(empty)){
        const partial=(await run({[key]:false})).acceleration;
        for(const [k,n] of Object.entries(partial))assert.equal(n>0,k!==key,key+' -> '+k);
      }
      source('float sin(float x){return x+x;}\nvolatile float a,b;\nvoid main(void){b=sin(a);while(1){}}\n');
      assert.equal((await run()).acceleration.trig,0);
      source('#include <math.h>\nvolatile float x,y;\nfloat f(float x);\nvoid main(void){y=f(x);while(1){}}\n');
      fs.writeFileSync(path.join(dir,'op.c'),'#include <math.h>\nfloat f(float a){return sin(a)+sqrt(cos(a));}\n');
      const nested=await run();assert.equal(nested.acceleration.trig,2);assert.equal(nested.acceleration.sqrt,1);
    }
    console.log('PASS',target,first.accelerationText,'HEX, off, checks and applicable maps');
  }
}
panel();
if(process.argv[2])integration(process.argv[2]).catch(e=>{console.error(e,e.transcript||'');process.exitCode=1;});
