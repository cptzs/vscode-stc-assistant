function components(basic, font, g){
 const targets=['STC8A8K64D4','STC32F12K54','STC32G12K128','STC32G144K246'];
 const hex=v=>'0x'+v.toString(16).toUpperCase().padStart(2,'0'),clk=n=>+(n/1000000).toFixed(5)+' MHz';
 const label=s=>s?'P'+s[0]+'.'+s[1]:'不接';
 const times=['空闲低电平，上升沿采样','空闲低电平，下降沿采样','空闲高电平，下降沿采样','空闲高电平，上升沿采样'];
 const modes={poll:'轮询',irq:'中断',once:'DMA 单次',loop:'DMA 自动循环'};
 const req=(c,m)=>{if(!c)throw Error(m)};
 function plan(target){
   const k=targets.indexOf(target),a8=k===0,large=k===3,compat=k===1||k===2,m=g.profile(target);
   const pins=m.ports.flatMap((mask,port)=>Array.from({length:8},(_,j)=>(mask&(1<<j))?port.toString(16).toUpperCase()+j:null).filter(Boolean));
   const hw=a8?['12','22','74','35']:large?['12','22','54','35']:[null,'22',k===1?null:'74','35'];
   const routes=[[compat?'54':'12','13','14','15'],['22','23','24','25'],a8?['74','75','76','77']:['54','40','41','43'],['35','34','33','32']];
   const channels=Array.from({length:16},(_,i)=>i).filter(i=>!(i===2&&compat)&&(!large||i<=10||i===15));
   return {k,m,pins,hw,routes,channels,a8,large,compat};
 }
 const initAdd=(body,what,more)=>body.replace(new RegExp('void '+what+'_Init\\(void\\)[\\s\\S]*?\\n\\}'),fn=>fn.slice(0,-1)+more+'\n}');
 const eaLine='    EA = 1;  // 允许总中断';
 const withoutEA=s=>s.replace(/^[ \t]*EA\s*=\s*1;[^\n]*\n?/gm,'');
 function finish(x,a){
   const id=x.file,head=x.header,guard='STC_'+id.toUpperCase()+'_H';
   const globals=(x.globals||'').trim(),body=x.body.trim(),stub=x.main.trim();
   const {headers,required,hasIsr}=g.dependencies(a,head,a.kind!=='poll');
   const inc=required.join('\n')+'\n',ih=`#include "${id}.h"`;
   const h=[`#ifndef ${guard}`,`#define ${guard}`,'','#include <stdint.h>','',...x.api,'','#endif',''].join('\n');
   const logic=(globals?globals+'\n\n':'')+body+'\n';
   const c=inc+ih+'\n\n'+logic,example=inc+'\n'+logic+'\n'+stub+'\n',main=inc+ih+'\n\n'+stub+'\n';
   const table=body.match(/static uint8_t code oledFont\[570\] = \{[\s\S]*?\};\n\n/);
   const texts={c,h,example,main,body:(table?body.replace(table[0],''):body)+'\n',globals:globals+'\n'+(table?'\n'+table[0]:'')};
   const key=a.format==='example'?'example':a.format==='module'?a.file:a.part==='globals'&&globals?'globals':'body';
   const warn=x.warn||[];
   if(!a.ea&&a.kind!=='poll')warn.unshift('总中断由主程序管理。未启用 EA 时，中断服务程序不会执行。');
   if(a.target==='STC32F12K54'&&!warn.some(w=>w.includes('F12')))warn.push('F12 使用现有 STC32G.H 兼容配置，请按实际封装核对引脚。');
   const files={[id+'.c']:c,[id+'.h']:h,'main.c':main};
   if(headers.includes(g.compat.file))files[g.compat.file]=g.compat.header;
   return {...x,inc,base:id,include:ih,headers,hasIsr,code:texts[key],key,texts,warn,globals,files};
 }
 function adc(a,p){
   const dma=a.kind==='once'||a.kind==='loop',repeat=a.kind==='loop'||a.kind==='irq'&&a.again;
   const b=basic({...a,again:repeat,irq:a.kind==='irq',avg:dma?1:a.avg},g.isr);
   const list=a.channels.slice().sort((x,y)=>x-y),n=list.length;
   b.main=withoutEA(b.main);b.file='adc';
   b.call=a.kind==='poll'?(n>1?'ADC_Init(); ADC_Scan(values);':`ADC_Init(); ADC_Read(${list[0]}, &values[0]);`):'ADC_Init(); ADC_Start();';
   b.foot=`values 数组含 ${n} 个 uint16_t，按通道编号升序排列。`;
   if(!dma){
     if(a.ea)b.body=initAdd(b.body,'ADC',eaLine);
     b.summary+=' · '+modes[a.kind]+(a.kind==='irq'?(repeat?'连续轮测':'单轮'):'');
     if(a.kind==='irq')b.foot+=' 主循环用 ADC_Take(values) 读取完整一轮。';
     return finish(b,a);
   }
   const avg=a.avg,bytes=avg*2+4,cv=avg===1?0:Math.log2(avg)+7;
   req([1,2,4,8,16,32,64,128,256].includes(avg),'平均次数无效。');
   b.warn=b.warn.filter(w=>!w.includes('每路一次'));
   const f=a.hz/2/(a.speed+1),us=(15+a.duty)*avg*n*1e6/f;
   b.stats=[['ADC 时钟',clk(f)],['每轮理论用时',us>=1000?+(us/1000).toFixed(3)+' ms':+us.toFixed(2)+' µs'],['DMA 暂存',bytes+' B']];
   b.summary=`${n} 路 · 每路 ${avg} 次 · ${repeat?'连续轮测':'完成一轮即停'} · 中断 48`;
   b.foot+=` ADC_Take(values) 返回 1 表示新数据，2 表示中间有未读数据被覆盖。${repeat?'ADC_RequestStop() 在整轮结束时停止。':''}`;
   const hdr=b.body.split('\nuint8_t ADC_Read')[0].trim();
   b.globals=`// 每次只启用一个通道，共用同一块 XRAM。
static volatile uint8_t xdata adcScratch[${bytes}];
static volatile uint16_t xdata adcFrame[${n}];
static volatile uint16_t xdata adcNew[${n}];
static volatile uint8_t adcBusy, adcReady, adcMiss, adcStop, adcStep;
static uint8_t adcSavedSW;
static uint16_t adcBase;`;
   const masks=ch=>`DMA_ADC_CHSW0 = ${hex((1<<ch)>>(p.a8?8:0)&255)}; DMA_ADC_CHSW1 = ${hex((1<<ch)>>(p.a8?0:8)&255)};`;
   const setup=`    oldSW = P_SW2;
    P_SW2 |= 0x80;
    DMA_ADC_CR = 0;
    DMA_ADC_STA = 0;
    DMA_ADC_CFG2 = ${hex(cv)};  // 每通道 ${avg} 次
${p.large?'    DMA_ADC_AMTH = 0; DMA_ADC_AMT = 0;  // 每次扫描一轮\\n'.replace('\\n','\n'):''}    adcBase = (uint16_t)&adcScratch[0];
    DMA_ADC_RXAH = (uint8_t)(adcBase >> 8);
    DMA_ADC_RXAL = (uint8_t)adcBase;
    adcBusy = adcReady = adcMiss = adcStop = 0;
    DMA_ADC_CFG = 0x80;
    P_SW2 = oldSW;${a.ea?'\n'+eaLine:''}`;
   b.api=['void ADC_Init(void);','uint8_t ADC_Start(void);','uint8_t ADC_Take(uint16_t *out);','uint8_t ADC_Running(void);',...(repeat?['void ADC_RequestStop(void);']:[])];
   b.body=initAdd(hdr,'ADC',setup)+`

uint8_t ADC_Start(void)
{
    uint8_t oldSW;
    if (adcBusy || adcReady) return 0;
    adcBusy = 1; adcStop = 0; adcStep = 0;
    oldSW = P_SW2; P_SW2 |= 0x80;
    DMA_ADC_STA = 0;
    ${masks(list[0])}
    DMA_ADC_CR = 0xC0;
    P_SW2 = oldSW;
    return 1;
}

uint8_t ADC_Running(void)
{
    return adcBusy;
}
${repeat?'\nvoid ADC_RequestStop(void)\n{\n    adcStop = 1;\n}\n':''}
uint8_t ADC_Take(uint16_t *out)
{
    uint8_t i, state, oldSW;
    if (!out || !adcReady) return 0;
    oldSW = P_SW2; P_SW2 |= 0x80;
    DMA_ADC_CFG &= 0x7F;
    for (i = 0; i < ${n}; ++i) out[i] = adcFrame[i];
    state = adcMiss ? 2 : 1;
    adcReady = adcMiss = 0;
    DMA_ADC_CFG |= 0x80;
    P_SW2 = oldSW;
    return state;
}

${g.isr(a,'ADC_DMA_ISR',48)}
{
    adcSavedSW = P_SW2; P_SW2 |= 0x80;
    if (!(DMA_ADC_STA & 1) || !adcBusy)
    {
        DMA_ADC_STA = 0; P_SW2 = adcSavedSW; return;
    }
    DMA_ADC_STA = 0;
    adcNew[adcStep] = ((uint16_t)adcScratch[${avg*2+2}] << 8) | adcScratch[${avg*2+3}];
    ++adcStep;
    if (adcStep == ${n})
    {
        if (adcReady) adcMiss = 1;
${list.map((ch,i)=>`        adcFrame[${i}] = adcNew[${i}];  // CH${ch}`).join('\n')}
        adcReady = 1;
        adcStep = 0;
        ${repeat?'if (adcStop) ':''}adcBusy = 0;
    }
    if (adcBusy)
    {
        switch (adcStep)
        {
${list.map((ch,i)=>`            case ${i}: ${masks(ch)} break;`).join('\n')}
        }
        DMA_ADC_CR = 0xC0;
    }
    else DMA_ADC_CR = 0;
    P_SW2 = adcSavedSW;
}`;
   b.main=`uint16_t values[${n}];
