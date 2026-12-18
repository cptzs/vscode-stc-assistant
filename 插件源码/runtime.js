'use strict';
const standard=require('./standard');
// Only the small compatibility headers marked for this backend enter the build.
const resources=Object.fromEntries([...standard.lib({chip:{edata:0}})].filter(([,v])=>v.stage).map(([k,v])=>[k,v.content]));
const mathSource="/* Integer square root and Q15 sine (Bhaskara I approximation, degrees).\n   Products fit in uint32_t and results in int16_t. */\n#include \"stc_fixed.h\"\nuint16_t stc_isqrt32(uint32_t n) {\n    uint32_t r;\n    uint32_t k;\n    r=0;\n    k=1073741824UL;\n    while(k!=0) {\n        if(n>=r+k) {\n            n=n-(r+k);\n            r=(r>>1)+k;\n        } else r=r>>1;\n        k=k>>2;\n    }\n    return (uint16_t)r;\n}\nint16_t stc_sin_q15(uint16_t degree) {\n    uint16_t a;\n    uint32_t s;\n    int16_t y;\n    a=degree%360u;\n    if(a>=180u) a=a-180u;\n    s=(uint32_t)a*(180u-a);\n    y=(int16_t)((s*131068UL)/(40500UL-s));\n    if((degree%360u)>=180u) return -y;\n    return y;\n}\nint16_t stc_cos_q15(uint16_t degree) {\n    return stc_sin_q15((degree%360u)+90u);\n}\n";
function provide(cfg,files){
  const set=standard.lib(cfg),pending=new Set();
  const used=name=>files.some(f=>f.path.toLowerCase().split('/').pop()===name);
  const enqueue=f=>{
    for(const [name] of standard.includes(f.content)){
      const base=(standard.alias(cfg,name)||name).toLowerCase();
      if(set.get(base)?.stage&&!used(base))pending.add(base);
    }
  };
  for(const f of files)enqueue(f);
  for(const name of pending){
    const f={path:name,content:set.get(name).content,dependencies:[],synthetic:true};
    files.push(f);cfg.headers.push(name);enqueue(f);
    if(name==='stc_fixed.h'||name==='errno.h'||name==='ctype.h'){
      const n=name==='ctype.h'?'stc_class_ctype.c':name==='errno.h'?'stc_class_errno.c':'stc_fixed.c';
      if(used(n))throw Error('兼容模块与工程重名，请提供配套头文件或更换 '+n+' 文件名。');
      cfg.sources.push(n);
      files.push({path:n,content:name==='ctype.h'?standard.chars():name==='errno.h'?'#include <errno.h>\nint16_t stc_class_errno = 0;\n':mathSource,dependencies:[],synthetic:true});
    }
  }
}
module.exports={provide,resources,mathSource};
