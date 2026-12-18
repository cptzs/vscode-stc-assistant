function basic(a) {
  const targets=['STC8A8K64D4','STC32F12K54','STC32G12K128','STC32G144K246'];
  const k=targets.indexOf(a.target),adc=a.tab==='adc',irq=a.irq;
  const check=(b,s)=>{if(!b)throw new Error(s)};
  check(k!==-1&&(adc||a.tab==='spi')&&typeof irq==='boolean','请检查型号和工作方式。');
  check(Number.isInteger(a.hz)&&a.hz>=1000000&&a.hz<=100000000,'请填写 1～100 MHz 的实际系统时钟。');
  const header=['STC8A8K64D4.H','STC32G.H','STC32G.H','STC32G144K246.H'][k];
  const id=adc?'ADC':'SPI',file='basic_'+id.toLowerCase(),guard='STC_'+file.toUpperCase()+'_H';
  const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(2,'0');
  const pin=s=>'P'+s[0]+'.'+s[1],val=s=>1<<Number(s[1]),bit=s=>'P'+s;
  const pad=n=>String(+n.toFixed(4));
  const metric=n=>n>=1000000?pad(n/1000000)+' MHz':pad(n/1000)+' kHz';
  const time=n=>n>=1000?pad(n/1000)+' ms':pad(n)+' µs';
  const warn=[],api=[],init=[],stats=[],decl=[],code=[],work=[],trace=[],vars=[],wires=[];
  if(k===1)warn.push('F12 沿用 2.14.3 的 STC32G.H 兼容编译配置。引脚以实际封装为准。');
  const emit=(proto,...lines)=>{api.push(proto+';');code.push(proto,'{',...lines.map(s=>'    '+s),'}','')};
  const inputs=[],outputs=[],quasi=[],xreg=[];
  function setup(){
    const ms=new Map;
    for(const [idx,pins] of [inputs,outputs,quasi].entries())for(const pp of pins){
      if(!ms.has(pp[0]))ms.set(pp[0],[0,0,0]);
      ms.get(pp[0])[idx]|=val(pp);
    }
    for(const [p,[ins,outs,up]] of ms){
      check(!(ins&outs)&&!(ins&up)&&!(outs&up),'引脚冲突。');
      if(ins||up)init.push(`P${p}M0 &= ${hex(255^(ins|up))};`);
      if(ins)init.push(`P${p}M1 |= ${hex(ins)};  // 高阻输入`);
      if(outs||up)init.push(`P${p}M1 &= ${hex(255^(outs|up))};`);
      if(outs)init.push(`P${p}M0 |= ${hex(outs)};  // 推挽输出`);
      if(adc&&ins)xreg.push(`P${p}PU &= ${hex(255^ins)};  // 关闭内部上拉`);
      if(!adc&&(ins||up))xreg.push(`P${p}IE |= ${hex(ins|up)};  // 数字输入`);
    }
    if(xreg.length){
      init.unshift('uint8_t oldSW = P_SW2;');
      init.push('P_SW2 |= 0x80;',...xreg,'P_SW2 = oldSW;');
    }
  }
  let summary,calling,stages,how,extra;
  if(adc){
  const {channels,speed,avg,duty,again}=a;
  check(Array.isArray(channels)&&channels.length>0&&new Set(channels).size===channels.length,'请至少选择一路输入，通道不能重复。');
  check(Number.isInteger(speed)&&speed>=0&&speed<16&&Number.isInteger(duty)&&duty>=11&&duty<=32,'请检查 ADC 分频和采样时钟数。');
  const hasAvg=k===0||k===3;
  check(typeof again==='boolean'&&(hasAvg?[1,2,4,8,16]:[1]).includes(avg),'此配置暂不支持该平均次数。');
  const list=channels.slice().sort((x,y)=>x-y),n=list.length;
  for(let [index,ch] of list.entries()){
    check(Number.isInteger(ch)&&ch>=0&&(ch===15||ch<=(k===3?10:14))&&(ch!==2||hasAvg),'该通道不在本次原型的可用范围。');
    const pp=ch===15?'':ch<8?'1'+ch:'0'+(ch-8);
    if(pp)inputs.push(pp);
    wires.push(['['+index+'] CH'+ch,pp?pin(pp):'内部参考']);
  }
  const clock=a.hz/(2*(speed+1)),unit=(15+duty)*avg*1e6/clock;
  stats.push(['ADC 时钟',metric(clock)],['每路理论时间',time(unit)],['每轮理论时间',time(unit*n)]);
  summary='12 位右对齐 · '+n+' 路 · '+avg*n+' 次原始转换 / 轮 · '+(n*2)+' B 结果';
  stages=irq?['启动转换','中断读结果','切到下一路','发布整轮']:['选择通道','开始转换','轮询完成标志','返回原始值'];
  how='按通道号升序保存 0～4095 的原始值。每轮用时只计硬件转换，不含切换通道和软件开销。';
  extra=irq?(again?'连续模式在整轮结束发布快照。未读取就被覆盖时，ADC_Take 返回 2，表示交付的是最新一轮。ADC_RequestStop 在轮末停止。':'单次模式完成整轮后自动停止。ADC_Take 返回 1 表示结果已复制，返回 0 表示尚未就绪。'):'只读取已初始化的通道。成功返回 1，非法参数或超时返回 0。失败时丢弃本轮，超时后先重新初始化。';
  calling=['ADC_Init();',...(irq?['EA = 1;','ADC_Start();','// 在主循环中调用','state = ADC_Take(values);']:[`ok = ADC_Read(${list[0]}, &value);`,...(n>1?['ok = ADC_Scan(values);  // 也可整轮读取']:[])])].join('\n');
  if(clock>12000000)warn.push('当前 ADC 时钟较高。请按器件工作条件核对时序，必要时降低 ADC 时钟。');
  if(list.includes(2)&&k===3)warn.push('请确认封装实际引出 P1.2 并核对共脚功能。');
  if(list.some(c=>c===6||c===7))warn.push('P1.6 / P1.7 可能与外部晶振复用，请核对板上时钟来源。');
  if(!hasAvg)warn.push('F12 / G12 原型采用每路一次转换。CH2 牵涉 P5.4 与复位复用，暂不开放。');
  if(k===3)warn.push('当前为 ADC1。CH11～14 对应内部运放，暂不作为外部引脚列出。');
  const timed=hex(32|(duty-1));
  const match=list.map((ch,i)=>`ch == ${ch}`).join(' || ');
  const read='((uint16_t)(ADC_RES & 0x0F) << 8) | ADC_RESL';
  const startup=Math.ceil(a.hz/1000000);
  init.push('uint8_t block;','volatile uint16_t waitCount;','EADC = 0;','ADC_CONTR = 0;');
  xreg.push(`ADCTIM = ${timed};  // 建立 1，采样 ${duty}，保持 2 个 ADC 时钟`);
  if(hasAvg)xreg.push(`ADCEXCFG = ${hex(avg===1?0:3+Math.log2(avg))};  // 每路转换 ${avg} 次`);
  if(k===3)xreg.push('ADCEXCFG2 &= 0x7F;  // 软件启动');
  setup();
  init.push(`ADCCFG = ${hex(32|speed)};  // 右对齐，SYSclk / ${2*(speed+1)}`,'ADC_CONTR = 0x80;',
    '// 开启模拟电源后保守等待，按实际 SYSclk 预留至少 1 ms',
    `for (block = 0; block < ${startup}; ++block)`,'    for (waitCount = 0; waitCount < 1000; ++waitCount) { }');
  if(irq){
    decl.push('static volatile uint8_t adcBusy, adcReady, adcPos;');
    if(again)decl.push('static volatile uint8_t adcStop, adcMiss;');
    decl.push(`static volatile uint16_t ${k===0&&n>4?"xdata ":""}adcFrame[${n}];`);
    if(n>1&&again)decl.push(`static volatile uint16_t ${k===0&&n>4?"xdata ":""}adcWork[${n}];`);
    init.push('adcBusy = 0;','adcReady = 0;');
    if(again)init.push('adcStop = 0;','adcMiss = 0;');
  }
  emit('void ADC_Init(void)',...init);
  if(!irq){
    emit('uint8_t ADC_Read(uint8_t ch, uint16_t *out)',
      'uint16_t budget = 65535U;',`if (!out || !(${match})) return 0;`,'if (!(ADC_CONTR & 0x80)) return 0;',
      'ADC_CONTR = 0xC0 | ch;','while (!(ADC_CONTR & 0x20))','{','    if (--budget == 0)','    {','        ADC_CONTR = 0;  // 超时，关闭电源，重新初始化后再用','        return 0;','    }','}',`*out = ${read};`,'ADC_CONTR &= 0xDF;','return 1;');
    if(n>1)emit('uint8_t ADC_Scan(uint16_t *out)','if (!out) return 0;',...list.map((ch,i)=>`if (!ADC_Read(${ch}, &out[${i}])) return 0;`),'return 1;');
  }else{
    emit('uint8_t ADC_Start(void)','if (adcBusy || adcReady) return 0;','adcBusy = 1;','adcPos = 0;',...(again?['adcStop = 0;']:[]),
      `ADC_CONTR = ${hex(192|list[0])};  // CH${list[0]}`,'EADC = 1;','return 1;');
    emit('uint8_t ADC_Running(void)','return adcBusy;');
    if(again)emit('void ADC_RequestStop(void)','adcStop = 1;  // 完成本轮后停止');
    emit('uint8_t ADC_Take(uint16_t *out)','uint8_t i, state;','if (!out || !adcReady) return 0;','EADC = 0;  // 复制整轮期间仅屏蔽本路中断',`for (i = 0; i < ${n}; ++i) out[i] = adcFrame[i];`,
      ...(again?['state = adcMiss ? 2 : 1;','adcMiss = 0;']:['state = 1;']),'adcReady = 0;','if (adcBusy) EADC = 1;','return state;');
    code.push('void ADC_ISR(void) interrupt 5','{',
      '    if (!(ADC_CONTR & 0x20)) return;','    ADC_CONTR &= 0xDF;','    if (!adcBusy) return;',
      `    ${again&&n>1?'adcWork':'adcFrame'}[adcPos] = ${read};`);
    if(n>1)code.push('    ++adcPos;','    switch (adcPos)','    {',...list.slice(1).map((ch,i)=>`        case ${i+1}: ADC_CONTR = ${hex(192|ch)}; return;  // CH${ch}`),'    }');
    if(again){
      code.push('    if (adcReady) adcMiss = 1;');
      if(n>1)code.push(...list.map((ch,i)=>`    adcFrame[${i}] = adcWork[${i}];`));
    }
    code.push('    adcReady = 1;');
    if(again)code.push('    if (!adcStop)','    {','        adcPos = 0;',`        ADC_CONTR = ${hex(192|list[0])};`,'        return;','    }');
    code.push('    EADC = 0;','    adcBusy = 0;','}','');
  }
  vars.push(`uint16_t values[${n}];  // ${list.map((ch,i)=>`[${i}]=CH${ch}`).join('，')}`,'volatile uint8_t testStatus;');
  if(irq)work.push('uint8_t result;','ADC_Init();','EA = 1;','ADC_Start();','while (1)','{','    result = ADC_Take(values);','    if (result) testStatus = result;','}');
  else work.push('ADC_Init();',`testStatus = ${n===1?'ADC_Read('+list[0]+', &values[0])':'ADC_Scan(values)'};`,'while (1) { }');
  }else{
  const {route,mode,cs,div,order,fill}=a;
  check([1,3].includes(route)&&[0,1,2,3].includes(mode)&&['20','21','37','manual'].includes(cs),'请检查 SPI 引脚组、片选和模式。');
  check([4,8,16].includes(div)&&['MSB','LSB'].includes(order)&&[0,255].includes(fill),'请检查 SPI 时钟、位序和填充值。');
  const [ss,mosi,miso,sck]=route===1?['22','23','24','25']:['35','34','33','32'];
  const phase=mode&1,pol=mode>>1,clock=a.hz/div;
  const ctl=hex(0x50|(phase?128:0)|(order==='LSB'?32:0)|(mode<<2)|[4,8,16].indexOf(div));
  const auto=cs!=='manual';
  const select=auto?[bit(cs)+' = 0;  // 本次传输开始']:[],release=auto?[bit(cs)+' = 1;']:[];
  const first=`tx ? tx[0] : ${hex(fill)}`;
  wires.push(['MOSI',pin(mosi)],['MISO',pin(miso)],['SCK',pin(sck)],['CS',auto?pin(cs):'上层控制']);
  if(!phase)wires.push(['本机 SS',pin(ss)+' 保持高']);
  stats.push(['SCK',metric(clock)],['8 位移位',time(8000000/clock)],['SPCTL',ctl]);
  summary='SPI 主机 · Mode '+mode+' · CPOL '+pol+' / CPHA '+phase+' · '+order+' 先行';
  stages=irq?['提交一块','中断取回字节','发送下一个','整块完成']:['写入一个字节','轮询标志','读回一个字节','继续或返回'];
  how='发送、读取和全双工共用一个接口。tx 传 0 时每字节送 '+hex(fill)+' 产生时钟，rx 传 0 时丢弃收到的字节。长度由调用者指定。';
  extra=irq?'提交后立即返回。发送和接收缓冲要保持有效，直到状态结束。由主循环按自己的计时策略调用 SPI_Abort 取消。':'每个字节设有限次轮询保护，写冲突、主机丢失或超时返回 0。循环次数不代表固定的毫秒数。';
  calling=['SPI_Init();',...(irq?['EA = 1;']:[]),...['tx, rx, n','tx, 0, n','0, rx, n'].map((v,i)=>`SPI_${irq?'Start':'Transfer'}(${v});  // ${['收发','只写','只读'][i]}，三选一`)].join('\n');
  if(!phase)warn.push(`Mode ${mode} 保留本机 SS ${pin(ss)}，需保持高电平，不能作为从设备片选。`);
  if(!auto)warn.push('由调用方控制 CS。中断方式应在结束或取消后再释放。完整示例可直接做 MOSI / MISO 回环。');
  if(route===3)warn.push('请核对 P3.2～P3.5 的封装引出、复用和上电状态。');
  if(clock>10000000)warn.push('请确认供电条件、引脚速度和从设备允许的最高时钟，必要时增加分频。');
  init.push('IE2 &= 0xFD;  // 关闭 SPI 中断','SPCTL = 0;');
  if(auto){init.push(bit(cs)+' = 1;  // CS 空闲为高');outputs.push(cs)}
  if(!phase){init.push(bit(ss)+' = 1;  // 本机 SS 保持高电平');quasi.push(ss)}
  init.push(bit(sck)+' = '+pol+';',`P_SW1 = (P_SW1 & 0xF3) | ${hex(route<<2)};`);
  inputs.push(miso);outputs.push(mosi,sck);
  if(k!==0)xreg.push(`HSSPI_CFG2 &= ${k===3?'0x8F':'0xCF'};  // 普通 SPI，关闭高速和 FIFO`);
  if(k===3)xreg.push('SPI_CLKDIV = 0;  // SPI1 预分频为 1');
  setup();
  init.push(`SPCTL = ${ctl};  // Mode ${mode}，${order}，SYSclk / ${div}`,'SPSTAT = 0xC0;  // 写 1 清 SPIF、WCOL');
  if(irq){
    decl.push('static uint8_t * volatile spiTx;','static uint8_t * volatile spiRx;','static volatile uint16_t spiLen, spiPos;','static volatile uint8_t spiState, spiIn;');
    init.push('spiState = 0;');
  }
  emit('void SPI_Init(void)',...init);
  const ok='(SPSTAT & 0x40) || !(SPCTL & 0x10)';
  const reset=['SPCTL = 0;',...release,'SPSTAT = 0xC0;',`SPCTL = ${ctl};`];
  if(!irq){
    emit('uint8_t SPI_Transfer(uint8_t *tx, uint8_t *rx, uint16_t n)',
      'uint16_t i, budget;','uint8_t r;','if (!n || (!tx && !rx) || !(SPCTL & 0x10)) return 0;',
      ...select,'for (i = 0; i < n; ++i)','{',
      `    SPDAT = tx ? tx[i] : ${hex(fill)};`,'    budget = 65535U;',
      '    while (!(SPSTAT & 0xC0) && budget) --budget;',`    if (!budget || ${ok})`,'    {',...reset.map(l=>'        '+l),'        return 0;','    }',
      '    r = SPDAT;','    SPSTAT = 0xC0;','    if (rx) rx[i] = r;','}',...release,'return 1;');
  }else{
    emit('uint8_t SPI_Start(uint8_t *tx, uint8_t *rx, uint16_t n)',
      'if (spiState == 1 || !n || (!tx && !rx)) return 0;','if (!(SPCTL & 0x10)) return 0;',
      'spiTx = tx;','spiRx = rx;','spiLen = n;','spiPos = 0;','spiState = 1;','SPSTAT = 0xC0;',...select,`SPDAT = ${first};`,'IE2 |= 0x02;','return 1;');
    emit('uint8_t SPI_Status(void)','return spiState;  // 0 空闲，1 忙，2 完成，3 错误，4 取消');
    emit('void SPI_Abort(void)','IE2 &= 0xFD;','if (spiState != 1) return;',...reset,'spiState = 4;');
    code.push('void SPI_ISR(void) interrupt 9','{',`    if (${ok})`,'    {','        IE2 &= 0xFD;',...reset.map(l=>'        '+l),'        spiState = 3;','        return;','    }',
      '    if (!(SPSTAT & 0x80)) return;','    spiIn = SPDAT;','    SPSTAT = 0xC0;','    if (spiState != 1) return;','    if (spiRx) spiRx[spiPos] = spiIn;',
      '    ++spiPos;','    if (spiPos < spiLen)','    {',`        SPDAT = spiTx ? spiTx[spiPos] : ${hex(fill)};`,'        return;','    }','    IE2 &= 0xFD;',...release.map(l=>'    '+l),'    spiState = 2;','}','');
  }
  vars.push('uint8_t testTx[2];','uint8_t testRx[2];','volatile uint8_t testStatus;');
  work.push('SPI_Init();','testTx[0] = 0xA5;','testTx[1] = 0x5A;');
  if(irq)work.push('EA = 1;','if (!SPI_Start(testTx, testRx, 2)) testStatus = 3;','while (1)','{','    if (testStatus != 3) testStatus = SPI_Status();','}');
  else work.push('testStatus = SPI_Transfer(testTx, testRx, 2);','while (1) { }');
  }
  if(irq)warn.push('初始化不改总中断 EA。示例在 main 中使能 EA。已有同向量处理程序时，请合并中断逻辑。');
  const body=code.join('\n').trim()+'\n', globals=decl.length?decl.join('\n')+'\n\n':'';
  const inc=`#include <${header}>\n#include <stdint.h>\n`;
  const h=['#ifndef '+guard,'#define '+guard,'','#include <stdint.h>','',...api,'','#endif',''].join('\n');
  const c=inc+`#include "${file}.h"\n\n`+globals+body;
  const main=[...vars,'','void main(void)','{',...work.map(l=>'    '+l),'}',''].join('\n');
  const example=inc+'\n'+globals+body+'\n'+main;
  return {stats,warn,api,summary,calling,stages,how,extra,header,file,h,c,example,body,globals,main,inc,wires};
}
module.exports=basic;
