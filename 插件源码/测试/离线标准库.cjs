'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const project=require('../project'),cc=require('../compiler'),lib=require('../standard'),dist=require('../distribution');
const root=path.resolve(__dirname,'..'),lab=fs.mkdtempSync(path.join(os.tmpdir(),'stc-stdlib-'));
(async()=>{
 const cli=await dist.deploy(lab,dist.readArchive(fs.readFileSync(path.join(root,'offline',dist.nameFor(dist.pinned.version))),dist.pinned.version));
 let total=0;
 for(const [target,chip] of Object.entries(project.devices)){
   const src=path.resolve(root,'..','标准库示例',target);
   const dir=path.join(lab,target);fs.mkdirSync(dir);
   if(fs.existsSync(src)){
     for(const file of fs.readdirSync(src))fs.copyFileSync(path.join(src,file),path.join(dir,file));
   }else{
     // Standalone source distribution. The stdio hook must match the native STC declaration.
     const write=(name,body)=>fs.writeFileSync(path.join(dir,name),body);
     write('stc.json',JSON.stringify({target,sources:['console.c','main.c']}));
     write('console.c','#include <stdint.h>\nvolatile uint8_t last;\nchar putchar(char c){last=(uint8_t)c;return c;}\n');
     write('main.c','#include <'+chip.header+'>\n#include <stdint.h>\n#include <stdio.h>\n#include <string.h>\n#include <stdlib.h>\n#include <ctype.h>\n#include <intrins.h>\nvolatile uint16_t result;\nvoid main(void){result=atoi("12");if(isdigit(49)&&strlen("12")==2)printf("N=%d",(int16_t)result);_nop_();while(1){}}\n');
   }
   const projectSnapshot=await project.snapshot(dir);
   const out=await cc.build(projectSnapshot,lab,cli,()=>{},true);
   assert(out.bytes>0);if(chip.edata)assert(out.debugFile,out.mapError);
   const headers=lib.lib(projectSnapshot.config);
   const api=lib.referenced(projectSnapshot.config,projectSnapshot.files,'main.c');
   for(const name of ['stdio.h','string.h','intrins.h','stdlib.h','stdint.h','ctype.h'])assert(api.has(name),name);
   assert(!projectSnapshot.files.some(x=>x.path==='stdio.h'||x.path==='string.h'||x.path==='intrins.h'));
   const base=path.join(lab,target+'_probe');fs.mkdirSync(base);
   fs.writeFileSync(path.join(base,'stc.json'),JSON.stringify({target,sources:['main.c'],includePaths:['inc','.']}));
   fs.mkdirSync(path.join(base,'inc'));
   const run=async text=>{
     fs.writeFileSync(path.join(base,'main.c'),text+'\n');
     const snap=await project.snapshot(base);
     const result=await cc.build(snap,lab,cli,()=>{});assert(result.bytes>0);total++;
     return snap;
   };
   const code='volatile int result;\nvoid main(){ uint16_t x=UINT16_MAX; bool a=true; size_t n=sizeof(x); result=n+CHAR_BIT; errno=ERANGE; assert(a); _nop_(); while(1){} }';
   const all=Array.from(headers.keys()).filter(n=>!['reg51.h','stc_fixed.h'].includes(n)).map(n=>'#include <'+n+'>').join('\n');
   await run('#include <STC/'+chip.header+'>\n'+all+'\n'+code);
   await run('#define NDEBUG\n#include <assert.h>\n#include <STC/DEF.H>\n#include <STDIO.H>\n#include <INTRINS.H>\nvoid main(){ BYTE a=1; assert(a);_nop_();while(1){} }');
   await run('#include <stdarg.h>\nint read_arg(int n, ...){va_list ap; int k; va_start(ap,n);k=va_arg(ap,int);va_end(ap);return k;}\nvolatile int k;\nvoid main(){k=read_arg(1,4);while(1){} }');
   await run('#include <string.h>\n#include <stdlib.h>\n#include <stdio.h>\nchar putchar(char c){return c;}\nchar b[8];\nvolatile int n;\nvoid main(){sprintf(b,"%d",12);n=atoi(b)+strlen(b);while(1){} }');
   if(chip.edata)await run('#include <math.h>\n#include <float.h>\nvolatile float a=9.0f;\nvoid main(){a=sqrt(a)+FLT_DIG;while(1){} }');
   else await run('#include <stc_fixed.h>\nvolatile unsigned int a;\nvoid main(){a=stc_isqrt32(81UL);while(1){} }');
   await assert.rejects(run('#include <missing_lab.h>\nvoid main(){while(1){}}'),e=>e.transcript.includes('missing_lab.h'));
   fs.writeFileSync(path.join(base,'inc','stdint.h'),'#define CUSTOM_WIDTH 23\n');
   const user=await run('#include <stdint.h>\nvolatile int r;\nvoid main(){r=CUSTOM_WIDTH;while(1){} }');
   assert(!user.files.some(f=>f.synthetic));assert.equal(user.files[0].dependencies[0].found,'inc/stdint.h');
   console.log('PASS',target,headers.size,'headers',out.bytes,'bytes. Target code and user header precedence verified.');
 }
 assert.equal(total,24);console.log('PASS 4 multi-file printf projects, 24 additional CLI tests and 4 bad includes rejected.');
})().catch(e=>{console.error(e,e.transcript||'');process.exitCode=1;});