volatile uint8_t status;

void main(void)
{
    uint8_t taken;
    ADC_Init();
    ADC_Start();
    while (1)
    {
        taken = ADC_Take(values);
        if (taken) status = taken;
    }
}`;
   return finish(b,a);
 }
  function pwmOptions(p,unit,fast=false){
   const units=p.a8?['PWM']:Array.from(p.large?'ABCDEF':'AB',s=>'PWM'+s);
   const u=units.includes(unit)?unit:units[0],key=u.slice(3),first=p.a8?0:'ACE'.includes(key)?1:5;
   const routes={
     '':Array.from({length:8},(_,i)=>['2'+i,'1'+i,'6'+i]),
     A:[['10','20','60'],[p.compat?'54':'12','22','62'],['14','24','64'],['16','26','66','34'],['46','04','72','13'],['47','05','73','15']],
     B:[['20','17','00','74'],['21','54','01','75'],['22','33','02','76'],['23','34','03','77']],
     C:[['60','80','40','B0'],['62','82','42','B2'],['64','84','44','B4'],['66','86','46','B6'],['11','36','96','63'],['17','37','97','65']],
     D:[['24','81','50','B4'],['25','83','51','B5'],['26','85','52','B6'],['27','87','53','B7']],
     E:[['70','90','A0'],['72','92','A2'],['74','94','A4'],['76','96','A6'],['50','43','B4','95'],['51','44','B5','97']],
     F:[['70','A1','90'],['71','A3','91'],['72','A5','92'],['73','A7','93']]
   };
   const negative={
     A:[['11','21','61'],['13','23','63'],['15','25','65'],['17','27','67','33']],
     C:[['61','81','41','B1'],['63','83','43','B3'],['65','85','45','B5'],['67','87','47','B7']],
     E:[['71','91','A1'],['73','93','A3'],['75','95','A5'],['77','97','A7']]
   };
   const rows=routes[key].slice(0,p.a8?8:p.large?6:4).map((route,i)=>{
     const neg=negative[key]?.[i]||[];
     const pins=route.filter(pin=>p.pins.includes(pin)),pairs=route.map((pos,j)=>[pos,neg[j]]).filter(([pos,n])=>pins.includes(pos)&&p.pins.includes(n));
     const modes=pairs.length?['p','n','pair']:u==='PWM'?['p','dual']:['p'];
     return {i,n:first+i,route,neg,pins,pairs,modes};
   });
   return {units,u,rows,vec:[22,26,27,121,122,123,124][' ABCDEF'.indexOf(key||' ')]};
 }
 function pwmTime(a,p,u){
   const clock=a.fast?a.highHz:a.hz;
   req(Number.isInteger(clock)&&clock>=1e6&&clock<=(a.fast?(p.large?230e6:144e6):100e6),'请核对输入时钟。');
   return {clock,...pwmCalc(clock,a.freq,a.div,a.center,p.a8)};
 }
 function pwmDeadTime(a,p,tm,paired){
   const count=paired?(a.dead??0):0;
   const max=p.a8?tm.ticks-1:1008;
   req(Number.isInteger(count)&&count>=0&&count<=max,`死区应为 0～${max} 个时钟。`);
   let reg=count,duration=count;
   if(!p.a8&&count>127){
     const [base,offset,scale]=count<=254?[128,64,2]:count<=504?[192,32,8]:[224,32,16];
     const n=Math.max(offset,Math.ceil(count/scale));
     reg=base+n-offset;duration=n*scale;
   }
   const quantum=p.a8?tm.d:1;
   const ns=+(duration*quantum*1e9/tm.clock).toFixed(3);
   const fraction=duration*quantum/(tm.d*tm.ticks*(a.center?2:1));
   req(!paired||fraction<.5,'死区已达到半个 PWM 周期，请缩短死区或降低频率。');
   return {reg,duration,ns,fraction,count};
 }
 function pwmLayout(a,p,rows,u,tm){
   const seen=new Set(),pads=new Map(),warn=[];
   const paired=a.outputs.some(c=>c.mode==='pair'||c.mode==='dual');
   const dead=pwmDeadTime(a,p,tm,paired);
   function take(n){
     req(!seen.has(n),u+' CH'+n+' 已被其他输出占用。');
     seen.add(n);
   }
   function pad(pin,name){
     req(p.pins.includes(pin),'所选引脚不属于当前芯片。');
     req(!pads.has(pin),`${label(pin)} 同时用于 ${pads.get(pin)} 与 ${name}。`);
     pads.set(pin,name);
   }
   const outs=a.outputs.map(c=>{
     const row=rows.find(x=>x.n===c.n),mode=c.mode??'p';
     req(row&&row.modes.includes(mode),`${u} CH${c.n} 不支持当前输出方式。`);
     const n=c.n,low=c.low,group=mode==='dual'||mode==='pair';
     take(n);
     const route=mode==='n'?row.neg.indexOf(c.pin):row.route.indexOf(c.pin);
     req(route!==-1,`请检查 ${u} CH${n} 的引脚。`);
     let mate,sidePin,sideRoute;
     if(mode==='dual'){
       mate=rows.find(r=>r.n===c.mate);
       req(mate&&mate.n!==n&&mate.pins.includes(c.matePin),'请选择另一个可用的增强 PWM 通道与引脚。');
       take(mate.n);sidePin=c.matePin;sideRoute=mate.route.indexOf(sidePin);
     }else if(mode==='pair'){
       sidePin=row.neg[route];
       req(row.pairs.some(([x,y])=>x===c.pin&&y===sidePin)&&(!c.matePin||c.matePin===sidePin),'P、N 引脚需要使用同一组复用映射。');
     }
     const tag=u+' CH'+n;
     pad(c.pin,tag+(mode==='n'?'N':row.neg.length?'P':''));
     if(group)pad(sidePin,u+' CH'+(mate?mate.n:n+'N'));
     req(Number.isInteger(c.permille)&&c.permille>=0&&c.permille<=1000,`CH${n} 占空比应为 0～100%，最多一位小数。`);
     req(typeof low==='boolean','请检查输出极性。');
     const t=Math.round(tm.ticks*c.permille/1000),ratio=t/tm.ticks,duty=+(100*ratio).toFixed(3);
     if(Math.abs(duty-c.permille/10)>=.1)warn.push(`CH${n} 受计数精度限制，比较点对应 ${duty}%。`);
     if(group&&ratio>0&&ratio<1)req(Math.min(ratio,1-ratio)>dead.fraction,`CH${n} 有效脉宽不足以容纳死区，请减小死区或调整占空比。`);
     const delta=group&&t>0&&t<tm.ticks?dead.fraction:0;
     const traces=[{name:'CH'+n+(row.neg.length?(mode==='n'?'N':'P'):''),pin:c.pin,low,begin:(a.center?-ratio/2:0)+delta,width:ratio-delta}];
     if(group)traces.push({name:'CH'+(mate?mate.n:n+'N'),pin:sidePin,low,begin:(a.center?ratio/2:ratio)+delta,width:1-ratio-delta});
     return {n,i:row.i,route,pin:c.pin,mode,low,permille:c.permille,t,duty,sidePin,sideRoute,mate:mate?.n,traces};
   });
   if(paired){
     if(!dead.duration)warn.push('当前互补信号没有死区。请先核对驱动器要求及实测时序。');
     if(dead.count!==dead.duration)warn.push(`死区已向上取整到 ${dead.duration} 个输入时钟。`);
     if(outs.some(c=>c.sidePin&&(!c.t||c.t===tm.ticks)))warn.push('互补输出在 0% 或 100% 时可能有一端常有效。');
     if(p.a8)warn.push('双路配对使用两个独立通道。修改配对占空比前先调用 PWM_Stop()，运行时修改返回 0。');
   }
   return {warn,outs,pads,dead,paired};
}
 function pwmCalc(hz,f,div,center,a8){
   const mult=center?2:1,cap=a8?32768:65535,limit=a8?16:65536;
   req(Number.isInteger(div)&&div>=0&&div<=limit,'分频系数应为 1～'+limit+' 的整数。');
   req(Number.isFinite(f)&&f>0,'请填写大于零的目标频率。');
   const ratio=hz/(mult*f);
   req(ratio<=cap*(div||limit)&&ratio>=2*(div||1),'当前时钟和分频无法产生该频率，请调整频率或启用自动分频。');
   let best;
   const from=div||Math.max(1,Math.floor(ratio/cap)),end=div||Math.min(limit,Math.ceil(ratio/2));
   for(let d=from;d<=end;++d){
     const n=ratio/d;
     for(const t of [Math.floor(n),Math.ceil(n)]){
       const ticks=Math.max(2,Math.min(cap,t)),real=hz/(mult*d*ticks),err=100*(real-f)/f;
       if(!best||Math.abs(err)<Math.abs(best.err))best={ticks,d,real,err,top:ticks-(center?0:1)};
     }
     if(!best.err)break;
   }
   return best;
 }
 function pwm(a,p){
   const {fast,unit,div,center,irq,start}=a;
   const {rows,u,vec}=pwmOptions(p,unit,fast);
   req(unit===u&&(!p.a8||(!fast&&!center))&&!(fast&&irq),'当前控制器不支持此配置。');
   req([center,fast,irq,start,a.ea].every(v=>typeof v==='boolean'),'请检查 PWM 选项。');
   req(a.kind===(irq?'irq':'poll'),'请检查更新中断设置。');
   const tm=pwmTime(a,p,u),{clock,ticks,d,real,err,top}=tm;
   req(Array.isArray(a.outputs)&&a.outputs.length&&a.outputs.length<=rows.length,'请至少启用一路 PWM 输出。');
   const {warn,outs,pads:pins,dead,paired}=pwmLayout(a,p,rows,u,tm);
   if(pins.has('54'))warn.push('使用 P5.4 前请核对复位脚功能与板上接线。');
   if(fast)warn.push('先在工程中配置好高速时钟。这里不修改 PLL 或共享时钟分频。请检查函数返回值，0 表示访问失败。');
   if(irq&&center)warn.push('中心对齐在上、下溢时更新，每个完整周期可触发两次中断。');
   if(irq&&p.a8)warn.push('启动时可能立即产生第一次归零中断。');
   if(Math.abs(err)>1)warn.push('频率误差超过 1%，请尝试自动分频或调整时钟。');
   const odd='BDF'.includes(u.slice(3))&&!p.a8,extra=p.large&&!odd,cr=center?0xe0:0x80;
   const fmt=n=>n>=1e6?+(n/1e6).toFixed(6)+' MHz':n>=1000?+(n/1000).toFixed(6)+' kHz':+n.toPrecision(7)+' Hz';
   const q=n=>hex(n&255),reg=s=>u+'_'+s,assign=(s,v)=>`${s} = ${v};`;
   const two=(s,n)=>[assign(s+'H',q(n>>8)),assign(s+'L',q(n))];
   const init=[],run=[],stop=[],cases=[],isr=[],helpers=[];
   const write=(list,key,v)=>list.push(assign(reg(key),q(v)));
   const en=[0,0],mux=[0,0],cc=[0,0,0];
   if(p.a8){
     init.push('PWMSET = 0x01;','PWMCFG = 0;','PWMFDCR = 0;','PWMIF = 0;');
     for(let j=0;j<8;j++)init.push(`PWM${j}CR = 0;`);
     init.push(assign('PWMCKS',q(d-1)),...two('PWMC',top));
     run.push(assign('PWMCFG',q(1+(irq?4:0))));
     stop.push('PWMCFG = 0;');
     isr.push('PWMCFG &= 0xF7;');
   }else{
     init.push(`HS${u}_CFG = 0x01;`);
     for(const s of ['IER','CR1','BKR','ENO','CCER1','CCER2','CR2','SMCR',...(extra?['ENO2','CCER3']:[])])write(init,s,0);
     write(init,'DTR',dead.reg);
     init.push(...two(reg('PSCR'),d-1),...two(reg('ARR'),top));
     write(init,'RCR',0);
     if(fast){
       helpers.push(`static uint8_t ${u}_Wait(void)
{
    uint16_t limit = 60000U;
    while (HS${u}_ADR & 0x80)
    {
        if (--limit == 0) return 0;
    }
    return 1;
}

