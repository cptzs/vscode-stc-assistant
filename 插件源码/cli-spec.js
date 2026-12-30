'use strict';
const catalog=require('./mcu-cli-commands.json');
const names=Object.keys(catalog),protocol='mcu/1';
const syntax=group=>Object.fromEntries(names.filter(n=>catalog[n].group===group).map(n=>[n,catalog[n].args]));
const goals=['edit','build','analyze','params','backup','restore','check','create','flash','debug','serial','trace','workflow','test','pipeline'];
const choices={
  'debug offer.approval':['HANDOFF'],'debug accept.approval':['HANDOFF'],
  'pipeline run.write':['WRITE'],'pipeline run.debug':['DEBUG'],'pipeline run.restore':['RESTORE'],'serial-access':['READ','TX'],
  'pipeline run.approval':['RUN','RUN_TX','TX','READ'],
  style:['snippet','module','example'],peripheral:['delay','gpio','timer','uart','spi','adc','pwm'],
  'target reset.approval':['RESET'],'test run.approval':['READ','TX','RUN','RUN_TX'],
  'workflow run.approval':['RUN'],events:['on','off'],'trace start.source':['events','swo'],'trace start.approval':['TRACE'],'trace-mhz':['8','16','24','32','36','48','56','64','72'],'swo-khz':['500','1000','2000'],
  once:['on','off'],space:['flash','sram','edata','xdata'],
  format:['text','json','jsonl'],goal:goals,profile:['Debug','Release'],scope:['file','project'],
  'project import.kind':['native','stc-ide','aicube','cubemx'],layout:['ide','modular','aicube','cmsis','hal'],
  'env plan.source':['online','cache'],'env apply.approval':['INSTALL'],'env export.approval':['EXPORT'],'artifact export.approval':['EXPORT'],
  consent:['prompt'],mode:['halt','reset-halt'],live:['on','off'],leave:['run','halt'],after:['run','halt'],
  'debug step.kind':['into','over','out','instruction'],'debug open.approval':['DEBUG'],
  'params read.approval':['RESET'],'params apply.approval':['OPTIONS'],'firmware export.approval':['EXPORT'],
  'firmware backup.approval':['RESET'],'firmware compare.approval':['RESET'],'firmware restore.approval':['RESTORE'],
  'flash apply.approval':['WRITE'],'flash verify.approval':['RESET'],'target inspect.approval':['RESET'],
  'serial open.approval':['READ','TX'],encoding:['utf8','hex','gbk'],'reply-encoding':['utf8','hex','gbk'],
  eol:['none','cr','lf','crlf'],access:['change','read','access'],baud:require('./baud-rates').rates.map(String)
};
const returns={
  version:'version runtime',help:'commands usage hardware management serial',schema:'version commands global errors',
  capabilities:'commands components features abilities inspection workflow testing',doctor:'ready goal checks missing next','agent guide':'steps goal commands next',
  'env list':'items components','env plan':'planId items expires','env import':'planId items expires',
  'env apply':'installed items','env export':'file bytes sha256','project info':'dir part platform name',
  'project files':'files folders groups','project rescan':'files folders groups','project config':'settings config stack',
  'project compat':'planId changes count preview issues applied rebuildRequired',
  check:'diagnostics scope validation bytes memory events',build:'artifactId buildId files diagnostics bytes memory historyIssue events',
  'artifact list':'items total retention','artifact info':'buildId artifactId createdAt files current reason',
  'artifact compare':'before after bytes regions stack files firmwareChanged','artifact export':'buildId artifactId file bytes sha256',
  'memory report':'buildId artifactId current regions stack flash','stack get':'buildId artifactId current stack',
  'stack set':'planId stack applied rebuildRequired',
  'serial list':'ports rates simulation','serial open':'session phase writable simulated idleTimeoutSeconds',
  'serial send':'bytes count tx','serial read':'bytes data base64 matched reason dropped','serial exchange':'sentBytes data base64 matched reason dropped',
  'serial clear':'discarded rx tx','serial close':'phase rx tx','serial status':'phase rx tx unread dropped',
  'params list':'part interfaces','params read':'part target fields unsupported uart','params plan':'planId expires changes config',
  'params apply':'target programmed verified settingsSaved uart','firmware list':'part backups','firmware export':'file bytes sha256',
  'firmware compare':'target backup identical bytes pages','firmware restore-plan':'planId expires pages bytes after',
  'firmware restore':'backupId verified targetState pages',
  'probe list':'probes ports usb link','target inspect':'target part id limit khz reset partition begin endExclusive eepromBytes','firmware backup':'target backupId address bytes file sha256',
  'flash plan':'planId expires','flash apply':'verified targetState uart','flash verify':'verified',
  'debug open':'session stopId targetState verified hostPid origin idleTimeoutSeconds observationId','debug status':'session stopId targetState owner transfer hostPid origin idleTimeoutSeconds frame values','debug stack':'stopId frames','debug eval':'stopId value',
  'debug list':'sessions','debug observe':'job state view','debug resources':'points monitors dataComparators breakpointLimit',
  'target reset':'target targetState uid',
  'pipeline check':'planId part steps expires approval flash suite','pipeline run':'state passed stages artifactId suite summary',
  'report export':'file bytes',
  'job list':'jobs','job status':'job state events seq dropped summary','job cancel':'job state',
  configure:'part profile database target defines includePath',
  'source read':'file hash encoding newline lines line text dirty',
  'source diff':'file hash planId diff changes applied','source edit':'file hash planId diff changes applied rebuildRequired',
  'source generate':'part peripheral style code files warn call','source symbols':'matches files truncated evidence','source references':'matches files truncated evidence',
  'test check':'planId name approval target serial cases waitMs transmissions',
  'test run':'job state passed cases totals targetState stopId reportFile htmlFile',
  'test status':'job state cases totals targetState stopId','test cancel':'job cancelling','test report':'file bytes',
  'workflow check':'planId part platform limits steps waitMs resumes','workflow run':'job state passed steps targetState stopId reportFile',
  'workflow status':'job state steps targetState stopId','workflow cancel':'job cancelling',
  'irq list':'stopId vtor table active interrupts','irq add':'pointId irq location resolved',
  'debug offer':'ticket expires to','debug accept':'session stopId targetState part artifact owner observationId hostPid origin idleTimeoutSeconds','debug revoke':'revoked owner',
  'trace start':'streamId source part slots','trace read':'streamId output bytes status rows reason loss dropped cycles hz file resets capped exported exportError',
  'trace stop':'streamId stopped reading','trace report':'records irqRecords fragments events loss dropped resets capped reason interrupted',
  'debug registers':'stopId registers unavailable','debug memory':'stopId space address bytes hex',
  'debug disassemble':'stopId instructions nextAddress','debug fault':'stopId active exception hardFault status causes notes frame',
  'debug locals':'stopId variables','debug symbols':'variables','debug close':'closed lastRequested',
  'break list':'points','watch list':'points monitors','watch stream':'samples','watch until':'changed steps'
};
const errors={2:'参数或格式错误',3:'组件、工具、版本或平台不支持',4:'工程或计划过期',5:'编译失败',
  6:'占用或会话失效',7:'缺少授权',8:'设备或通信失败',9:'超时、取消或环境部署错误',11:'调试断言失败或意外停点'};
