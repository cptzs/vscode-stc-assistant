'use strict';
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const firmware=require('./stm32-firmware'),swd=require('./stm32-swd');
const section=d=>`<section id="firmware" hidden>
<article><h2>主 Flash　·　${d.flashKiB} KiB</h2>
<label><input id="autoBackup" type="checkbox"> 每次下载或 F5 写入前自动备份整片</label>
<p>保存后对当前工程生效。双读不一致、备份失败或检测到读保护时停止，不解除保护。</p>
<div class="grid">
<label>起始地址<input class="addr" id="startAddr" value="0x08000000" maxlength="12" spellcheck="false"></label>
<label>长度（字节）<input class="addr" id="sizeBytes" value="${d.flashSize}" maxlength="12" spellcheck="false"></label>
</div><p id="span"></p>
<div class="row"><button id="whole">填入整片</button><button id="capture" class="primary">备份选定范围</button>
<button id="fileCompare">对比文件…</button><button id="fileRestore">从文件恢复…</button></div>
<p>BIN 使用上方起始地址和文件实际长度。HEX 使用文件内地址。恢复前将备份整片，只擦写有差异的页。</p>
</article>
<article><div class="row"><h2>本机备份历史</h2><small id="countBackups"></small><button id="history">刷新</button><button id="openArchive">打开目录</button></div>
<label>按时间选择<select id="backups"></select></label>
<code id="backupDetails"></code>
<div class="row"><button id="compare">与芯片比较</button><button id="restore">恢复此备份…</button>
<button id="exportBin">导出 BIN</button><button id="exportHex">导出 HEX</button><button id="trash">移到回收站…</button></div>
<p>备份仅含主 Flash，按芯片唯一 ID 绑定。跨工程共享，仅保存在当前 VS Code 用户数据目录。不会自动清理。</p>
</article></section>`;
const actions=['history','capture','compare','restore','exportBin','exportHex','trash','openArchive','fileCompare','fileRestore'];
function client($,api,read,lock,actions){
  const size=Number($('sizeBytes').defaultValue);
  let entries=[];
  const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(8,'0');
  function bounds(){
    const a=Number($('startAddr').value),n=Number($('sizeBytes').value);
    const ok=Number.isSafeInteger(a)&&Number.isSafeInteger(n)&&a>=0x08000000&&n>0&&a+n<=0x08000000+size;
    $('span').textContent=ok?hex(a)+' – '+hex(a+n-1)+'　·　'+n.toLocaleString()+' B':'范围无效 · 允许 0x08000000 – '+hex(0x08000000+size-1);
    $('capture').disabled=!ok;
  }
  function control(){
    bounds();
    const m=entries.find(row=>row.id===$('backups').value);
    $('backupDetails').textContent=!m?'暂无备份':m.invalid?'备份格式异常，请检查文件。':
      hex(m.address)+' – '+hex(m.address+m.length-1)+'　·　UID '+m.uid+'\nSHA-256  '+m.sha256;
    for(const id of ['compare','restore','exportBin','exportHex'])$(id).disabled=!m||m.invalid;
    $('trash').disabled=!m;$('backups').disabled=!entries.length;
  }
  $('whole').onclick=()=>{$('startAddr').value='0x08000000';$('sizeBytes').value=String(size);bounds();};
  $('startAddr').oninput=$('sizeBytes').oninput=bounds;
  $('backups').onchange=control;
  for(const action of actions)$(action).onclick=()=>{
    const data=read();lock(true);$('status').textContent='处理中…';
    api.postMessage({action,data,id:$('backups').value,address:$('startAddr').value,length:$('sizeBytes').value});
  };
  function load(rows,active){
    if(!rows)return;
    const selected=active||$('backups').value;
    entries=rows;
    $('countBackups').textContent=rows.length+' 份';
    $('backups').replaceChildren(...rows.map(m=>new Option(new Date(+m.id.slice(0,13)).toLocaleString()+
      (m.invalid?' · 损坏':' · '+m.kindName+' · '+m.length.toLocaleString()+' B · '+m.uid.slice(-8)),m.id)));
    if(rows.some(m=>m.id===selected))$('backups').value=selected;
  }
  return {load,control};
}
const setup='('+client.toString()+')($,api,read,lock,'+JSON.stringify(actions)+')';
async function external(m,fw){
  const [uri]=await v.window.showOpenDialog({title:'选择固件',canSelectMany:false,filters:{固件:['bin','hex']}})||[];
  if(!uri)return;
  const name=uri.fsPath,stat=await fs.stat(name);
  if(uri.scheme!=='file'||!stat.isFile()||stat.size>Math.max(2*1024*1024,fw.SIZE*5)||!/\.(bin|hex)$/i.test(name))throw Error('请选择本机 BIN 或 Intel HEX 文件。');
  const raw=await fs.readFile(name);
  const spans=/\.hex$/i.test(name)?fw.parseHex(raw.toString('utf8')):[{...fw.range(m.address,raw.length),data:raw}];
  return {label:path.basename(name),spans};
}
async function execute(archive,m,c,step,options){
  const fw=firmware.forPart(archive.part);
  const {id,action}=m;
  const confirm=async(title,detail,button)=>(await v.window.showWarningMessage(title,{modal:true,detail},button))===button;
  if(!actions.includes(action))throw Error('无效的固件操作。');
  if(action==='history')return {summary:'已刷新备份列表'};
  if(action==='openArchive'){
    await fs.mkdir(archive.root,{recursive:true});
    const opened=await v.env.openExternal(v.Uri.file(archive.root));
    if(!opened)throw Error('无法打开备份目录。');
    return {summary:'已打开本机备份目录'};
  }
  if(action==='trash'){
    const target=archive.file(id);
    if(!await confirm('将这份备份移到回收站？',id+'　不会修改芯片。','移到回收站'))return;
    step.check();
    if(!(await fs.lstat(target)).isFile())throw Error('不是普通备份文件。');
    await v.workspace.fs.delete(v.Uri.file(target),{recursive:false,useTrash:true});
    return {summary:'备份已移到回收站'};
  }
  if(action==='exportBin'||action==='exportHex'){
    const {meta,data}=await archive.load(id),ext=action==='exportHex'?'hex':'bin';
    const name=archive.part+'-'+fw.hex(meta.address)+'-'+id.slice(0,13)+'.'+ext;
    const dest=await v.window.showSaveDialog({defaultUri:v.Uri.file(path.join(require('node:os').homedir(),name)),filters:{[ext.toUpperCase()]:[ext]}});
    if(!dest)return;
    if(dest.scheme!=='file'||path.extname(dest.fsPath).toLowerCase()!=='.'+ext)throw Error('请使用本机 .'+ext+' 文件。');
    step.check();
    try{await fs.writeFile(dest.fsPath,ext==='hex'?fw.intel(meta.address,data):data,{flag:'wx'});}
    catch(e){if(e.code==='EEXIST')throw Error('文件已存在，请换一个名称以保留原文件。');throw e;}
    return {summary:'已导出 '+dest.fsPath};
  }
  const manual=action==='capture',restore=['restore','fileRestore'].includes(action);
  let image;
  if(!manual){
    if(['fileCompare','fileRestore'].includes(action)){
      image=await external(m,fw);if(!image)return;
    }else{
      const {meta,data}=await archive.load(id);
      image={label:meta.id,uid:meta.uid,spans:[{address:meta.address,data}]};
    }
  }
  const area=manual?fw.range(m.address,m.length):fw.range();
  step('通过 SWD 双读 Flash · '+area.length+' B',10);
  const {snapshot}=await swd.operate('capture',c,{...area,...options,step});
  step.check();
  if(manual){
    step('保存并校验 SHA-256',85);
    const meta=await archive.save('manual',snapshot);
    return {summary:'备份成功 · '+meta.length+' B · SHA-256 '+meta.sha256,active:meta.id};
  }
  const other=image.uid&&snapshot.uid!==image.uid;
  if(other&&restore)throw Error('这份历史备份来自另一颗芯片，已取消恢复。');
  const diff=fw.diff(snapshot.data,image.spans);
  const summary=(other?'不同芯片 · ':'')+'比较 '+diff.count+' B · '+(diff.bytes?
    diff.bytes+' B 不同，涉及 '+diff.pages.length+' 页，首处 '+fw.hex(diff.first):'内容一致');
  if(!restore||!diff.bytes)return {summary};
  const last=image.spans.at(-1);
  const detail=[image.label,fw.hex(image.spans[0].address)+' – '+fw.hex(last.address+last.data.length-1),summary,
    '目标 UID '+snapshot.uid+' · 探针 '+snapshot.serial,
    image.uid?'已核对备份与目标芯片 UID。':'外部文件无法验证来源和芯片 UID，请确认固件适用于此板。',
    '会先保存整片备份，再按页擦写并复位运行。范围外字节保留。'].join('\n');
  if(!await confirm('将固件恢复到 '+archive.part+'？',detail,'确认恢复'))return;
  step('保存恢复前备份并复核目标',50);
  const result=await swd.operate('restore',c,{...options,archive,step,snapshot,spans:image.spans});
  return {summary:result.summary};
}
module.exports={section,setup,actions,execute};