static uint8_t ${u}_Write(uint8_t addr, uint8_t value)
{
    if (!${u}_Wait()) return 0;
    HS${u}_DAT = value;
    HS${u}_ADR = addr;
    return ${u}_Wait();
}`);
     }
   }
   const asyncWrite=(off,v)=>`if (ok) ok = ${u}_Write(${q((odd?0x60:0x40)+off)}, ${v});`;
   function gpio(pin,low){
     const port='P'+pin[0],mask=1<<+pin[1],out=port+(parseInt(pin[0],16)>7?'OUT':'');
     init.push(`${out} ${low?'|=':'&='} ${q(low?mask:~mask)};`,`${port}M1 &= ${q(~mask)};`,`${port}M0 |= ${q(mask)};`);
   }
   function compareCode(code,cmp,value){
     code.push(`${cmp}H = (uint8_t)((${value}) >> 8);`,`${cmp}L = (uint8_t)(${value});`);
   }
   // The enhanced PWM has two independent edges per channel. Pair only while stopped.
   function enhanced(c,code){
     const {n,route,mate,sideRoute,low,t}=c,link=c.mode==='dual';
     const zero=low?2:1,full=3-zero,rising=low?'T1':'T2',falling=low?'T2':'T1',dly=link?dead.duration:0;
     const main='PWM'+n,aux='PWM'+mate;
     const program=(id,group,on,off,level)=>{
       init.push(...two(id+rising,on),...two(id+falling,off),assign(id+'HLD',level));
       run.push(assign(id+'CR',q(0x80|(group<<3)|(link?(low?0x40:0):(low?0:0x40)))));
       stop.push(assign(id+'CR',0));
     };
     program(main,route,dly,t%ticks,!t?zero:t===ticks?full:0);
     if(link){
       program(aux,sideRoute,(t+dly)%ticks,0,!t?full:t===ticks?zero:0);
       code.push('if (PWMCFG & 1) ok = 0;');
     }
     const setHold=(one,two)=>`${main}HLD = ${one};`+(link?` ${aux}HLD = ${two};`:'');
     code.push(`${link?'else ':''}if (count == 0) { ${setHold(zero,full)} }`,`else if (count == ${ticks}U) { ${setHold(full,zero)} }`);
     if(link&&dly)code.push(`else if (count <= ${dly}U) ok = 0;`,`else if (count >= ${ticks-dly}U) ok = 0;`);
     code.push('else','{');
     const lines=[];
     compareCode(lines,main+falling,'count');
     if(link)compareCode(lines,aux+rising,'count + '+dly+'U');
     lines.push(setHold(0,0));
     code.push(...lines.map(x=>'    '+x),'}');
   }
   // CCR5/6 are in a separate bank. CCR5X sits between the two 16-bit registers.
   function asyncCompare(code,i){
     if(i<4){
       const at=0x15+2*i;
       code.push(asyncWrite(at,'(uint8_t)(count >> 8)'),asyncWrite(at+1,'(uint8_t)count'));
       return;
     }
     const addr={PWMA:0x40,PWMC:0x60,PWME:0x20}[u]+(i===4?0:3);
     const bank=u!=='PWME';
     if(bank)code.push(`if (!${u}_Wait()) { ok = 0; break; }`,`HS${u}_CFG = 0x13;  // EXTN 选择扩展寄存器`);
     code.push(`ok = ${u}_Write(${q(addr)}, (uint8_t)(count >> 8));`,`if (ok) ok = ${u}_Write(${q(addr+1)}, (uint8_t)count);`);
     if(bank)code.push(`if (${u}_Wait()) HS${u}_CFG = 0x03;`,`else ok = 0;`);
   }
   for(const c of outs){
     const {n,i,pin,route,low,t,permille,mode,sidePin}=c;
     const wires=c.traces.map(x=>x.name+' '+label(x.pin)).join(' / ');
     init.push(`// ${wires}  ${low?'低':'高'}有效  ${permille/10}%`);
     gpio(pin,low);
     if(sidePin)gpio(sidePin,low);
     const code=[];
     if(p.a8)enhanced(c,code);
     else{
       const b=i>>2,shift=2*(i%4),cmp=reg('CCR'+n);
       const pOut=mode!=='n',nOut=mode==='n'||mode==='pair';
       mux[b]|=route<<shift;
       en[b]|=((pOut?1:0)|(nOut?2:0))<<shift;
       const ccer=(pOut?(low?3:1):0)|(nOut?(low?12:4):0);
       cc[i>>1]|=ccer<<((i%2)*4);
       if(extra)write(init,'CCMR'+n+'X',0);
       write(init,'CCMR'+(i+1),0x68);
       init.push(...two(cmp,t));
       if(fast)asyncCompare(code,i);
       else compareCode(code,cmp,'count');
     }
     cases.push(`case ${n}:`,...code.map(l=>'    '+l),'    break;');
   }
   if(p.a8)run.push(run.shift());
   if(!p.a8){
     write(init,'PS',mux[0]);write(init,'CCER1',cc[0]);write(init,'CCER2',cc[1]);
     if(extra){write(init,'PS2',mux[1]);write(init,'CCER3',cc[2]);}
     write(init,'IOAUX',en[0]);
     if(extra){write(init,'IOAUX2',en[1]);write(init,'CCR5X',0);}
     write(init,'CR1',cr);write(init,'EGR',1);write(init,'SR1',0);
     if(fast){
       init.push(`HS${u}_CFG = 0x03;`);
       run.push(asyncWrite(7,'1'),asyncWrite(5,'0'),asyncWrite(0x1d,'0x80'),asyncWrite(0,q(cr|1)));
       stop.push(asyncWrite(0x1d,'0'),asyncWrite(0,q(cr)));
     }else{
       write(run,'EGR',1);write(run,'SR1',0);
       if(irq)write(run,'IER',1);
       write(run,'BKR',0x80);write(run,'CR1',cr|1);
       write(stop,'IER',0);write(stop,'BKR',0);write(stop,'CR1',cr);
     }
     // ENO is part of the PWM register bank. Configure before enabling asynchronous access.
     if(fast){ init.splice(-1,0,assign(reg('ENO'),q(en[0]))); if(extra)init.splice(-1,0,assign(reg('ENO2'),q(en[1]))); }
     else{
       write(run,'ENO',en[0]);write(stop,'ENO',0);
       if(extra){write(run,'ENO2',en[1]);write(stop,'ENO2',0);}
     }
     isr.push(`${u}_SR1 &= 0xFE;`);
   }
   const api=[],body=[],type=fast?'uint8_t':'void';
   const status=fast||(p.a8&&paired),ret=status?'uint8_t':'void';
   function method(name,params,lines,ret='void'){
     const sig=`${ret} ${u}_${name}(${params})`;
     api.push(sig+';');
     body.push(sig+'\n{\n'+lines.map(s=>'    '+s).join('\n')+'\n}');
   }
   function access(lines,status=false,more=[]){return ['uint8_t saved = P_SW2;',...(status?['uint8_t ok = 1;']:[]),'P_SW2 |= 0x80;',...lines,'P_SW2 = saved;',...more,...(status?['return ok;']:[])];}
   method('Init','void',access(init,false,a.ea?[eaLine.trim()]:[]));
   if(helpers.length)body.push(...helpers);
   method('Start','void',access(run,fast),type);
   method('Stop','void',access(stop,fast),type);
   method('SetCompare','uint8_t ch, uint16_t count',access([`if (count > ${ticks}U) count = ${ticks}U;`,'switch (ch)','{',...cases,...(status?['default: ok = 0; break;']:[]),'}'],status),ret);
   method('SetDuty','uint8_t ch, uint16_t permille',['uint16_t count;','if (permille > 1000U) permille = 1000U;',`count = (uint16_t)(((uint32_t)permille * ${ticks}UL + 500UL) / 1000UL);`,(status?'return ':'')+`${u}_SetCompare(ch, count);`],ret);
   if(irq)body.push(g.isr(a,u+'_ISR',vec)+'\n{\n'+(p.a8?[...isr,'// 在此处理归零事件']:access([...isr,'// 在此处理更新事件'])).map(s=>'    '+s).join('\n')+'\n}');
   const demo=`${u}_SetDuty(${outs[0].n}, 250);`,startLine=fast?`if (!${u}_Start()) { while (1) {} }`:`${u}_Start();`;
   const call=`${u}_Init();\n`+(start?'':'// ')+startLine;
   const main=`void main(void)\n{\n    ${call.replaceAll('\n','\n    ')}\n    // ${demo}  // 25%\n    while (1) {}\n}`;
   const code=`// ${u}  ${fast?'HSCLK':'SYSclk'} ${clk(clock)} / ${d} / ${center?'2 / ':''}${ticks} = ${fmt(real)}\n// SetDuty: 0..1000   SetCompare: 0..${ticks}\n`+body.join('\n\n');
   return finish({pins,dead,paired,file:u.toLowerCase(),body:code,api,header:p.m.header,main,call,outs,warn,real,err,ticks,top,d,vec,
     stats:[['实际频率',fmt(real)],['频率误差',(err>0?'+':'')+(+err.toFixed(5))+'%'],['占空比分辨率',ticks+' 级']],
     summary:`${u}  ·  ${center?'中心对齐':'边沿对齐'}  ·  ${p.a8?'PWMCKS':'PSC'} = ${d-1}  ·  ${p.a8?'PWMC':'ARR'} = ${top}`+(paired?' · 死区 '+dead.ns+' ns':''),
     foot:`${demo} 将 CH${outs[0].n} 设为 25%。${!start?'确认接线后调用 '+u+'_Start()。':''}`},a);
 }
