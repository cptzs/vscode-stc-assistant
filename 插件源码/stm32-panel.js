'use strict';
const v=require('vscode'),swd=require('./stm32-swd'),{randomBytes}=require('node:crypto');
const panels=new Map();
const firmware=require('./stm32-firmware-panel');
const p=require('./stm32-project');
function html(d){
  const nonce=randomBytes(16).toString('hex');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body{max-width:830px;margin:0 auto;padding:24px;color:var(--vscode-foreground);font:var(--vscode-font-size)/1.6 var(--vscode-font-family);color-scheme:light dark}h1{font-size:22px;margin:0}h2{font-size:14px;margin:0 0 10px}header,footer,nav,.row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}header,footer{justify-content:space-between}small,p{color:var(--vscode-descriptionForeground);margin:6px 0}
nav{border-bottom:1px solid var(--vscode-widget-border,#7776);margin:18px 0}button,select{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);border:1px solid transparent;border-radius:4px;padding:7px 12px;font:inherit;cursor:pointer}button:disabled{opacity:.5;cursor:default}nav button{border:0;border-radius:0;background:none;color:inherit;border-bottom:2px solid transparent}nav .active{color:var(--vscode-textLink-foreground);border-color:currentColor}.primary{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}button:enabled:hover{outline:1px solid var(--vscode-focusBorder)}
article{background:var(--vscode-sideBar-background);border:1px solid var(--vscode-widget-border,#7774);border-radius:7px;padding:15px;margin:12px 0}.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr))}select{display:block;width:100%;margin-top:4px;background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);border-color:var(--vscode-dropdown-border)}label{display:block}input{vertical-align:middle;accent-color:var(--vscode-focusBorder)}.row label{margin-right:10px}code{display:block;font:13px/1.7 var(--vscode-editor-font-family);overflow-wrap:anywhere;color:var(--vscode-textLink-foreground)}
#status{overflow-wrap:anywhere;margin:12px 0}footer{padding-top:14px}#details{white-space:pre-wrap}#status.error{color:var(--vscode-errorForeground)}
.addr{display:block;box-sizing:border-box;width:100%;padding:8px 12px;margin-top:4px;border-radius:4px;border:1px solid var(--vscode-input-border,#8885);background:var(--vscode-input-background);color:var(--vscode-input-foreground);font:14px var(--vscode-editor-font-family)}
#backupDetails{white-space:pre-wrap;margin:12px 0}#restore,#fileRestore{border-color:var(--vscode-editorWarning-foreground,#ad823a)}#firmware article{padding:14px 18px}
</style></head><body>
<header><h1>下载与调试</h1><code>${d.part} · ${d.pkg}</code></header>
<nav><button id="tab1" class="active">调试器 · SWD</button><button id="tab2">Flash 下载</button><button id="tab3">事件跟踪</button><button id="tab4">固件管理</button></nav>
${firmware.section(d)}
<section id="debug"><article><h2>SWD 调试器</h2>
<label>探针与序列号<select id="serial"></select></label><p id="hint">CMSIS-DAP / ST-LINK/V2 / V2-1 · 多支探针同时连接时请手动选择。</p><p id="fw">连接目标后读取固件版本和设备信息</p>
<div class="row"><button id="list">刷新探针</button><button id="probe">检测目标</button><button id="resetNow">复位并运行</button></div></article>
<article><div class="grid"><label>端口<select disabled><option>SWD</option></select></label>
<label>请求时钟<select id="khz"></select></label><label>复位方式<select id="reset"><option value="auto">自动 · 默认系统复位</option><option value="sysresetreq">系统复位 · SYSRESETREQ</option><option value="srst">硬件复位 · 需接 NRST</option></select></label></div>
<p>自动模式适合仅连接 SWDIO、SWCLK 和 GND 的目标。时钟为请求值。</p>
<div class="row"><label><input id="cacheCode" type="checkbox"> 缓存代码</label><label><input id="cacheMemory" type="checkbox"> 缓存 SRAM 与栈</label></div>
<p>实时变化的内存建议关闭缓存。外设寄存器不缓存。</p></article>
<article><h2>SWD 目标</h2><code id="details">等待检测</code></article></section>
<section id="flash" hidden><article><h2>下载操作</h2>
<label>擦除策略<select id="erase"><option value="pages">按页擦除 · 仅固件覆盖的页</option><option value="full">整片擦除 · 每次单独确认</option><option value="none">不擦除 · 仅空白区域</option></select></label>
<p>每页 ${d.pageKiB} KiB。最后一页未写入的部分也会被擦除。</p>
<div class="row"><label><input id="program" type="checkbox"> 写入 Flash</label><label><input id="verify" type="checkbox"> 写后读回校验</label><label><input id="run" type="checkbox"> 复位并运行</label></div>
<p>取消写入后仍会复位并校验。F5 成功后停在 main，普通下载取消运行后保持暂停。需要在 CLI 接管时，请从工具栏「启动可移交调试」。</p></article>
<article><h2>芯片烧录算法 · 自动匹配</h2>
<code>OpenOCD · stm32f1x · ${d.flashKiB} KiB · ${d.banks.length} Bank</code><p>片内 Flash</p><code>0x08000000 – ${require('./stm32-firmware').hex(d.flashEnd-1)}</code>
<p>算法 RAM 工作区</p><code>0x20000000 · 0x1000 B</code>
<p>仅支持 ${d.part} 内部 Flash。设备 ID、容量或复位向量不符时停止。不会解除保护或改写选项字节。</p></article></section>
<section id="trace" hidden>
<article><h2>Event Recorder · SWD</h2>
<label><input type="checkbox" id="events"> 在 Debug 构建中加入事件记录与 DWT 周期计时</label>
<p>F5 进入 main 前自动启动，64 槽占用约 1.2 KiB RAM。进入 main 后按 F5 继续，在底部查看事件。无需 SWO。</p>
<p>在文件顶部引入 EventRecorder.h，在业务代码里插入记录。用 MCU_EVENT_RECORDER 条件编译保护这两处。切换主频后更新 SystemCoreClock 并调用 EventRecorderClockUpdate()。</p>
<code>EventRecord2(EventID(EventLevelOp, 1U, 1U), ticks, heartbeat);</code>
<div class="row"><button id="headerCopy">复制头文件引用</button><button id="eventCopy">复制事件示例</button></div>
<p>函数断点、变量数据断点都可以从源码右键添加，无需启用事件记录。</p></article>
<article><h2>SWO · 可选</h2><div class="row"><button id="checkTrace">检测能力</button><span id="caps">请先检测探针</span></div>
<label><input id="swo" type="checkbox"> F5 启动原生 SWO · ITM 文本端口 0</label>
<div class="grid"><label>跟踪输入时钟<select id="traceMHz"></select></label><label>SWO 速率<select id="swoKHz"></select></label></div>
<p>启用前确认 PB3 / TRACESWO 已接到探针 SWO 输入且无引脚冲突。程序需发送 ITM 数据。空闲时也可能没有数据。</p></article>
<p>跟踪仅在本机受信任的调试会话中使用。运行时会开放仅本机可访问的 OpenOCD Tcl 调试端口，同机程序可发送调试命令。</p>
</section>
<div id="status" role="status"></div><footer><small>设置保存在当前工作区</small><div class="row"><button id="save">保存</button><button class="primary" id="download">编译并下载</button></div></footer>
<script nonce="${nonce}">
const api=acquireVsCodeApi(),$=id=>document.getElementById(id);
let config,locked=true;
let capable=false,devices=[];
function describe(){
 const key=$('serial').value,p=devices.find(d=>d.serial===key)||(key===''&&devices.length===1?devices[0]:null);
 $('hint').textContent=p?.problem||(p?.type?.startsWith('ST-LINK/V2')?p.type+' · 原生 SWD · 需要 V2J24 或更新固件。':
 p?'CMSIS-DAP · SWD · '+p.name:key?'所选探针离线，请重新连接或选择其他探针。':
 devices.length>1?'检测到多支探针，请按类型和序列号选择。':'支持 CMSIS-DAP、ST-LINK/V2 和 V2-1。');
}
for(const n of [8,16,24,32,36,48,56,64,72])$('traceMHz').add(new Option(n+' MHz',n));
for(const n of [500,1000,2000])$('swoKHz').add(new Option(n+' kbit/s',n));
$('checkTrace').onclick=()=>$('probe').click();
for(const action of ['headerCopy','eventCopy'])$(action).onclick=()=>api.postMessage({action});
const read=()=>Object.fromEntries(Object.entries(config).map(([k,val])=>[k,typeof val==='boolean'?$(k).checked:typeof val==='number'?Number($(k).value):$(k).value]));
function lock(on){locked=on;for(const el of document.querySelectorAll('button,select[id],input'))el.disabled=on;control()}
const backupsUI=${firmware.setup};
function control(){if(locked)return;backupsUI.control();$('erase').disabled=!$('program').checked;$('verify').disabled=!$('program').checked;if($('verify').disabled)$('verify').checked=true;
 $('swo').disabled=!capable&&!$('swo').checked;$('traceMHz').disabled=$('swoKHz').disabled=!capable||!$('swo').checked}
const tabs=['debug','flash','trace','firmware'];
tabs.forEach((_,i)=>$('tab'+(i+1)).onclick=()=>{
 tabs.forEach((name,j)=>{$(name).hidden=i!==j;$('tab'+(j+1)).classList.toggle('active',i===j)});
 $('download').hidden=i===3;
 if(i===3)api.postMessage({action:'refreshArchive'});
});
function clear(){$('details').textContent='等待检测';$('fw').textContent='连接后显示固件版本'}
function forget(){capable=false;$('caps').textContent='请先检测探针';clear()}
document.onchange=e=>{if(['backups','startAddr','sizeBytes'].includes(e.target.id))return;if(e.target.id==='serial'){forget();describe();$('swo').checked=false}control();$('status').textContent='尚未保存 · 执行操作时会保存设置'};
for(const action of ['save','list','probe','resetNow','download'])$(action).onclick=()=>{const data=read();lock(true);$('status').textContent='处理中…';api.postMessage({action,data})};
window.addEventListener('message',e=>{
 const {data,probes,speeds,info,error,status}=e.data;
 backupsUI.load(e.data.history,e.data.active);
 if(e.data.onlyHistory){if(!locked)backupsUI.control();return}
 if(data){
 config=data;
 if(speeds)$('khz').replaceChildren(...speeds.map(n=>new Option(n>=1000?n/1000+' MHz':n+' kHz',n)));
 if(probes){
 devices=probes;forget();
 const choices=probes.map(p=>{
   const item=new Option(p.type+' · '+(p.usbSerial||'序列号不可用')+(p.problem?' · 不可用':''),p.serial||'');
   item.disabled=!!p.problem;return item;
 });
 $('serial').replaceChildren(new Option('自动选择唯一探针',''),...choices);
 if(data.serial&&!probes.some(p=>p.serial===data.serial))$('serial').add(new Option(data.serial+' · 离线',data.serial))}
 for(const [k,val] of Object.entries(config)){if(typeof val==='boolean')$(k).checked=val;else $(k).value=val}
 describe();
 }
 if(info){
 const h=info.hardware;
 if(h.comparators){
   capable=h.swo;
   if(!capable)$('swo').checked=false;
   $('caps').textContent='DWT × '+h.comparators+' · '+(h.cycles?'周期计数可用':'未识别周期计数')+' · '+(capable?'可尝试 SWO UART · 需单独接线':'探针或目标未声明 SWO UART 支持');
 }
 $('fw').textContent=info.probe.type+' · '+info.probe.usbSerial+' · 固件 '+(h.fw||'未知')+' · '+(h.clock||'时钟未知');
 $('details').textContent=['SW-DP IDCODE  '+h.dp,'DBGMCU ID     '+h.id,'Cortex-M3     '+h.cpu,'Flash         '+h.kb+' KiB','资源          '+h.resources].join('\\n');
 }
 $('status').classList.toggle('error',!!error);$('status').textContent=error||status;lock(!config);
});
lock(true);api.postMessage({action:'init'});
</script></body></html>`;
}
async function open(ctx,dir,hardware,ui){
  const {part}=await p.read(dir),d=p.devices.get(part);
  if(panels.has(dir)){
    const current=panels.get(dir);
    if(current.part===part)return current.panel.reveal();
    current.panel.dispose();
  }
  const panel=v.window.createWebviewPanel('stmAssistant.swd','STM32 · 下载与调试',v.ViewColumn.Active,{enableScripts:true,localResourceRoots:[],retainContextWhenHidden:true});
  panels.set(dir,{part,panel});
  let busy=false;
  panel.onDidDispose(()=>{if(panels.get(dir)?.panel===panel)panels.delete(dir);});
  const web=panel.webview;
  web.onDidReceiveMessage(async m=>{
    if(!busy&&v.workspace.isTrusted&&m?.action==='refreshArchive'){
      try{await web.postMessage({onlyHistory:true,history:await hardware.history(part)});}
      catch(e){await web.postMessage({error:e.message});}
      return;
    }
    if(!busy&&v.workspace.isTrusted&&['headerCopy','eventCopy'].includes(m?.action)){
      const line=m.action==='headerCopy'?'#include "EventRecorder.h"':'EventRecord2(EventID(EventLevelOp, 1U, 1U), 0U, 0U);';
      await v.env.clipboard.writeText('#ifdef MCU_EVENT_RECORDER\n'+line+'\n#endif\n');
      await web.postMessage({status:m.action==='headerCopy'?'已复制 · 粘贴到文件顶部':'已复制 · 粘贴到函数中，把最后两个 0U 换成要记录的值'});
      return;
    }
    if(busy||!v.workspace.isTrusted||!['save','init','list','probe','resetNow','download',...firmware.actions].includes(m?.action))return;
    busy=true;
    try{
      if(ui.busy())throw Error('请先停止当前任务。');
      if((await p.read(dir)).part!==part)throw Error('目标已改变，请重新打开下载与调试。');
      const data=m.action==='init'?hardware.get(dir):swd.settings(m.data);
      if(m.action!=='init')await hardware.save(dir,data);
      const state={data,status:'已保存'};
      if(['capture','compare','restore','fileCompare','fileRestore'].includes(m.action)){
        const exe=require('./stm-config').current().get('openocd');
        const found=await require('./stm-tool-inspect').find('openocd',exe).catch(()=>null);
        if(!await require('./stm-environment').scripts(found,swd.identity(data.serial).type.startsWith('ST-LINK/V2')?'stlink-v2':'stm32')){
          await v.commands.executeCommand('mcuAssistant.components','stm32',['openocd']);
          throw Error('请在开发环境管理中心安装 OpenOCD 后重试。');
        }
      }
      if(firmware.actions.includes(m.action)){
        let failure;
        const r=await ui.run('stm32Firmware',dir,async step=>{
          try{return await hardware.firmware(part,m,data,step);}
          catch(e){failure=e;throw e;}
        });
        state.history=await hardware.history(part);state.active=r?.active;
        if(failure)state.error=failure.message;
        state.status=r?.summary||'操作已取消';
      }
      if(m.action==='list'||m.action==='init'){
        state.speeds=swd.speeds;state.probes=await swd.enumerate();
        state.status=state.probes.find(p=>p.problem)?.problem||'已识别 '+state.probes.length+' 个探针';
      }
      const cmd={probe:'stmAssistant.probe',resetNow:'stmAssistant.reset',download:'mcuAssistant.flash'}[m.action];
      if(cmd){
        state.info=await v.commands.executeCommand(cmd,v.Uri.file(dir));
        if(!state.info)throw Error('操作未完成，请查看右侧消息。');
        state.status=state.info.summary;
      }
      await web.postMessage(state);
    }catch(e){
      await web.postMessage({error:e.message,...(m.action==='init'?{data:hardware.get(dir),speeds:swd.speeds,probes:[]}: {})});
    }
    finally{busy=false;}
  });
  web.html=html(d);
  ctx.subscriptions.push(panel);
}
module.exports={open,html};
