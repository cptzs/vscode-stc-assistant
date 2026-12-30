'use strict';
// Shared, pure calculations. The webview and the extension re-generate the same text.
function factory(compat){
  const chips={
    STC8A8K64D4:{header:'STC8A8K64D4.H',ports:[255,255,255,255,31,63,255,255],is51:true},
    STC32F12K54:{header:'STC32G.H',ports:[255,251,255,255,255,31]},
    STC32G12K128:{header:'STC32G.H',ports:[255,251,255,255,255,31,255,255]},
    STC32G144K246:{header:'STC32G144K246.H',ports:[255,255,255,255,255,31,255,255,255,255,255,255],extended:true}
  };
  const timers=[0,1,2,3,4],extended=[...timers,5,6,7,8,9,10,11,17,18];
  const vectors={0:1,1:3,2:12,3:19,4:20,5:96,6:96,7:97,8:97,9:98,10:98,11:67,17:99,18:99};
  const modes=['准双向','推挽输出','高阻输入','开漏输出'];
  const portName=p=>'P'+p.toString(16).toUpperCase();
  const pinName=(p,b)=>portName(p)+'.'+b;
  const hex=x=>'0x'+x.toString(16).toUpperCase().padStart(2,'0');
  function check(ok,str){if(!ok)throw Error(str);}
  function isr(a,name,vector){
    return 'void '+name+'(void) '+(a.compat===false?'interrupt '+vector:'INTERRUPT('+vector+')');
  }
  function includeName(name){return name===compat.file?'"'+name+'"':'<'+name+'>';}
  function dependencies(a,head,hasIsr){
    check(a.compat===undefined||typeof a.compat==='boolean','兼容宏选项必须是布尔值。');
    const headers=[head,'stdint.h'];
    if(a.tab==='delay')headers.push('intrins.h');
    if(hasIsr&&a.compat!==false)headers.push(compat.file);
    const required=headers.map(h=>'#include '+includeName(h));
    return {headers,required,hasIsr};
  }
  function profile(t){
    check(typeof t==='string'&&Object.hasOwn(chips,t),'请选择支持的型号。');
    const m=chips[t];
    return {...m,timers:m.extended?extended:timers,core:m.is51?'MCS-51':'MCS-251'};
  }
  function range(n,low,high,msg){check(Number.isFinite(n)&&n>=low&&n<=high,msg);return n;}
  const fmt=n=>String(+n.toPrecision(9));
  const seconds=n=>n>=1?fmt(n)+' s':n>=0.001?fmt(n*1000)+' ms':n>=0.000001?fmt(n*1e6)+' µs':fmt(n*1e9)+' ns';
  const freq=n=>n>=1e6?fmt(n/1e6)+' MHz':n>=1000?fmt(n/1000)+' kHz':fmt(n)+' Hz';
  const pct=e=>(e>1e-10?'+':'')+Number(e.toFixed(6))+'%';
  function period(amount,unit,timer){
    range(amount,1e-9,1e10,'请输入大于零的时长或频率。');
    const input=unit==='hz'||unit==='khz';
    check(timer&&input||['us','ms','s'].includes(unit),'请选择正确的时间单位。');
    const sec=input?1/(amount*(unit==='hz'?1:1000)):amount/({us:1e6,ms:1e3,s:1}[unit]);
    return range(sec,1e-10,60,'单次时长须在 0 到 60 秒之间，请检查数值和单位。');
  }
  // Auto mode optimizes the period error, then the timer resolution.
  function timing(hz,sec,mode,clock,ps,allowSplit){
    const max=mode==='auto8'?256:65536;
    check([0,1,12].includes(clock),'请选择 1T、12T 或自动。');
    check(Number.isInteger(ps)&&ps>=0&&ps<=256,'预分频系数须为 1～256 的整数。');
    const clocks=clock?[clock]:[1,12],cycles=hz*sec;
    const shortest=clocks[0]*(ps||1),longest=clocks.at(-1)*(ps||256)*max;
    check(cycles>=shortest-1e-8,'周期太短，当前最短为 '+seconds(shortest/hz)+'。请减小分频或降低目标频率。');
    const min=Math.max(1,Math.ceil(cycles/longest-1e-10));
    check(min===1||allowSplit&&min<=65535,'单次最大周期为 '+seconds(longest/hz)+'。请增大分频、缩短周期或启用中断分段。');
    let best;
    const end=min===1?1:Math.min(min+128,65535);
    for(let times=min;times<=end;times++){
      for(const clk of clocks)for(let p=ps||1;p<=(ps||256);p++){
        const divider=clk*p;
        const count=Math.round(cycles/(times*divider));
        if(count<1||count>max)continue;
        const ticks=count*divider*times,diff=Math.abs(ticks-cycles);
        if(!best||diff<best.diff-1e-8||Math.abs(diff-best.diff)<1e-8&&(times<best.times||times===best.times&&count>best.count))
          best={clk,p,count,times,divider,diff,ticks,load:max-count,actual:ticks/hz};
      }
      if(best?.diff<1e-8)break;
    }
    check(best,'当前分频组合无法产生此周期。');
    return best;
  }
  // The UART and timer panels share the physical timer configuration.
  function timerRegisters(c,t,r,{xfrOpen=false,localParts=false}={}){
    const {id:n,mode}=t,{clk,p,load,times}=r,hasPS=!(c.is51&&n<2);
    const high=hex(mode==='auto8'?load:load>>8),low=hex(load&255);
    const pair=n>=5&&n!==11;
    const odd=n%2===1,other=odd?n+1:n-1,group='T'+Math.max(n,other)+'T'+Math.min(n,other);
    const cfg=group+'CFG',ctrl=group+'M',shift=odd?0:4,irqBit=1<<shift,flag=8<<shift;
    const single=clk===1,ev='T'+n;
    const psReg=n===11?'T11PS':'TM'+n+'PS';
    const irqMask=[0,0,4,32,64][n];
    const lines=[],put=(s,desc)=>lines.push('    '+s+';'+(desc?'  // '+desc:''));
    const modify=(reg,mask,val,desc)=>put(reg+(val?' |= '+hex(mask):' &= '+hex(255^mask)),desc);
    const set=(reg,num,desc)=>put(reg+' = '+num,desc);
    const tiny=c.is51&&hasPS&&!xfrOpen;
    if(tiny)put('uint8_t savedSwitch = P_SW2');
    if(hasPS&&!xfrOpen)modify('P_SW2',128,true,'允许访问扩展寄存器');
    if(n<2){
      set('ET'+n,0,'配置期间关闭本路中断');set('TR'+n,0,'停止计数');
      modify('AUXR',n===0?128:64,single,clk+'T');
      modify('TMOD',n===0?15:240,false,'内部时钟，清除本路模式位');
      if(mode!=='auto16')modify('TMOD',(mode==='auto8'?2:1)<<(n*4),true,mode==='auto8'?'8 位自动重装':'16 位手动重装');
    }else if(n===2){
      modify('IE2',irqMask,false);modify('AUXR',28,false,'停止 T2，内部时钟，12T');
      if(single)modify('AUXR',4,true,'1T');
    }else if(n===11){
      set('T11CR',hex((single?16:0)|(t.out?32:0)),'停止 T11，选择 SYSclk，'+clk+'T');
    }else{
      if(pair)modify(cfg,flag|irqBit,false,'关闭本路中断并清除溢出标志');
      else modify('IE2',irqMask,false);
      modify(ctrl,15<<shift,false,'停止本路并保留另一路配置');
      const opt=((single?2:0)|(t.out?1:0))<<shift;
      if(opt)modify(ctrl,opt,true,clk+'T'+(t.out?'，开启时钟输出':''));
    }
    if(n<=2)modify('INTCLKO',1<<n,t.out,(t.out?'开启':'关闭')+'时钟输出');
    if(hasPS)set(psReg,hex(p-1),'预分频 ÷'+p);
    const tl=n<2?'TL'+n:ev+'L',th=n<2?'TH'+n:ev+'H';
    set(tl,low,'计数初值低字节');
    set(th,high,mode==='auto8'?'8 位重装值':'计数初值高字节');
    if(tiny)set('P_SW2','savedSwitch','恢复扩展寄存器访问设置');
    if(n<2)set('TF'+n,0,'清除溢出标志');
    else if(n<=4)modify('AUXINTIF',1<<(n-2),false,'清除溢出标志');
    if(times>1&&!localParts)set('timer'+n+'Parts',0);
    if(t.irq){
      if(n<2)set('ET'+n,1,'允许本路中断');
      else if(n<=4)modify('IE2',irqMask,true,'允许本路中断');
      else if(n===11)modify('T11CR',2,true,'允许 T11 中断');
      else modify(cfg,irqBit,true,'允许本路中断');
      set('EA',1,'开启总中断');
    }
    if(t.start){
      if(n<2)set('TR'+n,1,'启动定时器');
      else if(n===2)modify('AUXR',16,true,'启动 T2');
      else if(n===11)modify('T11CR',128,true,'启动 T11');
      else modify(ctrl,8<<shift,true,'启动 '+ev);
    }
    return {lines,high,low,pair,other,cfg,flag,tl,th,ev};
  }
  function timer(c,a,snippet){
    const {hz}=a,t=a.timer,n=t.id,mode=t.mode;
    check(c.timers.includes(n),'此型号没有该定时器。');
    check(mode==='auto16'||n<2&&['auto8','manual'].includes(mode),'此定时器不支持所选工作模式。');
    for(const key of ['irq','start','split','out'])check(typeof t[key]==='boolean','定时器设置无效。');
    check(mode!=='manual'||t.irq,'手动重装需要中断来恢复计数初值。');
    const hasPS=!(c.is51&&n<2);
    check(hasPS||t.ps===1||t.ps===0,'此定时器没有独立的预分频寄存器。');
    const sec=period(t.value,t.unit,true);
    const r=timing(hz,sec,mode,t.clock,hasPS?t.ps:1,t.irq&&t.split);
    const {clk,p,load,count,times,divider,actual}=r;
    const rel=(t.unit==='hz'||t.unit==='khz'?sec/actual-1:actual/sec-1)*100;
    const name='Timer'+n,vector=vectors[n],warn=[];
    const {lines,high,low,pair,other,cfg,flag,tl,th,ev}=timerRegisters(c,t,r,{localParts:snippet});
    const split='timer'+n+'Parts';
    const code=['// SYSclk '+freq(hz)+'，每次溢出 '+seconds(actual/times)+'，'+count+' 次计数'];
    if(times>1&&!snippet)code.push('static volatile uint16_t '+split+';  // 累计 '+times+' 次溢出');
    code.push('void '+name+'_Init(void)','{',...lines,'}');
    if(t.irq){
      code.push('',isr(a,name+'_Isr',vector),'{');
      if(times>1&&snippet)code.push('    static uint16_t '+split+' = 0;  // 累计 '+times+' 次溢出');
      if(pair)code.push('    // T'+n+' 和 T'+other+' 共用此向量，另一路启用时须合并处理。','    if (('+cfg+' & '+hex(flag)+') == 0) return;','    '+cfg+' &= '+hex(255^flag)+';  // 本路标志写 0 清除');
      if(mode==='manual')code.push('    '+tl+' = '+low+';','    '+th+' = '+high+';');
      if(times>1)code.push('    if (++'+split+' < '+times+'U) return;','    '+split+' = 0;');
      code.push('    // 在这里处理约每 '+seconds(actual)+' 执行一次的任务','}');
    }
    if(times>1)warn.push('每 '+seconds(actual/times)+' 中断一次，累计 '+times+' 次后处理任务。');
    if(t.out)warn.push('时钟输出为 '+freq(times/(actual*2))+'，每次溢出翻转。请核对复用引脚。');
    if(mode==='manual')warn.push('手动重装的实际周期还包含中断响应与重装耗时。');
    if(n===2)warn.push('使用串口时请确认 T2 未被占作波特率发生器。');
    if(!t.start)warn.push('初始化后保持停止，需要自行启动 '+ev+'。');
    if(pair&&t.irq)warn.push('T'+n+' 与 T'+other+' 共享中断 '+vector+'，同一工程只定义一个处理函数。');
    if(t.irq&&r.ticks/times<120)warn.push('中断间隔较短，请评估中断处理开销。');
    if(Math.abs(rel)>0.1)warn.push('量化误差超过 0.1%，可调整主频、周期或分频。');
    return {body:code,base:name,prototypes:['void '+name+'_Init(void);'],call:name+'_Init();',stats:[['计算周期',seconds(actual)],['计算频率',freq(1/actual)],['相对误差',pct(rel)]],
      summary:clk+'T  ×  '+p+' 分频  ·  '+count+' 次计数  ·  初值 '+(mode==='auto8'?low:high+low.slice(2))+(t.irq?'  ·  中断 '+vector:''),
      warn,calc:r};
  }

  function gpio(c,a){
    const table=a.pins;
    check(Array.isArray(table)&&table.length<=96,'引脚设置无效。');
    check(table.length>0,'选择工作模式，再点选一个或多个引脚。');
    const map=new Map(),notes=[],warnings=[],used=new Set();
    let xfr=false;
    for(const x of table){
      const {port,bit,mode,level,pull,input,schmitt,speed,drive}=x;
      check(Number.isInteger(port)&&Number.isInteger(bit)&&bit>=0&&bit<=7&&Boolean(c.ports[port]&(1<<bit)),'引脚不在当前型号的范围内。');
      const id=pinName(port,bit),name=portName(port);
      check(!used.has(id),'请勿重复指定同一个引脚。');used.add(id);
      check([0,1,2,3].includes(mode)&&[-1,0,1].includes(level)&&[input,schmitt,speed,drive].every(k=>[-1,0,1].includes(k)),'引脚模式或电气参数无效。');
      check(mode!==2||level===-1,'高阻输入不设置输出电平。');
      check([-1,0,1,2].includes(pull)&&!(c.is51&&pull===2),'此型号不支持该上下拉选项。');
      if(!map.has(port))map.set(port,new Map());
      const regs=map.get(port);
      function field(reg,value,ext=true){
        if(value===-1)return;
        if(ext||port>=8)xfr=true;
        if(!regs.has(reg))regs.set(reg,[0,0]);
        regs.get(reg)[value]|=1<<bit;
      }
      field(name+(port>=8?'OUT':''),level,false);
      if(pull!==-1){
        field(name+'PU',Number(pull===1));
        if(!c.is51)field(name+'PD',Number(pull===2));
      }
      field(name+'IE',input);
      field(name+'NCS',schmitt<0?-1:1-schmitt);
      field(name+'SR',speed);
      field(name+'DR',drive);
      field(name+'M1',mode>>1,false);
      field(name+'M0',mode&1,false);
      const tag=[modes[mode],level<0?'':level?'初值高':'初值低',pull===-1?'':['关闭上下拉','内部上拉','内部下拉'][pull]];
      if(input!==-1)tag.push(input?'允许数字输入':'禁止数字输入');
      if(schmitt!==-1)tag.push(schmitt?'施密特开':'施密特关');
      if(speed!==-1)tag.push(speed?'慢速':'快速');
      if(drive!==-1)tag.push(drive?'普通驱动':'增强驱动');
      notes.push([id,tag.filter(Boolean).join('，')]);
    }
    if(c.extended){
      for(const [u,v] of [['P1.2','P5.4'],['P1.3','P1.7']]){
        check(!(used.has(u)&&used.has(v)),u+' 与 '+v+' 共用一个管脚，请只设置其中一个。');
        if(used.has(u)||used.has(v))warnings.push(u+' 与 '+v+' 共用管脚，请核对封装和复用设置。');
      }
    }
    if(used.has('P5.4'))warnings.push('P5.4 可能用作复位脚，请核对复位功能。');
    if(used.has('P3.0')||used.has('P3.1'))warnings.push('P3.0 / P3.1 可能被下载或调试接口占用。');
    if(table.some(p=>p.mode===3&&p.pull!==1))warnings.push('开漏输出需要合适的上拉电阻。');
    if(table.some(p=>p.mode===2&&p.input===0))warnings.push('已关闭部分高阻引脚的数字输入，不适合直接读按键。');
    const body=['void GPIO_Init(void)','{'];
    if(xfr){
      if(c.is51)body.push('    uint8_t savedSwitch = P_SW2;');
      body.push('    P_SW2 |= 0x80;  // 允许访问扩展寄存器');
    }
    const ordered=[...map.keys()].sort((x,y)=>x-y);
    for(const p of ordered){
      const regs=map.get(p),name=portName(p),desc=new Map();
      for(const [pin,label] of notes.filter(([id])=>id.startsWith(name+'.')).sort()){
        if(!desc.has(label))desc.set(label,[]);
        desc.get(label).push(pin);
      }
      if(body.length>2)body.push('');
      for(const [descText,pins] of desc)body.push('    // '+pins.join('、')+'  '+descText);
      const order=[p>=8?'OUT':'','PU','PD','IE','NCS','SR','DR','M1','M0'];
      for(const suffix of order){
        const reg=name+suffix;
        if(!regs.has(reg))continue;
        const [clear,set]=regs.get(reg);
        if((clear|set)===255)body.push('    '+reg+' = '+hex(set)+';');
        else{
          if(clear)body.push('    '+reg+' &= '+hex(255^clear)+';');
          if(set)body.push('    '+reg+' |= '+hex(set)+';');
        }
      }
    }
    if(xfr&&c.is51)body.push('    P_SW2 = savedSwitch;');
    body.push('}');
    return {body,base:'GPIO',prototypes:['void GPIO_Init(void);'],call:'GPIO_Init();',stats:[['已选引脚',used.size+' 个'],['涉及端口',map.size+' 组'],['工作模式',new Set(table.map(v=>v.mode)).size+' 种']],
      summary:'仅修改已选引脚  ·  '+ordered.map(portName).join('、'),warn:warnings};
  }
  // CLI 0.93: 51 MOV A,direct / DEC A / MOV direct,A / JNZ.
  // 251 source mode: DEC Rm,#1 / CMP Rm,#0 / JNE. No wait states.
  // A loop initializes once (+1), and the final branch costs two cycles less.
  function loops(want,base){
    let left=want-6,spent=6;
    check(left>=1,'时长短于一次函数调用和一个 NOP 的估算时间，请增大时长。');
    const blocks=[];
    // Search small constant-sized loops first. Keep long delays compact by nesting.
    while(left>=base){
      let best={cost:0},depth=1,top=(base+1)*255-1;
      while(top<left&&depth<4){top=255*(base+top)-1;depth++;}
      const add=(inner,counts,nop)=>{
        const n=Math.min(255,Math.floor((left+1)/(inner+base)));
        if(n<1)return;
        const cost=n*(inner+base)-1;
        if(cost>best.cost)best={cost,counts:[n,...counts],nop};
      };
      for(let nop=1;nop<=3&&best.cost<left;nop++){
        const inner=nop+base;
        if(depth===1)add(nop,[],nop);
        if(depth===2)for(let j=255;j>=2&&best.cost<left;j--)add(j*inner-1,[j],nop);
        if(depth>=3){
          const k=depth===4?255:1;
          const total=depth===4?k*inner-1:nop;
          for(let i=255;i>=2&&best.cost<left;i--){
            const unit=i*(total+base)-1+base;
            const start=Math.min(255,Math.floor((left+1)/unit));
            const end=Math.max(2,Math.floor(left/(255*unit))-1);
            for(let j=start;j>=end&&best.cost<left;j--)
              add(j*unit-1,depth===4?[j,i,k]:[j,i],nop);
          }
        }
      }
      if(!best.cost)break;
      blocks.push(best);spent+=best.cost;left-=best.cost;
    }
    check(left<=32,'当前时长无法用紧凑的循环生成，请缩短时长。');
    return {blocks,tail:left,cycles:spent+left};
  }
  function delay(c,a){
    const {hz,delay:d}=a,sec=period(d.value,d.unit,false);
    const factor=range(d.factor,0.1,10,'校正系数需在 0.1～10 之间。');
    const target=Math.round(hz*sec*factor);
    check(target<=6000000000,'校正后的等待时间过长，请拆分为多次调用。');
    const r=loops(target,c.is51?6:5);
    const depth=Math.max(0,...r.blocks.map(b=>b.counts.length));
    const names=['i','j','k','m'];
    const name='Delay_'+fmt(d.value).replace('.','_').replace('e-','em').replace('+','')+d.unit;
    const body=['// '+c.core+'，SYSclk '+freq(hz)+'，目标 '+seconds(sec)+'，软件循环估算','// STC251-CLI 0.93，校正系数 '+fmt(factor)+'，不占用硬件定时器','void '+name+'(void)','{'];
    if(depth)body.push('    uint8_t '+names.slice(0,depth).join(', ')+';','');
    const push=(n,line)=>body.push('    '.repeat(n+1)+line);
    for(const b of r.blocks){
      const n=b.counts.length;
      b.counts.forEach((count,i)=>{push(i,names[i]+' = '+count+';');push(i,'do');push(i,'{');});
      for(let i=0;i<b.nop;i++)push(n,'_nop_();');
      for(let i=n-1;i>=0;i--)push(i,'} while (--'+names[i]+');');
    }
    for(let i=0;i<r.tail;i++)push(0,'_nop_();');
    body.push('}');
    const warn=['软件忙等会占用 CPU。按 CLI 0.93 典型指令估算，实际时长受优化、等待状态和中断影响。'];
    if(target<50)warn.push('短延时受函数内联影响较大，请用示波器核对。');
    return {body,base:name,prototypes:['void '+name+'(void);'],call:name+'();',stats:[['目标时长',seconds(sec)],['估算时钟数',r.cycles.toLocaleString('en-US')],['嵌套循环',depth?depth+' 层':'仅 NOP']],
      summary:c.core+'  ·  '+freq(hz)+'  ·  '+(factor===1?'未校正':'校正系数 '+fmt(factor))+'  ·  无需定时器',warn,calc:r};
  }
  // Groups follow the pin select bit pattern. Each triple is [port, RX bit, TX bit].
  const uartPins=[
    null, [[3,0,1],[3,6,7],[1,6,7],[4,3,4]],
    [[1,0,1],[4,6,7],[8,4,5],[10,0,1]],
    [[0,0,1],[5,0,1],[8,6,7],[11,6,7]],
    [[0,2,3],[5,2,3],[10,2,3]], // PC.0 / PC.1 are not bonded on G144K246
    [[0,4,5],[4,0,1],[1,4,5],[2,0,1]],
    [[0,6,7],[6,2,3],[3,2,3],[2,6,7]],
    [[5,0,1],[10,4,5],[9,0,1],[1,2,3]],
    [[5,2,3],[10,6,7],[9,2,3],[6,0,1]]
  ];
  const uartVectors=[0,4,8,17,18,102,103,104,105];
  function uartOptions(target,id){
    const c=profile(target),ids=c.extended?[1,2,3,4,5,6,7,8]:[1,2,3,4];
    check(ids.includes(id),'该型号没有所选串口。');
    const routes=c.is51&&id===2?[[1,0,1],[4,0,2]]:uartPins[id];
    const pins=routes.slice(0,id===1||c.extended?4:2).map(([p,r,t],index)=>({
      index,p,r,t,rx:pinName(p,r),tx:pinName(p,t)
    })).filter(o=>(c.ports[o.p]&(1<<o.r))&&(c.ports[o.p]&(1<<o.t)));
    return {ids,pins,vector:uartVectors[id],sources:id===1?[2,1]:id===2?[2]:[id,2]};
  }
  function uartTiming(hz,baud,clock){
    check(Number.isInteger(hz)&&hz>=1000&&hz<=100000000,'请核对系统时钟。');
    check(Number.isInteger(baud)&&baud>=1&&baud<=25000000,'请输入整数波特率，单位为 bps。');
    check([0,1,12].includes(clock),'请选择自动、1T 或 12T。');
    // Minimize the baud rate error (reciprocal), not just the error in ticks.
    let best;
    for(const clk of clock?[clock]:[1,12]){
      const ideal=hz/(4*clk*baud);
      if(ideal<1||ideal>65536)continue;
      for(const count of [Math.floor(ideal),Math.ceil(ideal)]){
        const actual=hz/(4*clk*count),error=100*(actual-baud)/baud;
        if(!best||Math.abs(error)<Math.abs(best.error))
          best={clk,count,load:65536-count,actual,error,p:1,times:1};
      }
    }
    const lo=Math.ceil(hz/(4*(clock||12)*65536)),hi=Math.floor(hz/(4*(clock||1)));
    check(best,'当前时钟与分频可设 '+lo+'～'+hi+' bps。请调整波特率、时钟或改用自动分频。');
    return best;
  }
  function uart(c,a,snippet){
    const u=a.uart;
    check(u&&typeof u==='object','请设置串口参数。');
    const {id:n,pin,source,baud,clock,irq,priority}=u;
    const opts=uartOptions(a.target,n),route=opts.pins.find(q=>q.index===pin);
    check(route,'此型号和串口不支持该引脚组。');
    check(opts.sources.includes(source),'该串口不能使用所选波特率发生器。');
    check(typeof irq==='boolean'&&Number.isInteger(priority)&&priority>=0&&priority<=3,'请核对中断方式和优先级。');
    const calc=uartTiming(a.hz,baud,clock),{load,actual,error,clk,count}=calc;
    const actualText=String(Number(actual.toFixed(3))),errorText=pct(error);
    const reload='0x'+load.toString(16).toUpperCase().padStart(4,'0');
    const name='UART'+n,pre=name+'_',con=n===1?'SCON':'S'+n+'CON',buf=n===1?'SBUF':'S'+n+'BUF';
    const short='S'+n,high=n>=5,usart=!c.is51&&(c.extended||n<=2);
    const reg=short+'INTR',enable=n===2?1:n===3?8:16;
    const body=['// '+name+'  8N1   RX '+route.rx+'   TX '+route.tx+'   SYSclk '+freq(a.hz),
      '// T'+source+'   '+clk+'T   '+reload+'   '+baud+' bps → '+actualText+' bps ('+errorText+')'];
    const vars=['Head','Tail','TxBusy','Overflow'].map(s=>pre+s);
    const [head,tail,busy,overflow]=vars,queue=pre+'Rx';
    if(irq&&!snippet)body.push('static volatile uint8_t xdata '+queue+'[64];',
      'static volatile uint8_t '+head+', '+tail+';',
      'static volatile uint8_t '+busy+', '+overflow+';  // 缓冲满时置溢出标志');
    body.push('','void '+pre+'Init(void)','{');
    const add=(s,note)=>body.push('    '+s+';'+(note?'  // '+note:''));
    const patch=(key,mask,val,note)=>add(key+(val===0?' &= '+hex(255^mask):val===mask?' |= '+hex(val):
      ' = ('+key+' & '+hex(255^mask)+') | '+hex(val)),note);
    if(c.is51)add('uint8_t savedXfr = P_SW2 & 0x80');
    add('P_SW2 |= 0x80','允许访问扩展寄存器');
    if(n===1)add('ES = 0');
    else patch(high?reg:'IE2',high?128:enable,0,'仅关闭本串口中断');
    if(usart)add('USART'+(n===1?'':n)+'CR1 = 0x00','异步串口，低位在前');
    if(n===1)patch('PCON',0x40,0,'SM0 选择工作模式');
    if(n===1)patch('P_SW1',0xC0,pin<<6,'选择 RX / TX');
    else if(n<=4){
      patch('P_SW2',1<<(n-2),(pin&1)<<(n-2),'选择 RX / TX');
      if(c.extended)patch('P_SWX1',1<<(n+3),(pin>>1)<<(n+3),'引脚组高位');
    }else{
      const shift=n<=6?(n-5)*2:(n-7)*2+4;
      patch(n<=6?'P_SWX2':'P_SWX5',3<<shift,pin<<shift,'选择 RX / TX');
    }
    const port=portName(route.p),rx=1<<route.r,tx=1<<route.t;
    patch(port+(route.p>=8?'OUT':''),tx,tx,'TX 空闲为高');
    patch(port+'IE',rx,rx,'允许 RX 数字输入');
    patch(port+'M1',rx|tx,rx,'RX 高阻输入');
    patch(port+'M0',rx|tx,tx,'TX 推挽输出');
    if(n===1)patch('AUXR',1,source===2?1:0,'UART1 使用 T'+source);
    if(n===2&&!c.is51)add('S2CFG = 0x01','UART2 使用 T2，位 0 必须为 1');
    if(n>=3&&c.extended)add(short+'CFG = '+hex(source===2?0:1),'选择 T'+source);
    const mode=n===1||usart?0x50:source===2?0x10:0x50;
    add(con+' = '+hex(mode),'8 位异步，允许接收，清 RI / TI');
    body.push('', '    // T'+source+' 作为波特率发生器，16 位自动重装');
    body.push(...timerRegisters(c,{id:source,mode:'auto16',out:false,irq:false,start:true},calc,{xfrOpen:true}).lines);
    if(c.is51)add('P_SW2 = (P_SW2 & 0x7F) | savedXfr','恢复扩展寄存器访问位');
    if(irq){
      body.push('');
      if(!snippet)add(vars.join(' = ')+' = 0');
      if(high)patch(reg,0x30,priority<<4,'中断优先级 '+priority);
      else{
        const ip=n===1?'IP':n===2?'IP2':'IP3',bit=n===1?16:n===4?2:1;
        patch(ip,bit,priority&1?bit:0,'中断优先级 '+priority);
        patch(ip+'H',bit,priority&2?bit:0);
      }
      if(n===1)add('ES = 1');
      else patch(high?reg:'IE2',high?128:enable,high?128:enable,'允许 '+name+' 中断');
      add('EA = 1','总中断');
    }
    body.push('}');
    const ri=n===1?'RI':'('+con+' & 0x01)',ti=n===1?'TI':'('+con+' & 0x02)';
    const clrR=n===1?'RI = 0;':con+' &= 0xFE;',clrT=n===1?'TI = 0;':con+' &= 0xFD;';
    if(snippet){
      if(irq)body.push('',isr(a,pre+'Isr',opts.vector),'{',
        '    static volatile uint8_t received;  // 最近收到的字节',
        '    if ('+ri+')','    {','        received = '+buf+';',
        '        '+clrR,'        // 在此处理收到的字节 received','    }',
        '    if ('+ti+')','    {','        '+clrT,'        // 在此处理发送完成事件','    }','}');
    }else{
      if(irq){
        body.push('','// 收发共用同一向量，分别处理两个标志。接收队列可用 63 字节。',
          isr(a,pre+'Isr',opts.vector),'{',
          '    if ('+ri+')','    {','        '+clrR,
          '        '+queue+'['+head+'] = '+buf+';  // 写入预留位置，队满时不推进写指针',
          '        if ((('+head+' + 1) & 0x3F) != '+tail+')','        {',
          '            '+head+' = ('+head+' + 1) & 0x3F;','        }','        else','            '+overflow+' = 1;','    }',
          '    if ('+ti+')','    {','        '+clrT,'        '+busy+' = 0;','    }','}');
      }
      body.push('','// 主循环调用，等待接收一个字节。','uint8_t '+pre+'ReadByte(void)','{');
      if(irq)body.push('    uint8_t ch;','    while ('+head+' == '+tail+') { }',
        '    ch = '+queue+'['+tail+'];','    '+tail+' = ('+tail+' + 1) & 0x3F;','    return ch;');
      else body.push('    while (!'+ri+') { }','    '+clrR,'    return '+buf+';');
      body.push('}','','// 主循环调用，勿在中断内等待。','void '+pre+'SendByte(uint8_t ch)','{');
      if(irq)body.push('    while ('+busy+') { }','    '+busy+' = 1;','    '+buf+' = ch;');
      else body.push('    '+clrT,'    '+buf+' = ch;','    while (!'+ti+') { }','    '+clrT);
      body.push('}');
    }
    const warn=[];
    if(Math.abs(error)>2)warn.push('波特率误差超过 2%，建议调整系统时钟或降低波特率后再通信。');
    if(a.hz*10/actual<250)warn.push('每字节可用时钟很少，连续收发可能丢数，请降低速率或实测。');
    if(route.rx==='P3.0')warn.push(c.is51?'与串口 ISP 共用引脚，下载时需释放串口。':'P3.0 / P3.1 也可能用于下载、USB 或 SWD，请核对接线。');
    if(c.extended&&n===7&&pin===3)warn.push('P1.2 / P1.3 与 P5.4 / P1.7 共脚，请核对复位和另一端的输出模式。');
    if(c.extended&&n===1&&pin===2)warn.push('P1.7 与 P1.3 共脚，请避免两个输出同时驱动。');
    if(c.extended&&n===4)warn.push('此型号未引出 PC.0 / PC.1，仅列出前三组。');
    return {body,base:name,prototypes:['void '+pre+'Init(void);','uint8_t '+pre+'ReadByte(void);','void '+pre+'SendByte(uint8_t ch);'],
      call:pre+'Init();',loop:pre+'SendByte('+pre+'ReadByte());  // 原样回显',
      stats:[['重装值',reload],['实际波特率 (bps)',actualText],['相对误差',errorText]],
      summary:'T'+source+'  ·  '+clk+'T  ·  '+count+' 次计数'+(irq?'  ·  中断 '+opts.vector+' / 优先级 '+priority:'  ·  轮询'),
      warn,calc:{...calc,source,vector:opts.vector,rx:route.rx,tx:route.tx}};
  }


  function generate(a){
    const c=profile(a.target);
    check(['timer','gpio','delay','uart'].includes(a.tab),'请选择生成类型。');
    if(a.tab!=='gpio')check(Number.isInteger(a.hz)&&a.hz>=1000&&a.hz<=100000000,'请填写 0.001～100 MHz 的实际系统时钟，最多 6 位小数。');
    const format=a.format??(a.full?'example':'snippet');
    check(['snippet','module','example'].includes(format),'请选择输出方式。');
    const out=({timer,gpio,delay,uart})[a.tab](c,a,format==='snippet');
    const irq=(a.tab==='timer'||a.tab==='uart')&&a[a.tab].irq;
    const {headers,required,hasIsr}=dependencies(a,c.header,irq);
    if(format==='snippet')return {...out,headers,hasIsr,code:out.body.join('\n')+'\n'};
    if(format==='module'){
      const file=a.file??'c';
      check(file==='c'||file==='h','请选择模块源文件或头文件。');
      const base=out.base.toLowerCase(),guard='STC_'+base.toUpperCase()+'_H';
      const include='#include "'+base+'.h"';
      const code=file==='h'
        ?['#ifndef '+guard,'#define '+guard,'','#include <stdint.h>','',...out.prototypes,'','#endif']
        :[...required,include,'',...out.body];
      return {...out,headers,hasIsr,include,filename:base+'.'+file,code:code.join('\n')+'\n'};
    }
    const code=[...required,'',...out.body];
    code.push('','void main(void)','{');
    if(a.tab!=='delay')code.push('    '+out.call);
    code.push('    while (1)','    {');
    if(a.tab==='delay')code.push('        '+out.call);
    if(out.loop)code.push('        '+out.loop);
    code.push('    }','}');
    return {...out,headers,hasIsr,code:code.join('\n')+'\n'};
  }
  return {profile,generate,modes,portName,pinName,timing,loops,uartOptions,uartTiming,isr,dependencies,includeName,compat};
}
module.exports={factory,...factory(require('./stc-compat'))};