function manyPWM(a,p){
   if(a.groups===undefined)return pwm(a,p);
   const units=pwmOptions(p).units,groups=a.groups;
   req(Array.isArray(groups)&&groups.length>0&&groups.length<=units.length,'请至少选中一路 PWM 通道。');
   const used=new Set(),pins=new Map(),warnings=new Set(),parts=[];
   for(const r of groups){
     req(units.includes(r.unit)&&!used.has(r.unit),'请检查控制器选择。');
     used.add(r.unit);
     const choice={...r,target:a.target,tab:'pwm',format:a.format,file:a.file,hz:a.hz,compat:a.compat,ea:groups.length===1&&a.ea,part:'body'};
     let g;
     try{g=pwm(choice,p);}catch(e){throw Error(r.unit+' · '+e.message);}
     for(const [pin,tag] of g.pins){
       req(!pins.has(pin),`${label(pin)} 同时用于 ${pins.get(pin)} 和 ${tag}，请更换引脚组。`);
       pins.set(pin,tag);
     }
     for(const text of g.warn)if(!text.startsWith('总中断由主程序'))warnings.add(text);
     parts.push({...g,unit:r.unit,fast:r.fast,start:r.start,center:r.center});
   }
   const focus=parts.find(r=>r.unit===a.unit)||parts[0];
   const overview=parts.map(({unit,outs,real,fast,center,dead,paired})=>({unit,outs,real,fast,center,dead,paired}));
   if(parts.length===1)return {...focus,overview};
   const hasIrq=groups.some(g=>g.irq);
   const body=parts.map(g=>g.body).join('\n\n');
   const api=parts.flatMap(g=>g.api);
   const lines=parts.map(r=>r.unit+'_Init();');
   if(a.ea)lines.push(eaLine.trim());
   for(const r of parts)lines.push(r.call.split('\n')[1]);
   const call=lines.join('\n'),main='void main(void)\n{\n    '+lines.join('\n    ')+'\n    while (1) {}\n}';
   return finish({body,api,call,main,overview,header:p.m.header,file:'pwm_all',stats:focus.stats,
     real:focus.real,summary:focus.summary+' · 共 '+parts.length+' 组 / '+pins.size+' 个输出脚',
     foot:'已合并 '+parts.map(g=>g.unit).join('、')+'。各组独立初始化和启动。',warn:[...warnings]},
     {...a,kind:hasIrq?'irq':'poll'});
}
 function spi(a,p){
   const oled=!!a.oled;
   if(oled)a={...a,kind:'loop',mode:3,order:'MSB',div:16,fill:255,len:1024,rx:false,ea:true};
   const {kind,route,mode,div,order,cs,csMode,rst,dc,len,rx}=a;
   const dma=kind==='loop'||kind==='once',repeat=kind==='loop',auto=csMode==='hw',no=csMode==='none',soft=!auto&&!no;
   const phase=mode&1,pol=mode>>1;
   req(p.routes[route]&&times[mode]&&[4,8,16].includes(div)&&['MSB','LSB'].includes(order),'请核对 SPI 参数。');
   req(['hw','soft','drain','none'].includes(csMode),'请检查片选方式。');
   req(!auto||(dma&&phase&&p.hw.includes(cs)&&cs),'硬件片选需要 DMA，并使用后沿采样，请选其他片选方式或时序。');
   const [ss,mo,mi,ck]=p.routes[route],clock=a.hz/div,useRx=!dma||rx;
   const used=[[mo,'MOSI'],[ck,'SCK'],...(useRx?[[mi,'MISO']]:[]),...(!phase?[[ss,'本机 SS']]:[]),...(!no?[[cs,'CS']]:[]),...(oled?[[rst,'复位'],[dc,'D/C']]:[])];
   const seen=new Map();
   for(const [pos,which] of used){
     req(p.pins.includes(pos),'当前型号未引出 '+label(pos)+'。');
     req(/^[0-7][0-7]$/.test(pos),'SPI 控制脚请选择可直接按位读写的端口。');
     req(!seen.has(pos),`${label(pos)} 同时分配给 ${seen.get(pos)} 和 ${which}，请更换其中一个引脚。`);
     seen.set(pos,which);
   }
   const ctl=hex(0x50|(phase?128:0)|(order==='LSB'?32:0)|(mode<<2)|[4,8,16].indexOf(div));
   const csLow=no?'':`P${cs} = 0;`,csHigh=no?'':`P${cs} = 1;`;
   const b=basic({...a,irq:kind==='irq',route:1,cs:no?'manual':'20'},g.isr);
   b.file=oled?'userlib_oled':'spi';
   b.warn=[];b.wires=used;
   if(!phase)b.warn.push('本机 SS '+label(ss)+' 需保持高电平，片选请接另一根线。');
   if(csMode==='drain')b.warn.push('开漏片选需外接上拉电阻。');
   if(seen.has('54'))b.warn.push('P5.4 可能与复位功能共用，请先确认芯片选项。');
   if(route===3)b.warn.push('使用 P3 组时请核对上电状态及下载接口。');
   if(clock>10000000)b.warn.push('请核对设备允许的最高时钟和接线条件。');
   if(dma)req(Number.isInteger(len)&&len>=1&&len<=(rx?2048:4096),'请设置 1～'+(rx?2048:4096)+' 字节的传输长度。');
   const chunk=p.a8?256:65535,blocks=Math.ceil(len/chunk);
   if(auto&&blocks>1&&!oled)b.warn.push('硬件片选在每个分段间释放。需要整帧保持选中时请改用 GPIO 片选。');
   const modeMasks={};
   let init=['uint8_t oldSW = P_SW2;','IE2 &= 0xFD;  // 暂停普通 SPI 中断','SPCTL = 0;'];
   for(const [pos,which] of used){
     const bit=1<<Number(pos[1]),m=modeMasks[pos[0]]??={all:0,m0:0,m1:0,ie:0};
     m.all|=bit;
     const pull=which==='本机 SS',input=which==='MISO',od=which==='CS'&&csMode==='drain';
     if(!pull&&!input)m.m0|=bit;
     if(input||od)m.m1|=bit;
     if(pull||input)m.ie|=bit;
     if(!input)init.push(`P${pos} = ${which==='MOSI'||which==='D/C'?0:which==='SCK'?pol:1};  // ${which}`);
   }
   init.push(`P_SW1 = (P_SW1 & 0xF3) | ${hex(route<<2)};`);
   for(const [port,m] of Object.entries(modeMasks))for(const i of [1,0])
      init.push(`P${port}M${i} = (P${port}M${i} & ${hex(255^m.all)}) | ${hex(m['m'+i])};`);
   init.push('P_SW2 |= 0x80;');
   for(const [port,m] of Object.entries(modeMasks))if(m.ie)init.push(`P${port}IE |= ${hex(m.ie)};`);
   if(!p.a8)init.push(`HSSPI_CFG2 &= ${p.large?'0x8F':'0xCF'};`);
   if(p.large)init.push('SPI_CLKDIV = 0;');
   if(dma)init.push('DMA_SPI_CR = 0;','DMA_SPI_STA = 0;',`DMA_SPI_CFG2 = ${hex(auto?(4|p.hw.indexOf(cs)):0)};  // ${auto?'DMA 硬件片选':no?'不控制片选':'软件片选'}`,`DMA_SPI_CFG = ${rx?'0xE0':'0xC0'};  // 允许完成中断`);
   init.push('P_SW2 = oldSW;',`SPCTL = ${ctl};  // ${times[mode]}，${order}，SYSclk / ${div}`,'SPSTAT = 0xC0;');
   if(kind!=='poll')init.push('spiState = 0;');
   if(a.ea)init.push(eaLine.trim());
   const spiInit=`${oled?'static ':''}void SPI_Init(void)\n{\n    ${init.join('\n    ')}\n}`;
   const period=8*(dma?len:1)*1e6/clock;
   const duration=period>=1000?+(period/1000).toFixed(3)+' ms':+period.toFixed(3)+' µs';
   b.stats=[['实际 SCK',clk(clock)],['控制寄存器',ctl],[dma?'每帧移位用时':'每字节移位用时',duration]];
   b.summary=`${modes[kind]} · ${order==='MSB'?'高位':'低位'}先行 · `+(dma?`${len} 字节 / 帧 · 中断 49`:`CPOL ${pol} · CPHA ${phase}`);
   if(!dma){
     b.body=b.body.replace(/void SPI_Init\(void\)[\s\S]*?\n\}/,()=>spiInit)
       .replaceAll('P20 = ',`P${cs} = `);
     b.main=withoutEA(b.main);
     b.call=kind==='irq'?'SPI_Init(); SPI_Start(tx, rx, n);':'SPI_Init(); SPI_Transfer(tx, rx, n);';
     b.foot='tx 或 rx 可传 0，分别表示只读或只写。'+(kind==='irq'?'异步收发期间缓冲须保持有效。':'轮询超时返回 0。');
     return finish(b,a);
   }
   b.len=len;b.blocks=blocks;
   const tx=oled?'GRAM':'SPI_Tx';
   b.globals=[`// ${oled?'OLED12864 · 8 页 × 128 列':'SPI · '+len+' 字节 / 帧'}，缓冲区位于 XRAM`,
     `${oled?'static ':''}volatile uint8_t xdata ${tx}[${len}];`,
     ...(rx?[`volatile uint8_t xdata SPI_Rx[${len}];`]:[]),
     'static volatile uint8_t spiState, spiStop;',
     'static uint8_t spiSW, spiFlags;',
     'static volatile uint16_t spiOffset, spiAddr, spiChunk;'].join('\n');
   b.api=[`extern volatile uint8_t xdata SPI_Tx[${len}];`,...(rx?[`extern volatile uint8_t xdata SPI_Rx[${len}];`]:[]),
   'void SPI_Init(void);','uint8_t SPI_DMAStart(void);','uint8_t SPI_Status(void);',...(repeat?['void SPI_RequestStop(void);']:[])];
   const program=`static void SPI_LoadBlock(void)
{
    spiChunk = ${len}U - spiOffset;${blocks>1?'\n    if (spiChunk > 256U) spiChunk = 256U;':''}
    DMA_SPI_CR = 0x81;
    DMA_SPI_STA = 0;
    ${!p.a8?'DMA_SPI_AMTH = (uint8_t)((spiChunk - 1) >> 8);\n    ':''}DMA_SPI_AMT = (uint8_t)(spiChunk - 1);
    spiAddr = (uint16_t)&${tx}[0] + spiOffset;
    DMA_SPI_TXAH = (uint8_t)(spiAddr >> 8);
    DMA_SPI_TXAL = (uint8_t)spiAddr;${rx?`
    spiAddr = (uint16_t)&SPI_Rx[0] + spiOffset;
    DMA_SPI_RXAH = (uint8_t)(spiAddr >> 8);
    DMA_SPI_RXAL = (uint8_t)spiAddr;`:''}
    DMA_SPI_CR = 0xC0;
}

${oled?'static ':''}uint8_t SPI_DMAStart(void)
{
    uint8_t oldSW;
    if (spiState == 1 || !(SPCTL & 0x10)) return 0;
    spiState = 1; spiStop = 0; spiOffset = 0;
    oldSW = P_SW2; P_SW2 |= 0x80;${soft?'\n    '+csLow:''}
    SPI_LoadBlock();
    P_SW2 = oldSW;
    return 1;
}

uint8_t ${oled?'USER_OLED_Status':'SPI_Status'}(void)
{
    return spiState;  // 0 空闲，1 传输，2 整帧停止，3 错误
}
${repeat?`
void ${oled?'USER_OLED_RequestStop':'SPI_RequestStop'}(void)
{
    spiStop = 1;  // 完整发完当前帧
}
`:''}
${g.isr(a,'SPI_DMA_ISR',49)}
{
    spiSW = P_SW2; P_SW2 |= 0x80;
    spiFlags = DMA_SPI_STA;
    DMA_SPI_STA = 0;
    if ((spiFlags & 6) || !(SPCTL & 0x10))
    {
        DMA_SPI_CR = 0;${soft?' '+csHigh:''}
        spiState = 3;
    }
    else if (spiState == 1 && (spiFlags & 1))
    {
        spiOffset += spiChunk;
        if (spiOffset < ${len}U)
            SPI_LoadBlock();
        else
        {${soft?'\n            '+csHigh:''}${repeat?`
            if (!spiStop)
            {
                spiOffset = 0;${soft?'\n                '+csLow:''}
                SPI_LoadBlock();
            }
            else`:''}
            {
                DMA_SPI_CR = 0;
                spiState = 2;
            }
        }
    }
    P_SW2 = spiSW;
}`;
   const shared=program.match(/static void SPI_LoadBlock\(void\)\n\{\n([\s\S]*?)\n\}/)[1];
   b.body=spiInit+'\n\n'+program.replace('    SPI_LoadBlock();','    // 首块直接装载，后续块由中断独立处理。\n'+shared);
   b.main=`void main(void)
{
    uint16_t i;
    SPI_Init();
    for (i = 0; i < ${len}U; ++i)
        SPI_Tx[i] = (uint8_t)i;
    SPI_DMAStart();
    while (1) { }
}`;
   b.call='SPI_Init(); SPI_DMAStart();';
   b.foot='先填充 SPI_Tx，再提交。'+(repeat?'调用 SPI_RequestStop() 在帧末停止。':'状态 2 表示完成。')+(rx?'收到的数据写入 SPI_Rx。':'');
   if(rx&&repeat)b.warn.push('循环收发会覆盖上帧。请在帧末停止后读取稳定数据。');
   if(oled)oledModule(b,a,csLow,csHigh);
   return finish(b,a);
 }