// The same command may bind to different drivers. The schema describes the
// full contract; discovery narrows it without opening a port or a probe.
function route(effects,approval,note){
  return {effects:['device',...effects.split(' ')],approval,note};
}
const capture=route('observe',null,'SWD 双读，不请求复位');
const linkRead=route('observe reset may-halt','RESET','复位并暂停读取，结束后核对运行状态');
const ispWrite=route('program reset may-run may-change-options','WRITE','覆盖程序，按计划处理选项，可能退出仿真，无独立读回');
const routes={
  'target inspect':{'stc.link1d':linkRead},
  'params read':{
    'stc.uart':route('observe reset may-run','RESET','按提示复位或冷启动握手，结束时请求复位运行'),
    'stc.usb':route('observe may-halt','RESET','USB Writer 检测，目标可能停留在 ISP'),
    'stc.link1d':linkRead,'stm32.swd':capture
  },
  'params apply':{
    'stc.uart':route('program reset may-run change-options file','OPTIONS','覆盖程序并改选项，切模式时同步工程设置'),
    'stc.usb':route('program reset may-run change-options file','OPTIONS','仅限可写型号，覆盖程序并改选项')
  },
  'firmware backup':{
    'stc.link1d':{...linkRead,effects:[...linkRead.effects,'file']},
    'stm32.swd':{...capture,effects:[...capture.effects,'file']}
  },
  'firmware compare':{'stc.link1d':linkRead,'stm32.swd':capture},
  'firmware restore':{
    'stc.link1d':route('program reset may-halt may-run file','RESTORE','恢复程序区，完成后请求运行'),
    'stm32.swd':route('program reset may-halt may-run file','RESTORE','按页恢复，按计划运行或暂停')
  },
  'flash apply':{
    'stc.uart':ispWrite,'stc.usb':ispWrite,
    'stc.link1d':route('program reset may-halt may-run','WRITE','写入程序区并重连校验，完成后请求运行'),
    'stm32.swd':route('program reset may-halt may-run file','WRITE','自动备份后写入，按计划运行或暂停')
  },
  'flash verify':{'stc.link1d':linkRead,'stm32.swd':capture},
  'debug open':{
    'stc.link1d':route('session reset halt','DEBUG','仅 reset-halt，不下载'),
    'stm32.swd':route('session may-reset halt','DEBUG','halt 暂停，reset-halt 先复位再暂停，均不下载')
  }
};
function impact(effectsByInterface){
  const variants=Object.values(effectsByInterface);
  const effects=[...new Set(variants.flatMap(v=>v.effects))];
  if(effects.includes('reset')&&variants.some(v=>!v.effects.includes('reset'))){
    effects.splice(effects.indexOf('reset'),1);
    if(!effects.includes('may-reset'))effects.push('may-reset');
  }
  return {effects,effectsByInterface};
}
function deviceImpact(command,platform,interfaces){
  const {effects,effectsByInterface}=command;
  if(!platform||!effectsByInterface)return {effects,effectsByInterface};
  const eligible=Object.entries(effectsByInterface).filter(([key,variant])=>{
    const [brand,channel]=key.split('.');
    if(brand!==platform)return false;
    if(!interfaces)return true;
    const port=interfaces[channel==='link1d'?'swd':channel];
    return port&&!(port.readOnly&&variant.effects.includes('program'));
  });
  return impact(Object.fromEntries(eligible));
}
function describeEffects(c){
  if(c.effectsByInterface)return Object.entries(c.effectsByInterface).map(([key,v])=>
    key+' '+v.note+(v.approval?'（--approval '+v.approval+'）':'')).join('。');
  return c.effects.join(', ')+(c.effectNote?'。'+c.effectNote:'');
}
function usageFor(name,project,params){
  return ['mcu-assistant',name,...(project==='destination'?['--project DIR']:[]),...Object.keys(params).map(k=>{
    const v='--'+k+' '+(params[k].values?.length===1?params[k].values[0]:'VALUE');
    return params[k].required?v:'['+v+']';
  })].join(' ');
}
// Keep the generic parser backward compatible. Project-specific instructions
// must not present a mandatory Link1D confirmation as an optional flag.
function guideStep(step,{effects,effectsByInterface}){
  if(!effectsByInterface)return step;
  const params={...step.params};
  const rules=Object.values(effectsByInterface);
  if(params.approval&&!params.approval.required&&rules.length){
    if(rules.every(v=>v.approval))params.approval={...params.approval,required:true};
    if(rules.every(v=>!v.approval))delete params.approval;
  }
  return {...step,effects,effectsByInterface,params,usage:usageFor(step.name,step.project,params)};
}
const effectNotes={
  'target reset':'复位后依 --after 运行或暂停，需要 --approval RESET。',
  'debug continue':'在已授权的暂停会话中恢复执行，可能再次命中断点。',
  'debug step':'执行一条指令或一段代码，等待再次暂停。',
  'debug pause':'请求暂停当前目标。',
  'debug close':'--leave run 恢复运行，--leave halt 请求保持暂停。',
  'watch until':'逐步执行并比较变量，影响程序时序。',
  'trace start':'SWO 配置跟踪寄存器，需要 --approval TRACE。事件记录仅采集。'
};
function effects(name,group){
  if(['debug offer','debug accept','debug revoke'].includes(name))return ['session','exclusive-control'];
  if(group==='pipeline')return name==='pipeline check'?['local','preview']:['project-scripts','file','may-transmit','may-halt','may-run','may-program','may-reset'];
  if(name==='report export')return ['file'];
  if(group==='jobs')return name==='job cancel'?['session','cancel']:['local'];
  if(name==='configure')return ['project-scripts','file'];
  if(group==='source')return name==='source edit'?['preview','file-on-apply']:['local'];
  if(name==='artifact export')return ['file'];
  if(name==='stack set')return ['preview','file-on-apply','build-on-apply','project-scripts'];
  if(group==='project'&&catalog[name].args.includes('?apply'))return ['preview','file-on-apply'];
  if(group==='test'){
    if(name==='test check')return ['local','preview'];
    if(name==='test report')return ['local','file'];
    if(name==='test status')return ['session'];
    if(name==='test cancel')return ['session','may-halt'];
    return ['session','may-transmit','may-resume','may-halt','file-on-out'];
  }
  if(group==='serial')return name==='serial list'?['enumerate']:['serial send','serial exchange'].includes(name)?['serial','transmit']:['serial'];
  if(group==='hardware'){
    if(name==='workflow check')return ['local','preview'];
    if(name==='workflow run')return ['device','resume','may-halt','file-on-out'];
    if(name==='workflow status')return ['session'];
    if(name==='workflow cancel')return ['session','may-halt'];
    if(name==='trace read')return ['device','observe','file-on-out'];
    if(name==='trace start'||name==='trace stop')return ['session','device','may-configure-trace'];
    if(['irq list','debug registers','debug memory','debug disassemble','debug fault','debug stack','debug locals','debug symbols',
      'debug eval','debug status','debug wait','watch stream'].includes(name))return ['device','observe'];
    if(['break list','watch list','debug resources'].includes(name))return ['session'];
    if(['break add','break remove','call add','irq add','watch add','watch remove'].includes(name))return ['device','session','may-configure-points'];
    if(name==='watch monitor')return ['device','session','observe'];
    if(name==='debug pause')return ['device','halt'];
    if(name==='debug continue')return ['device','resume','may-halt'];
    if(name==='debug step'||name==='watch until')return ['device','resume','may-halt'];
    if(name==='debug close')return ['session','device','may-run','may-halt'];
    if(name==='params list'||name==='firmware list')return ['local'];
    if(name==='firmware export')return ['file'];
    if(name==='params plan'||name==='firmware restore-plan')return ['preview'];
    if(name==='flash plan')return ['local-plan'];
    if(name==='probe list')return ['enumerate'];
    if(name==='target reset')return ['device','reset','may-run','may-halt'];
    throw Error('缺少硬件命令影响声明 '+name);
  }
  if(['build','check'].includes(name))return ['build','project-scripts'];
  if(name==='env apply')return ['install','may-download','execute-verified-tools'];
  return name==='env export'?['file']:['local'];
}
function argument(name,key,required){
  const values=choices[name+'.'+key]||choices[key];
  const type=/(-ms$|^since$|^line$|^hits$|^steps$|^count$|^baud$|^max-bytes$|^bytes$|^limit$)/.test(key)?'integer':
    ['project','file','folder','tools-root','out','html','pack'].includes(key)?'path':'string';
  const bounds={since:[0,2147483647],line:[1,4000000],limit:[1,20],hits:[1,1000000],bytes:name==='debug memory'?[1,4096]:[8,1048576],'timeout-ms':[1,60000],'max-bytes':[1,262144],steps:[1,512],count:name==='debug disassemble'?[1,64]:[1,100],
    'duration-ms':name==='trace read'?[0,30000]:name==='watch stream'?[20,30000]:[0,60000],'period-ms':[20,30000]};
  const range=bounds[key];
  const selector=catalog[name]?.group==='analysis'&&['artifact','other'].includes(key);
  const hint=key==='ticket'?{description:'60 秒一次性凭据。建议用 - 从标准输入接收，不要记录凭据。'}:
    name.startsWith('source ')&&key==='input'?{description:'UTF-8 JSON 文件或 - 管道。修改格式为 {edits:[{start:{line,column},end:{line,column},text}]}，从 1 开始，结束点不计入。'}:
    name==='test report'&&key==='file'?{description:'完整的 mcu/suite-1 或 mcu/debug-test-1 JSON 报告。'}:
    name.startsWith('test ')&&key==='file'?{description:'UTF-8 JSON，version 为 1，cases 数组可包含串口、固件运行和断点测试。'}:
    name.startsWith('test ')&&key==='serial'?{description:'已打开的串口会话 ID。混合测试运行时与 --session 一起提供，查询和取消使用调试会话。'}:
    name==='test run'&&key==='plan'?{description:'test check 的 planId。固件测试还须 --session、--stop 和 --artifact。'}:
    name==='test run'&&key==='html'?{description:'导出为新的离线 HTML 文件。--out 单独指定 JSON 报告。'}:
    name.startsWith('workflow ')&&key==='file'?{description:'UTF-8 JSON 调试任务，version 为 1，steps 列出断点、采集和整数断言。'}:
    name==='workflow run'&&key==='plan'?{description:'workflow check 返回的 planId，绑定工程、目标与任务内容。'}:
    name==='workflow run'&&key==='out'?{description:'新 JSON 报告文件。断言失败仍可导出。'}:
    key==='events'?{description:'仅 STM32 Debug 整工程，on 显式加入 Event Recorder 和 DWT 初始化，增加 Flash、RAM 和运行开销。'}:
    key==='handler'?{description:'irq list 返回的外部中断处理函数全名。'}:
    name==='trace read'&&key==='duration-ms'?{description:'0 读取一次，正数限时轮询。'}:
    name==='trace read'&&key==='out'?{description:'导出为新 JSON 文件，不覆盖已有文件。'}:
    key==='condition'?{description:'STM32，变量、字段或固定下标与整数比较，如 ticks >= 5。'}:
    key==='hits'?{description:'STM32，GDB 忽略计数 N-1。本版工具链按满足条件的次数计数。'}:
    key==='once'?{description:'STM32，首次满足时移除。'}:
    key==='fields'?{description:'寄存器名，逗号分隔。省略则读取可用项。'}:
    key==='frame'?{description:'可选的原始异常栈帧地址，指向 SRAM 中压栈的 R0。'}:
    key==='address'?{description:'十进制或 0x 地址。反汇编须半字对齐，内存查看禁止外设区。'}:
    key==='space'?{description:'STM32 由地址选择 flash/sram，STC32 默认 edata，可指定 xdata。'}:
    name==='params plan'&&key==='input'?{description:'JSON 对象。ircHz / eepromKiB / resetPin，或单独的 mode 和 SWD pins。先用 params list 查档位。'}:
    key==='range'?{description:'主 Flash 范围 0x起始..0x结束，包含两端。'}:selector?{accepts:['buildId','artifactId','latest','previous'],...(!required?{default:'latest'}:{}),
    description:key==='other'?'用于对比的新记录，结果为新记录减基线。':'选择历史构建，重复的产物指纹取最近一条。'}:
    name==='stack set'&&key==='bytes'?{multipleOf:8,description:'须小于目标 SRAM 容量。'}:{};
  return {type,required,...hint,...(values?{values}:{}),...(range?{minimum:range[0],maximum:range[1]}:{})};
}
const global={project:argument('','project',false),format:argument('','format',false)};
const commands=Object.fromEntries(names.map(name=>{
  const {args,group,title}=catalog[name],params={};
  for(const token of args.split(' ').filter(Boolean)){
    const k=token.replace(/^\?/,'');
    params[k]=argument(name,k,!token.startsWith('?'));
  }
  const project=name==='params list'?'part-or-project':name==='project init'?'destination':name==='project import'?'destination-for-copy':
    ['hardware','build','project','analysis','source','pipeline'].includes(group)?'required-or-cwd':'optional';
  const usage=usageFor(name,project,params);
  const fields=returns[name]||(group==='project'?'planId changes applied rebuildRequired':name.endsWith(' remove')?'removed':
    name.endsWith(' add')||name==='watch monitor'?'pointId':'session stopId targetState');
  const action=routes[name]?impact(routes[name]):{effects:effects(name,group)};
  return [name,{name,group,title,project,params,usage,...action,...(effectNotes[name]?{effectNote:effectNotes[name]}:{}),resultFields:fields.split(' ')}];
}));
function schema(version,name,fail){
  if(name&&!Object.hasOwn(commands,name))fail(2,'ARGUMENT','未知命令 '+name);
  return {protocol,version,global,errors,commands:name?{[name]:commands[name]}:commands,
    envelope:{success:['ok','protocol','command','data'],failure:['ok','protocol','command','error.code','error.message','error.details']},
    notes:['参数值为命令行字符串。resultFields 为各平台可能返回的关键字段，按平台和运行状态取值。','用 capabilities 核对平台支持，用 doctor 检查本机依赖。',
      'effects 汇总可能影响。若有 effectsByInterface，按实际接口查看 effects 和 approval。null 表示该接口不要求 --approval 参数，仍须获得用户的设备操作许可。']};
}
function validate(name,flags,fail,dispatch=false){
  if(!Object.hasOwn(commands,name))fail(2,'ARGUMENT','请运行 mcu-assistant help 查看命令和格式。');
  const {params}=commands[name];
  for(const key of Object.keys(flags)){
    if(!Object.hasOwn(params,key)&&!Object.hasOwn(global,key))fail(2,'ARGUMENT','未知参数 --'+key);
    const arg=params[key]||global[key];
    // Serial calls may also come directly through the async adapter. Preserve its rejection contract.
    if(!dispatch&&commands[name].group==='serial'&&Object.hasOwn(params,key))continue;
    if(arg.values&&!arg.values.includes(flags[key])){
      const auth=['approval','consent'].includes(key);
      fail(auth?7:2,auth?'APPROVAL':'ARGUMENT','--'+key+' 可选 '+arg.values.join(' / '));
    }
    if(arg.multipleOf&&+flags[key]%arg.multipleOf)fail(2,'ARGUMENT','栈预留必须按 8 字节对齐。');
    if(arg.minimum!==undefined&&(+flags[key]<arg.minimum||+flags[key]>arg.maximum))fail(2,'ARGUMENT','--'+key+' 取值须在 '+arg.minimum+'～'+arg.maximum+' 之间。');
    if(arg.type==='integer'&&!/^\d+$/.test(flags[key]))fail(2,'ARGUMENT','--'+key+' 需要整数。');
  }
  for(const [k,v] of Object.entries(params))if(v.required&&!flags[k])fail(2,'ARGUMENT','缺少 --'+k);
  if(flags.format==='jsonl'&&!tracked.includes(name))fail(2,'ARGUMENT','jsonl 仅适用于可跟踪的长任务。');
  if(name==='trace start'){
    const clock=flags['trace-mhz'],speed=flags['swo-khz'];
    if(flags.source==='swo'&&(!clock||!speed))fail(2,'ARGUMENT','SWO 需要 --trace-mhz 和 --swo-khz。');
    if(flags.source==='swo'&&flags.approval!=='TRACE')fail(7,'APPROVAL','SWO 配置跟踪寄存器，需 --approval TRACE。');
    if(flags.source==='events'&&(clock||speed||flags.approval))fail(2,'ARGUMENT','事件读取无需配置 SWO。');
  }
  if(name==='check'){
    flags.scope??=flags.file?'file':'project';
    if((flags.scope==='file')!==!!flags.file||flags.input&&(!flags.file||flags.input!=='-'))
      fail(2,'ARGUMENT','单文件检查需要 --file，内存源码请用 --input -。');
  }
}
const tracked=['pipeline run','configure','check','build','test run','workflow run','flash apply','firmware restore','firmware backup','params apply','env apply','env export'];
module.exports={tracked,syntax,commands,names,protocol,schema,validate,goals,deviceImpact,describeEffects,guideStep};
