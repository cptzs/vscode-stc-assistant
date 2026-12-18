const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const dir=path.resolve(__dirname,'..'),mod=id=>require(path.join(dir,id));
const g=mod('peripherals')(mod('peripheral-base'),mod('oled-font.json'),mod('generator'));
const assertNoPCA=s=>assert(!/\b(?:CCAP\w*|CMOD|CCON|PCA\w*)\b/.test(s));
let routes=0,checks=0,groups=0,code='',calls=[];
const common={tab:'pwm',hz:24000000,freq:20000,div:1,center:false,ea:false,kind:'poll',irq:false,format:'module',file:'c',fast:false,highHz:24000000,start:true,dead:12};
function emit(a,tests){
 const u=a.unit,x=g.generate(a),prefix='S'+(++groups)+'_';
 let c=x.body.replace(/\/\/.*/g,'');
 assertNoPCA(c);
 const vars=Array.from(new Set(('P_SW2 '+c).match(/\b(?:P[0-9AB](?:M[01]|OUT)?|P_SW2|(?:HS)?PWM[A-F]?_[A-Z0-9]+|PWM(?:SET|CFG|IF|FDCR|CKS|CH|CL|[0-7](?:CR|HLD|T[12][HL])))\b/g)));
 c=c.replace(`HS${u}_ADR = addr;`,`HS${u}_ADR = addr; hw[(HS${u}_CFG & 16) ? 128 + addr : addr] = value;`);
 const name=`${prefix}Test`;
 const setup=['P_SW2 = 0x25;',u+'_Init();','CHECK(P_SW2==0x25);'];
 c=`static uint8_t ${vars.join(', ')}, hw[256];\n`+c+`\nstatic int32_t Test(void){\n${setup.join('\n')}\n${tests.join('\n')}\nCHECK(P_SW2==0x25);\nreturn 0;\n}\n`;
 checks+=(c.match(/CHECK\(/g)||[]).length;
 c=c.replace(/\b(?:Test|hw|(?:HS)?PWM\w*|P_SW2|P[0-9AB](?:M[01]|OUT)?)\b/g,s=>prefix+s);
 code+=c;calls.push(`if ((status = ${name}()) != 0) return status;`);
}
for(const [i,target] of g.targets.entries()){
 const p=g.plan(target),units=g.pwmOptions(p).units;
 assert.deepEqual(units.map(u=>g.pwmOptions(p,u,true).rows.length),[[8],[4,4],[4,4],[6,4,6,4,6,4]][i]);
 for(const unit of units){
  const a={...common,target,unit},rows=g.pwmOptions(p,unit).rows;
  for(const r of rows)for(const mode of r.modes)for(const [id,pin] of (mode==='n'?r.neg:r.route).entries()){
    if(!p.pins.includes(pin))continue;
    for(const low of [false,true]){
      const base={mode,n:r.n,pin,permille:400,low,...(mode==='dual'?{mate:r.n^1,matePin:'1'+(r.n^1)}:{})};
      const x=g.generate({...a,outputs:[base]});
      assertNoPCA(x.code);
      if(!p.a8){
        const shift=(r.i%4)*2,idx=r.i<4?'':'2';
        const mask=mode==='n'?2:mode==='pair'?3:1;
        const bit=mode==='n'?(low?12:4):mode==='pair'?(low?15:5):low?3:1;
        const val=(s,n)=>assert(x.code.includes(unit+'_'+s+' = 0x'+n.toString(16).padStart(2,'0').toUpperCase()+';'),[target,unit,mode,s,n,pin].join(' '));
        val('PS'+idx,id<<shift);val('ENO'+idx,mask<<shift);val('CCER'+(1+(r.i>>1)),bit<<(4*(r.i%2)));
        if(mode==='pair')assert.equal(x.outs[0].sidePin,r.neg[id]);
      }
      routes++;
    }
  }
  if(p.a8){
    const a8={...a,outputs:[{n:0,mode:'dual',mate:1,matePin:'11',pin:'20',low:false,permille:400}]};
    emit(a8,['CHECK(PWM0T2L==12 && PWM0T1H==1 && PWM0T1L==224);','CHECK(PWM1T2H==1 && PWM1T2L==236 && PWM1T1L==0);','PWM_Start();','CHECK(PWM0CR==128 && PWM1CR==136 && PWMCFG==1);','CHECK(!PWM_SetDuty(0,250));','PWM_Stop();','CHECK(!PWM_SetCompare(0,8));','CHECK(PWM_SetDuty(0,250) && PWM0T1H==1 && PWM0T1L==44 && PWM1T2L==56);','CHECK(PWM_SetDuty(0,0) && PWM0HLD==1 && PWM1HLD==2);','CHECK(PWM_SetDuty(0,1000) && PWM0HLD==2 && PWM1HLD==1);']);
    assert.throws(()=>g.generate({...a8,outputs:[...a8.outputs,{n:1,pin:'21',low:false,permille:100}]}));
    continue;
  }
  const paired=rows[0].modes.includes('pair');
  for(const fast of [false,true])for(const mode of paired?['p','n','pair']:['p']){
    const last=rows.at(-1),outputs=rows.map(r=>({n:r.n,low:false,mode:r.neg.length?mode:'p',pin:(mode==='n'&&r.neg.length?r.neg:r.route)[0],permille:400}));
    const x={...a,fast,outputs};
    const mask={p:85,n:170,pair:255}[mode],cc={p:17,n:68,pair:85}[mode];
    const tests=[`CHECK(${unit}_CCER1==${cc} && ${unit}_CCER2==${cc});`,`CHECK(${unit}_DTR==${mode==='pair'?12:0});`,`${unit}_Start();`,`CHECK(${unit}_ENO==${mask});`];
    if(last.i===5)tests.push(`CHECK(${unit}_ENO2==5 && ${unit}_CCER3==17);`);
    tests.push(`${unit}_SetDuty(${last.n},250);`);
    if(fast){
      const addr=({PWMA:195,PWMC:227,PWME:35})[unit]&&last.i===5?({PWMA:195,PWMC:227,PWME:35})[unit]:paired?91:123;
      tests.push(`CHECK(hw[${addr}]==1 && hw[${addr+1}]==44 && HS${unit}_CFG==3);`,`${unit}_Stop();`,`CHECK(hw[${paired?93:125}]==0);`);
    }else{
      tests.push(`CHECK(${unit}_CCR${last.n}H==1 && ${unit}_CCR${last.n}L==44);`,`${unit}_Stop();`,`CHECK(${unit}_ENO==0 && ${unit}_BKR==0);`);
    }
    emit(x,tests);
  }
 }
}
console.log({routes,groups,checks});
if(process.argv[2])fs.writeFileSync(process.argv[2],'#include <stdint.h>\n#define CHECK(x) do {if(!(x))return __LINE__;}while(0)\n'+code+'\nint main(void){int32_t status;\n'+calls.join('\n')+'\nreturn 0;}\n');