function oledModule(b,a,lo,hi){
 const {rst,dc}=a;
 const ctrl=[0x8d,0x10,0xae,0x40,0,0x81,0xff,0xc0,0xa0,0xa6,0xa8,0x3f,0xd3,0,0xd5,0xf0,0xd9,0xf1,0xda,0x12,0xdb,0x40,0x20,0,0x21,0,127,0x22,0,7,0xa4,0x8d,0x14];
 const array=(data,n)=>Array.from({length:Math.ceil(data.length/n)},(_,i)=>'    '+data.slice(i*n,(i+1)*n).map(hex).join(', ')).join(',\n');
 b.api=['// OLED12864 · 四线 SPI · 6×8 字符，行号 0～7，字符列 0～20',
 'uint8_t USER_OLED_Init(void);','void USER_OLED_CleanScreen(void);','void USER_OLED_CleanRow(uint8_t row);','void USER_OLED_putString(uint8_t row, uint8_t column, const uint8_t *str, uint8_t length);','void USER_OLED_SetPoint(uint8_t x, uint8_t y);','void USER_OLED_ResetPoint(uint8_t x, uint8_t y);','void USER_OLED_DrawBar(uint8_t row, uint8_t percent);','void USER_OLED_RequestStop(void);','uint8_t USER_OLED_Status(void);'];
 b.globals=`// 取自 userlib_oled 的屏幕指令、6×8 字模和显存接口，已改为独立模块。
${b.globals}
static uint8_t code oledSetup[${ctrl.length}] = {
${array(ctrl,8)}
};`;
 b.body+=`

static void OLED_Wait(uint16_t ms)
{
    uint8_t block;
    volatile uint16_t count;
    while (ms--)
        for (block = 0; block < ${Math.ceil(a.hz/1e6)}; ++block)
            for (count = 0; count < 1000; ++count) { }
}

static uint8_t OLED_Command(uint8_t value)
{
    uint16_t budget = 65535U;${lo?'\n    '+lo:''}
    SPDAT = value;
    while (!(SPSTAT & 0xC0) && budget) --budget;${hi?'\n    '+hi:''}
    if (!budget || (SPSTAT & 0x40))
    {
        SPSTAT = 0xC0;
        spiState = 3;
        return 0;
    }
    SPSTAT = 0xC0;
    return 1;
}

void USER_OLED_CleanScreen(void)
{
    uint16_t i;
    for (i = 0; i < 1024; ++i) GRAM[i] = 0;
}

uint8_t USER_OLED_Init(void)
{
    uint8_t i;
    if (spiState == 1) return 0;
    SPI_Init();
    P${rst} = 1; OLED_Wait(10);
    P${rst} = 0; OLED_Wait(10);
    P${rst} = 1; OLED_Wait(200);
    P${dc} = 0;  // D/C 低电平，发送初始化命令
    for (i = 0; i < ${ctrl.length}; ++i)
        if (!OLED_Command(oledSetup[i])) return 0;
    OLED_Wait(10);
    USER_OLED_CleanScreen();
    if (!OLED_Command(0xAF)) return 0;
    OLED_Wait(10);
    P${dc} = 1;  // D/C 高电平，自动循环发送显存
    return SPI_DMAStart();
}

void USER_OLED_CleanRow(uint8_t row)
{
    uint16_t pos;
    uint8_t i;
    if (row >= 8) return;
    pos = (uint16_t)row << 7;
    for (i = 0; i < 128; ++i) GRAM[pos++] = 0;
}

void USER_OLED_SetPoint(uint8_t x, uint8_t y)
{
    if (x < 128 && y < 64)
        GRAM[((uint16_t)(y >> 3) << 7) + x] |= 1U << (y & 7);
}

void USER_OLED_ResetPoint(uint8_t x, uint8_t y)
{
    if (x < 128 && y < 64)
        GRAM[((uint16_t)(y >> 3) << 7) + x] &= ~(1U << (y & 7));
}

void USER_OLED_DrawBar(uint8_t row, uint8_t percent)
{
    uint16_t base;
    uint8_t i, width;
    if (row >= 8) return;
    if (percent > 100) percent = 100;
    base = (uint16_t)row << 7;
    width = ((uint16_t)percent * 128U) / 100U;
    for (i = 0; i < 128; ++i) GRAM[base + i] = i < width ? 0x7E : 0;
}

static uint8_t code oledFont[570] = {
${array(font,12)}
};

void USER_OLED_putString(uint8_t row, uint8_t column, const uint8_t *str, uint8_t length)
{
    uint16_t pos, index;
    uint8_t c, i;
    if (!str || row >= 8 || column > 20) return;
    pos = ((uint16_t)row << 7) + column * 6;
    while (length && column < 21 && *str)
    {
        c = *str++;
        if (c < 32 || c > 126) c = 63;
        index = (uint16_t)(c - 32) * 6;
        for (i = 0; i < 6; ++i) GRAM[pos++] = oledFont[index++];
        ++column; --length;
    }
}`;
 b.call='USER_OLED_Init();';
 b.main=`void main(void)
{
    if (USER_OLED_Init())
    {
        USER_OLED_putString(2, 4, (const uint8_t *)"STC OLED12864", 13);
        USER_OLED_DrawBar(5, 75);
    }
    while (1) { }
}`;
 b.stats[1]=['显存占用','1,024 B'];
 b.summary='OLED12864 · 仅发送 · '+(b.blocks===4?'4 × 256 B':'1 × 1024 B')+' · DMA 中断 49';
 b.foot='已整合 OLED 库的初始化、清屏、6×8 字符、画点和进度条。修改显存后自动刷新，USER_OLED_RequestStop() 在帧末停止。';
}
 function generate(a){
   const p=plan(a.target);
   req(targets.includes(a.target),'请先打开有效的 STC 工程。');
   if(a.tab!=='spi'&&a.tab!=='adc'&&a.tab!=='pwm'){
     const r=g.generate(a);
     if(a.tab==='timer'||a.tab==='uart'){
       const root=a.tab==='timer'?'Timer'+a.timer.id:'UART'+a.uart.id;
       const active=a.tab==='timer'?a.timer.irq:a.uart.irq;
       if(a.ea===false)r.code=withoutEA(r.code);
       if(a.ea&&!active)r.code=initAdd(r.code,root,eaLine);
       if(active&&a.ea===false)r.warn.unshift('请由主程序统一开启总中断 EA。');
     }
     return r;
   }
   req(Number.isInteger(a.hz)&&a.hz>=1e6&&a.hz<=100e6,'请输入 1～100 MHz 的实际系统时钟。');
   req(['module','snippet','example'].includes(a.format)&&['c','h'].includes(a.file),'请检查输出方式。');
   req(Object.hasOwn(modes,a.kind),'请选择工作方式。');
   return a.tab==='pwm'?manyPWM(a,p):a.tab==='adc'?adc(a,p):spi(a,p);
 }
 return {pwmOptions,pwmCalc,generate,times,modes,plan,label,targets};
}
module.exports=components;
