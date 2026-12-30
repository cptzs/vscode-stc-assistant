'use strict';
const {randomBytes}=require('node:crypto');
function html(){
  const nonce=randomBytes(20).toString('hex');
  return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<style nonce="${nonce}">
:root{--bg:var(--vscode-editor-background);--fg:var(--vscode-foreground);--soft:var(--vscode-descriptionForeground);
--line:var(--vscode-panel-border,#8885);--blue:var(--vscode-textLink-foreground);--hover:var(--vscode-list-hoverBackground);
--panel:color-mix(in srgb,var(--fg) 3%,var(--bg));--picked:color-mix(in srgb,var(--blue) 14%,var(--bg));--error:var(--vscode-errorForeground)}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;padding:0;color:var(--fg);background:var(--bg);font:var(--vscode-font-size,13px)/1.5 var(--vscode-font-family,sans-serif)}
button,input,select{font:inherit;color:inherit;border:1px solid var(--line);border-radius:5px;min-width:0;min-height:29px}
button{display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;background:transparent;padding:4px 10px;cursor:pointer}
button:hover:not(:disabled),.nav:hover,.file:hover{background:var(--hover)}
button.primary{color:var(--vscode-button-foreground);background:var(--vscode-button-background);border-color:transparent}
button.primary:hover:not(:disabled){background:var(--vscode-button-hoverBackground)}
button.ghost,.nav{border-color:transparent;padding:4px 6px}
button:disabled{opacity:.42;cursor:default}
input:not([type=checkbox]),select{width:100%;padding:4px 8px;background:var(--vscode-input-background);color:var(--vscode-input-foreground);text-overflow:ellipsis}
input[type=checkbox]{accent-color:var(--blue);min-height:0;width:14px;height:14px;cursor:pointer;margin:0 12px 0 2px;flex-shrink:0}
:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}
svg{display:block;height:16px;width:16px;flex:none;stroke:currentColor;fill:none;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
h1,h2{margin:0;line-height:1.5;min-width:0;font-weight:600}
h1{font-size:1.42em}h2{font-size:1.13em}
.small{font-size:.92em;color:var(--soft)}.blue{color:var(--blue)}
.row{display:flex;align-items:center;gap:6px;min-width:0}.wrap{flex-wrap:wrap}
.grow{flex:1;min-width:0}.cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
main{max-width:1380px;margin:auto;display:flex;flex-direction:column;padding:18px 20px 10px;height:100dvh;min-height:400px}
header{justify-content:space-between;margin-bottom:16px;gap:10px!important}
#titleIcon svg{width:24px;height:24px}.tag{font-size:.9em;border-radius:4px;padding:2px 7px;color:var(--blue);background:var(--picked);white-space:nowrap}
#project{max-width:min(44vw,540px)}#actions{margin-left:auto;gap:4px}
#layout{display:grid;grid-template-columns:clamp(176px,23%,260px) minmax(0,1fr);flex:1;min-height:266px;border-radius:8px;border:1px solid var(--line);overflow:hidden}
nav{background:var(--panel);padding:9px;overflow:auto;border-right:1px solid var(--line)}
nav .heading{padding:8px 0 3px 8px;margin-top:10px;border-top:1px solid var(--line);font-size:.94em;color:var(--soft);font-weight:600}
.nav{width:100%;justify-content:flex-start;text-align:left;gap:9px;min-height:32px}
.nav span{flex:1;min-width:0}.nav small{font-size:.9em;color:var(--soft);font-variant-numeric:tabular-nums}
.nav.active,.file.on,.file.on:hover{background:var(--picked)}.nav.active{color:var(--blue);font-weight:600}
.nav.drop{outline:1px dashed var(--blue);background:var(--picked)}
.nav svg{color:var(--soft)}.nav.active svg{color:inherit}#groupList svg{color:var(--blue)}
article{min-width:0;min-height:0;display:flex;flex-direction:column}
#controls{padding:14px;display:grid;gap:12px}
#mobile{display:none}
#lead{min-width:110px}#counter{white-space:nowrap}
#search{max-width:230px;min-width:100px}
#choice{margin-left:auto}#choice:empty,#selection:empty,#extras:empty{display:none}
#rows{flex:1;min-height:96px;overflow:auto;outline-offset:-2px;border-block:1px solid var(--line)}
.file,.thead,.rule{padding:0 14px;min-height:36px;display:flex;align-items:center;gap:6px;border-bottom:1px solid color-mix(in srgb,var(--line) 60%,transparent)}
.thead{position:sticky;top:0;z-index:1;min-height:32px;font-size:.93em;color:var(--soft);background:var(--panel)}
.file{cursor:default;user-select:none}
.filename{flex:1.4;display:flex;align-items:center;min-width:0;gap:9px}
.filename strong{font-weight:500}.location,.bucket{flex:1;min-width:0;color:var(--soft)}
.type{width:18px;flex:none;font-weight:600;text-align:center;font-family:var(--vscode-editor-font-family,monospace);color:var(--vscode-symbolIcon-fileForeground,var(--blue))}
.type.h{color:var(--vscode-charts-purple,#a485da)}.type.c{color:var(--blue)}.type.lib{color:var(--vscode-charts-orange)}
.thead .op,.file .op{width:28px;flex:none}
.file:not(:hover):not(:focus-within):not(.on) .op{opacity:0}
.rule{padding-block:7px;flex-wrap:wrap}.rule .grow{overflow-wrap:anywhere;min-width:80px}.rule .tag{font-variant-numeric:tabular-nums}
.math{padding:0 16px}
.math label{display:flex;align-items:center;padding:15px 0;gap:4px;cursor:pointer;border-bottom:1px solid var(--line)}
.math label:hover{background:var(--hover)}
.math .muted,.math .muted input{color:var(--vscode-disabledForeground,var(--soft));cursor:default}
.math .muted .small{color:inherit}
.math .muted:hover{background:none}
.math .tag{align-self:flex-start;margin-left:6px}
.math .desc{display:block;margin-top:3px}
.math p{margin:14px 0;line-height:1.65}
.compat{padding:0 14px 14px;overflow-wrap:anywhere}
.compat p{line-height:1.6;margin:12px 0}
.compat code{font-family:var(--vscode-editor-font-family,monospace);color:var(--vscode-textPreformat-foreground,var(--blue))}
.compat .rule{padding-inline:0;min-height:44px}.compat .grow{white-space:normal}
.compat details{padding:6px 0 8px 6px}.compat summary{cursor:pointer}
.compat .detail{padding:3px 4px 2px 15px}.compat .danger{font-weight:600}
.empty{text-align:center;margin:36px 12px;color:var(--soft);overflow-wrap:anywhere}
#bottom{padding:10px 14px;min-height:52px}#selection{margin-left:auto;justify-content:flex-end}
#message{min-height:26px;padding:8px 0 0;overflow-wrap:anywhere}#message.bad,.danger{color:var(--error)}
dialog{width:min(410px,94vw);padding:20px;border-radius:8px;border:1px solid var(--line);color:inherit;background:var(--bg);box-shadow:0 10px 35px #0003}
dialog::backdrop{background:#0006}dialog label{display:grid;gap:5px;margin-top:12px}#detail{margin:10px 0;overflow-wrap:anywhere;white-space:pre-line;max-height:25vh;overflow:auto}
dialog footer{justify-content:flex-end;margin-top:18px}#localError{color:var(--error);margin-top:8px}
body.vscode-dark,body.vscode-high-contrast{color-scheme:dark}
@media(max-width:755px){.bucket{display:none}}
@media(max-width:850px){main{padding:12px 10px 6px}#controls{padding:10px}#bottom{padding:8px 10px}.row{gap:4px}}
@media(max-width:695px){nav{display:none}#layout{grid-template-columns:minmax(0,1fr)}#mobile{display:flex}#mobile select{flex:1}#project{max-width:54vw}#actions{margin-left:0}header{margin-bottom:8px;flex-wrap:wrap}#lead{min-width:70px}.file,.thead,.rule{padding-inline:9px}button{padding-inline:7px}}
@media(max-width:465px){main{height:auto;min-height:99dvh;padding:10px 6px}#layout{min-height:440px}#rows{max-height:58vh}.location{flex:.72}#search{max-width:none}.file,.thead{gap:2px}.file input,.thead input{margin-right:6px}.filename{gap:3px}#bottom{align-items:flex-start}#selection{margin-left:0;justify-content:flex-start}#choice{margin-left:0}#project{max-width:40vw}}
</style></head><body>
<main>
<header class="row"><div class="row grow"><span class="blue" id="titleIcon"></span><h1 id="project" class="cut">工程管理</h1><span id="editName"></span><span class="tag" id="chip" hidden></span></div><div class="row wrap" id="actions"></div></header>
<section id="layout">
<nav aria-label="工程范围"><div id="shortcuts"></div>
<div class="row heading"><span class="grow">文件分组</span><span id="groupAdd"></span></div><div id="groupList"></div>
<div class="row heading"><span class="grow">工程目录</span><span id="folderAdd"></span></div><div id="dirs"></div></nav>
<article>
<section id="controls">
<div class="row wrap" id="mobile"><select id="scope" aria-label="选择分组或目录"></select><div class="row" id="miniActions"></div></div>
<div class="row wrap"><div id="lead" class="row grow"><h2 class="cut" id="title">工程文件</h2><span class="small" id="counter"></span></div><div class="row wrap" id="extras"></div></div>
<div id="bar" class="row wrap"><input type="search" aria-label="搜索文件或路径" placeholder="搜索文件或路径" id="search" class="grow"><div class="row wrap" id="choice"></div></div>
</section>
<div id="rows" tabindex="0" aria-label="文件列表"></div>
<div class="row wrap" id="bottom"><span id="hint" class="small"></span><div id="selection" class="row wrap"></div></div>
</article></section>
<div id="message" class="small" role="status" aria-live="polite">正在读取工程…</div>
</main>
<dialog id="dialog" aria-labelledby="dialogTitle"><h2 id="dialogTitle"></h2><div id="detail" class="small"></div><div id="fields"></div>
<div id="localError" role="alert"></div><footer class="row"><button id="cancel">取消</button><button id="ok" class="primary">确定</button></footer></dialog>
<script nonce="${nonce}">(${client.toString()})();</script></body></html>`;
}
module.exports={html};
function client(){
  const vscode=acquireVsCodeApi(),$=id=>document.getElementById(id);
  const paths={
    project:'M3 19V5h7l2 3h9v11z M7 12h10 M7 15h6',
    folder:'M3 19V5h7l2 3h9v11z',group:'M12 3 2 8l10 5 10-5z M2 12l10 5 10-5 M2 16l10 5 10-5',
    add:'M12 5v14 M5 12h14',edit:'M4 16 16 4l4 4L8 20H4z M13 7l4 4',
    up:'m6 14 6-6 6 6',down:'m6 10 6 6 6-6',arrow:'M4 12h15 M13 6l6 6-6 6',
    refresh:'M20 10a8 8 0 1 0 0 5 M20 4v6h-6',
    file:'M5 3h9l5 5v13H5z M14 3v5h5 M8 13h8 M8 16h6',
    remove:'M5 12h14',restore:'M4 5v6h6 M4 11a8 8 0 1 1 1 6',
    cross:'m6 6 12 12 M6 18 18 6',code:'m8 6-6 6 6 6 M16 6l6 6-6 6 M14 3l-4 18',
    link:'M10 14a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2 M14 10a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
    offline:'M6 5H3v15h18V5h-3 M12 3v12 M7 10l5 5 5-5',
    warn:'M12 3 2 20h20z M12 9v5 M12 17v.2',export:'M4 11v9h16v-9 M12 15V3 M7 8l5-5 5 5',
    chip:'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
    toolbox:'M3 7h18v13H3z M9 7V4h6v3 M3 12h18 M12 11v3'
  };
  function icon(k){
    const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
    s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');p.setAttribute('d',paths[k]);s.append(p);return s;
  }
  function el(tag,cls='',text){
    const e=document.createElement(tag);e.className=cls;
    if(text!==undefined)e.textContent=text;
    return e;
  }
  function button(container,label,key,fn,cls='',tip,disabled=false){
    const b=el('button',cls);if(key)b.append(icon(key));if(label)b.append(document.createTextNode(label));
    b.title=tip||label;b.setAttribute('aria-label',tip||label);b.disabled=disabled;b.onclick=e=>{e.stopPropagation();fn();};
    (typeof container==='string'?$(container):container).append(b);return b;
  }
  const mini=(c,k,title,fn,disabled)=>button(c,'',k,fn,'ghost',title,disabled);
  const clear=(...ids)=>ids.forEach(id=>$(id).replaceChildren());
  const base=f=>f.split('/').at(-1),parent=f=>f.includes('/')?f.slice(0,f.lastIndexOf('/')):'.';
  const folderName=d=>d==='.'?'工程根目录':d;
  const msg=(s,bad=false)=>{$('message').textContent=s;$('message').classList.toggle('bad',bad);};
  let data,view=['all'],busy=false,files=[],sel=new Set(),map=new Map(),last='',dragging,commit;
  const type=()=>view[0],value=()=>view[1],inGroup=()=>type()==='group'?value():'';
  const folder=()=>type()==='folder'?value():'.';
  const choose=(v)=>{
    if(type()==='compatibility'||v[0]==='compatibility')msg('');
    view=v;sel.clear();last='';$('search').value='';render();
  };
  function post(action,args={}){
    if(busy)return;
    busy=true;$('layout').inert=true;$('actions').inert=true;$('editName').inert=true;
    msg('正在处理…');vscode.postMessage({action,stamp:data?.stamp,...args});
  }
  const fields=(label,key,options,selected)=>({label,key,options,selected});
  const text=(label,selected='',selectExt=false)=>({label,key:'name',selected,selectExt});
  const folders=()=>fields('存放目录','folder',data.folders.map(d=>[d,folderName(d)]),folder());
  const groups=(chosen=inGroup())=>fields('文件分组','group',[['','未分组'],...data.groups.map(g=>[g.name,g.name])],chosen);
  function dialog(title,detail,inputs,submit,ok='确定'){
    $('dialogTitle').textContent=title;$('detail').textContent=detail;$('localError').textContent='';
    $('ok').textContent=ok;clear('fields');
    const nodes=inputs.map(f=>{
      const label=el('label','',f.label),input=el(f.options?'select':'input');
      if(f.options)for(const [id,name] of f.options)input.add(new Option(name,id));
      else{input.autocomplete='off';input.maxLength=120;input.spellcheck=false;}
      input.value=f.selected??'';input.name=f.key;label.append(input);$('fields').append(label);return input;
    });
    commit=()=>{
      const args={};
      for(const n of nodes){
        if(n.tagName==='INPUT'&&!n.value.trim()){$('localError').textContent='请填写名称。';n.focus();return;}
        args[n.name]=n.tagName==='INPUT'?n.value.trim():n.value;
      }
      $('dialog').close();submit(args);
    };
    $('dialog').showModal();
    const focus=nodes.find(n=>n.tagName==='INPUT')||nodes[0]||$('cancel');focus.focus();
    if(focus.tagName==='INPUT')focus.setSelectionRange(0,inputs.find(f=>f.selectExt)?focus.value.lastIndexOf('.'):focus.value.length);
  }
  $('cancel').onclick=()=>$('dialog').close();$('ok').onclick=()=>commit();
  $('dialog').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.target.tagName==='INPUT'){e.preventDefault();commit();}};
  const confirm=(title,detail,ok,submit)=>dialog(title,detail,[],submit,ok);
  function newGroup(){dialog('新建分组','分组可容纳不同目录的文件，不改变编译顺序。',[text('分组名称')],x=>post('newGroup',x),'新建');}
  function newFolder(){dialog('新建文件夹','在磁盘上创建工程子目录。',[folders(),text('文件夹名称')],x=>post('newFolder',x),'新建');}
  function newFile(){
    dialog('新建文件','文件会自动加入工程，头文件所在目录会加入搜索路径。',[
      fields('文件类型','kind',[['newC','C 源文件  .c'],['newH','头文件  .h'],['module','成对模块  .c + .h']],'newC'),
      text('名称（可省略扩展名）'),folders(),groups()],({kind,...x})=>post(kind,x),'新建');
  }
  function addFile(){
    if(type()==='folder')return post('add',{folder:folder()});
    dialog('添加已有文件','可多选 .c、.h 和 .lib。工程内的文件保留原位置，工程外文件和 build 下的静态库会复制到下方目录。同名文件不会被覆盖。',
      [fields('复制到','folder',folders().options,folder()),groups()],x=>post('add',x),'选择文件…');
  }
  function rename(){
    const f=[...sel][0];
    dialog('重命名文件',f+'\n同步更新工程引用和直接写出文件名的 #include。',[text('新文件名',base(f),true)],x=>post('renameFile',{file:f,...x}),'重命名');
  }
  function remove(){
    const files=[...sel];
    confirm('从工程移除 '+files.length+' 个文件？','原文件保留在磁盘上。源文件和头文件可在“已排除”恢复，静态库可在“未加入”重新链接。\n\n'+files.join('\n'),'从工程移除',()=>post('remove',{files}));
  }
  const assign=(group,files=[...sel])=>post('assign',{group,files});
  function move(){
    if(!data.groups.length){
      const files=[...sel];
      return dialog('新建分组并移动','为已选 '+files.length+' 个文件创建分组。',[text('分组名称')],x=>post('newGroup',{...x,files}),'新建并移动');
    }
    const first=map.get([...sel][0]);
    dialog('移至分组','更新所选 '+sel.size+' 个文件的归属，保留磁盘路径。',[groups(first||'')],x=>assign(x.group),'移动');
  }
  function checkbox(label,checked,fn){
    const input=el('input');input.type='checkbox';input.checked=checked;
    input.setAttribute('aria-label',label);input.onclick=e=>e.stopPropagation();input.onchange=()=>fn(input.checked);return input;
  }
  function listActions(){
    const a=type(),g=inGroup(),f=folder();
    clear('extras','choice','selection');
    if(g){
      const i=data.groups.findIndex(x=>x.name===g);
      mini('extras','up','分组上移',()=>post('sortGroup',{group:g,by:-1}),i===0);
      mini('extras','down','分组下移',()=>post('sortGroup',{group:g,by:1}),i===data.groups.length-1);
      mini('extras','edit','重命名分组',()=>dialog('重命名分组','',[text('分组名称',g)],x=>post('renameGroup',{group:g,...x})));
      mini('extras','cross','删除分组',()=>confirm('删除分组“'+g+'”？','组内文件会转为未分组，仍参与工程编译。','删除分组',()=>post('dropGroup',{group:g})));
    }
    if(a==='folder'&&f!=='.'){
      const has=data.includes.includes(f);
      button('extras',has?'移出搜索路径':'加入搜索路径','link',()=>post(has?'uninclude':'include',{folder:f}),'ghost');
      mini('extras','edit','重命名文件夹',()=>dialog('重命名文件夹','会修改磁盘上的文件夹名及相关引用。请先保存修改。',[text('新名称',base(f))],x=>post('renameFolder',{folder:f,...x})));
      mini('extras','cross','删除空文件夹',()=>confirm('删除空文件夹“'+f+'”？','仅删除磁盘上的空目录，并移除对应的头文件搜索路径。','删除空文件夹',()=>post('deleteFolder',{folder:f,confirmed:true})));
    }
    if(['all','folder','ungrouped','group'].includes(a)){
      button('choice','新建','add',newFile,'','新建 .c、.h 或成对模块');
      button('choice','添加文件','folder',addFile,'primary','可多选 .c、.h、.lib，外部文件会复制到所选目录');
    }
    if(a==='includes')button('choice','添加目录','add',()=>dialog('添加头文件目录','按列表从上到下搜索。',[folders()],x=>post('include',x)),'primary');
    if(a==='inactive')button('choice','添加文件','folder',addFile);
  }
  function sync(){
    clear('selection');
    const list=[...sel],n=list.length,a=type();
    const header=$('rows').querySelector('.thead input');
    if(header){header.checked=n===files.length;header.indeterminate=n>0&&n<files.length;}
    for(const [i,row] of $('rows').querySelectorAll('.file').entries()){
      const checked=sel.has(files[i]);row.classList.toggle('on',checked);row.querySelector('input').checked=checked;
    }
    const hints={includes:'按顺序搜索头文件，移除路径不会删除目录。',missing:'移除失效引用，或从原位置补回文件。',excluded:'移除排除规则前，请确认匹配范围。',inactive:'勾选后可加入编译或链接。'};
    $('hint').textContent=n?'已选 '+n+' 项':hints[a]||(a==='folder'?'显示本级文件。外部文件将复制到此目录。':'双击打开 · F2 改名 · Del 移除');
    if(!n)return;
    if(n===1&&a!=='excluded')button('selection','磁盘删除','cross',()=>post('trashFile',{file:list[0]}),'danger','从磁盘删除所选文件，需要确认');
    if(a==='excluded')button('selection','恢复排除项','restore',()=>post('restore',{files:list}),'primary');
    else if(a==='inactive')button('selection','加入工程','add',()=>post('enroll',{files:list}),'primary');
    else{
      const group=inGroup(),file=list[0];
      if(group&&n===1){
        const i=files.indexOf(file),filtered=!!$('search').value;
        mini('selection','up','文件上移',()=>post('sortFile',{group,file,by:-1}),filtered||!i);
        mini('selection','down','文件下移',()=>post('sortFile',{group,file,by:1}),filtered||i===files.length-1);
      }
      if(data.target.startsWith('STC32')&&list.every(f=>/\.c$/i.test(f)))
        button('selection','建库','toolbox',()=>post('buildLib',{files:list}),'','用所选 C 文件生成静态库');
      button('selection','分组','group',move,'','移动到分组');
      if(n===1)button('selection','重命名','edit',rename);
      button('selection','移除','remove',remove,'','从工程移除，保留磁盘文件');
    }
  }
  function renderAcceleration(){
    files=[];sel.clear();clear('selection','choice','extras');
    const rows=data.acceleration,box=el('div','math'),blocked=!!data.unsupportedCLI;
    $('counter').textContent=blocked?'编译器未适配':rows.filter(x=>x.enabled).length+' / '+rows.filter(x=>x.supported).length+' 项已启用';
    $('hint').textContent=blocked?'请在编译器管理中选择 CLI 0.93。':'按工程自动保存，下次编译生效。';
    button('extras','恢复默认','restore',()=>post('acceleration',{key:'defaults'}),'ghost','启用芯片支持的所有运算',blocked||rows.every(x=>x.enabled===x.supported));
    if(blocked)box.append(el('p','small','当前 CLI '+data.unsupportedCLI+' 使用编译器默认设置。'));
    for(const item of rows){
      const available=item.supported&&!blocked;
      const row=el('label',available?'':'muted'),text=el('span','grow');
      const input=el('input');input.type='checkbox';input.checked=available&&item.enabled;input.disabled=!available;
      input.setAttribute('aria-label',item.label);
      input.onchange=()=>post('acceleration',{key:item.key,enabled:input.checked});
      text.append(el('strong','',item.label),el('span','desc small',item.detail));
      row.append(input,text,el('span',available?'tag':'small',item.supported?item.unit:'不支持'));
      box.append(row);
    }
    const small=rows[0].unit==='MDU16';
    box.append(el('p','small','使用官方 CLI 0.93 编译工程时自动生效，无需改写 C 代码。编译消息显示实际生成的指令。'));
    if(rows[0].unit==='DSP32')box.append(el('p','small','DSP32 使用默认寄存器组。若程序自行修改 DPUCFG 的 CDRS，请保留默认值 5 或关闭整数加速。'));
    if(small)box.append(el('p','small','MDU16 运算期间会短暂关闭中断。若程序自行操作 MDU16 或对中断延迟敏感，请取消勾选。'));
    else if(rows[1].supported)box.append(el('p','small','浮点运算的舍入和特殊值可能与软件库有差异。需要对照时，可单独关闭对应选项。'));
    $('rows').replaceChildren(box);
  }
  function renderCompatibility(){
    files=[];sel.clear();clear('selection','choice','extras');
    const plan=data.compatibility,box=el('section','compat');
    $('rows').replaceChildren(box);
    $('counter').textContent=plan?plan.files.length+' 个文件':'';
    $('hint').textContent=plan?'确认前不写入文件。':'仅扫描当前工程的源文件与头文件。';
    const preview=()=>post('compatPreview');
    const intro=el('p','small');
    intro.append('让微软 C/C++ 识别特殊声明。编译时保留原中断号、寄存器组和位地址。');
    box.append(intro);
    if(!plan){
      const example=el('p','row wrap');
      example.append(el('code','','void Tick(void) interrupt 1 using 2'),icon('arrow'),el('code','','void Tick(void) INTERRUPT(1) USING(2)'));
      box.append(example,el('p','small','按需添加或升级原版 stc_compat.h。先预览文件清单和差异，再决定是否应用。'));
      button('selection','预览转换','code',preview,'primary');
      return;
    }
    const {token,files:changes,issues}=plan,blocked=issues.some(i=>i.blocking);
    button('extras','重新预览','refresh',preview,'ghost');
    if(changes.length){
      box.append(el('p','',plan.count?'将转换 '+plan.count+' 处声明。':'仅补充兼容头文件或引用。'));
      changes.forEach((f,index)=>{
        const row=el('div','rule');
        row.append(el('span','tag',f.create?'新增':'修改'),el('strong','grow',f.path));
        button(row,'查看差异','code',()=>post('compatDiff',{token,index}),'ghost','查看 '+f.path+' 的差异');
        box.append(row);
        if(f.changes?.length){
          const detail=el('details','small');
          detail.append(el('summary','',f.changes.length+' 项变更'));
          for(const c of f.changes)detail.append(el('div','detail',(c.line?'第 '+c.line+' 行　':'')+c.message));
          box.append(detail);
        }
      });
    }else if(!issues.length)box.append(el('p','','当前工程无需转换，未修改文件。'));
    if(issues.length){
      box.append(el('p',blocked?'danger':'',blocked?'存在冲突，无法应用。请处理后重新预览。':'以下内容保持原样，请手动核对。'));
      for(const i of issues)box.append(el('div','detail '+(i.blocking?'danger':'small'),
        i.path+(i.line?' · 第 '+i.line+' 行':'')+'　'+i.message));
    }
    const canApply=changes.length&&!blocked;
    button('selection',canApply?'取消':'关闭预览',null,()=>post('compatCancel',{token}));
    if(canApply)button('selection','应用转换','edit',()=>post('compatApply',{token}),'primary');
  }
  function renderFiles(){
    const a=type(),g=inGroup(),isRule=['includes','missing'].includes(a),canEdit=!['excluded','inactive'].includes(a);
    const raw=a==='includes'?data.includes:a==='missing'?data.missing:a==='inactive'?data.inactive:a==='excluded'?data.excluded:
      a==='folder'?data.files.filter(f=>parent(f)===folder()):g?groupFiles(g):a==='ungrouped'?data.files.filter(f=>!map.has(f)):data.files;
    const query=$('search').value.trim().toLowerCase();
    files=raw.filter(f=>(f.name||f).toLowerCase().includes(query));
    const visible=new Set(files);sel=new Set([...sel].filter(x=>visible.has(x)));
    $('counter').textContent=query?files.length+' / '+raw.length:raw.length+' 项';
    const rows=$('rows'),frag=document.createDocumentFragment();
    if(!files.length)frag.append(el('div','empty',query?'未找到匹配项':({
      group:'此分组暂无文件，可添加已有文件，或从全部文件拖入。',folder:'此目录下没有工程文件。',includes:'尚未添加头文件搜索目录。',
      missing:'没有失效引用。',inactive:'没有可加入的文件。',excluded:'没有排除项。'
    })[a]||'暂无文件，可新建或添加已有文件。'));
    if(!isRule&&files.length){
      const head=el('div','thead');
      head.append(checkbox('全选当前列表',false,on=>{sel=new Set(on?files:[]);sync();}),
        el('span','filename',a==='excluded'?'文件或匹配规则':'文件名'));
      if(a!=='excluded')head.append(el('span','location','所在目录'),el('span','bucket','分组'),el('span','op'));
      frag.append(head);
    }
    const chooseRow=(f,on)=>{if(on)sel.add(f);else sel.delete(f);last=f;sync();};
    files.forEach((f,i)=>{
      if(isRule){
        const row=el('div','rule');
        if(a==='includes'){
          const j=data.includes.indexOf(f);
          row.append(el('span','tag',j+1),el('span','grow',folderName(f)));
          const act=(action,by)=>post(action,{folder:f,by});
          mini(row,'up','上移',()=>act('sortInclude',-1),!j);
          mini(row,'down','下移',()=>act('sortInclude',1),j===data.includes.length-1);
          button(row,'移除',null,()=>act('uninclude'));
        }else{
          row.append(el('span','tag',f.field),el('span','grow',f.name));
          button(row,'移除失效引用',null,()=>post('forget',f));
        }
        frag.append(row);return;
      }
      const row=el('div','file'),label=el('span','filename'),ext=f.split('.').at(-1).toLowerCase();
      row.title=f;row.append(checkbox(f,false,on=>chooseRow(f,on)),label);
      if(a==='excluded')label.append(el('span','cut',f));
      else{
        label.append(el('span','type '+ext,ext==='lib'?'L':ext.toUpperCase()),el('strong','cut',base(f)));
        row.append(el('span','location cut',parent(f)==='.'?'根目录':parent(f)),el('span','bucket cut',map.get(f)||'—'));
        if(canEdit){
          mini(row,'edit','重命名 '+base(f),()=>{sel=new Set([f]);sync();rename();}).classList.add('op');
          row.draggable=true;
          row.ondragstart=e=>{
            dragging=sel.has(f)?[...sel]:[f];e.dataTransfer.setData('text/plain',dragging.join('\n'));e.dataTransfer.effectAllowed='move';
          };
          row.ondragend=()=>{dragging=null;};
        }else row.append(el('span','op'));
        row.ondblclick=e=>{if(!e.target.closest('input,button'))post('open',{file:f});};
      }
      row.onclick=e=>{
        const j=files.indexOf(last);
        if(e.shiftKey&&j>=0){sel=new Set(files.slice(Math.min(i,j),Math.max(i,j)+1));sync();}
        else if(e.ctrlKey||e.metaKey)chooseRow(f,!sel.has(f));
        else {sel=new Set([f]);last=f;sync();}
        rows.focus({preventScroll:true});
      };
      frag.append(row);
    });
    rows.replaceChildren(frag);sync();
  }
  function groupFiles(g){
    return data.groups.find(x=>x.name===g)?.files||[];
  }
  function render(){
    clear('editName','actions','dirs','shortcuts','groupList','scope','groupAdd','folderAdd','miniActions');
    mini('actions','refresh','刷新工程',()=>post('refresh'));
    button('actions','stc.json','code',()=>post('config'),'ghost','编辑 stc.json');
    $('chip').hidden=!data;$('layout').inert=!data;
    if(!data){
      $('project').textContent='工程管理';clear('rows','selection','extras','choice');$('rows').append(el('div','empty','无法读取工程，请检查 stc.json 后刷新。'));
      $('hint').textContent='';$('counter').textContent='';return;
    }
    $('project').textContent=data.name;$('project').title=data.root;$('chip').textContent=data.target;
    mini('editName','edit','重命名工程',()=>dialog('重命名工程','更新显示名与网页工程导出名称，保留本地文件夹名。',[text('工程名称',data.name)],x=>post('renameProject',x)));
    button('actions','导出','export',()=>post('export'),'ghost','导出网页工程');
    mini('groupAdd','add','新建分组',newGroup);mini('folderAdd','add','新建文件夹',newFolder);
    button('miniActions','分组','add',newGroup,'','新建分组');button('miniActions','目录','add',newFolder,'','新建文件夹');
    map=new Map();
    for(const g of data.groups)for(const f of g.files)map.set(f,g.name);
    let title;
    const link=(id,label,key,dest,count)=>{
      const b=button(id,'',key,()=>choose(dest),'nav',label);
      b.append(el('span','cut',label));if(count!==undefined)b.append(el('small','',count));
      const active=dest[0]===type()&&dest[1]===value();
      b.classList.toggle('active',active);
      if(active)title=label;
      $('scope').add(new Option((({folder:'目录 · ',group:'分组 · '})[dest[0]]||'')+label,JSON.stringify(dest),false,active));
      if(['group','ungrouped'].includes(dest[0])){
        b.ondragover=e=>{if(dragging){e.preventDefault();b.classList.add('drop');}};
        b.ondragleave=()=>b.classList.remove('drop');
        b.ondrop=e=>{e.preventDefault();b.classList.remove('drop');if(dragging)assign(dest[1]||'',dragging);dragging=null;};
      }
    };
    link('shortcuts','全部文件','file',['all'],data.files.length);
    link('shortcuts','硬件加速','chip',['acceleration']);
    link('shortcuts','兼容宏转换','code',['compatibility']);
    link('shortcuts','未加入','offline',['inactive'],data.inactive.length);
    link('shortcuts','已排除','restore',['excluded'],data.excluded.length);
    link('shortcuts','头文件路径','link',['includes'],data.includes.length);
    if(data.missing.length)link('shortcuts','失效引用','warn',['missing'],data.missing.length);
    link('groupList','未分组','group',['ungrouped'],data.files.length-map.size);
    for(const g of data.groups)link('groupList',g.name,'group',['group',g.name],g.files.length);
    for(const d of data.folders)link('dirs',folderName(d),'folder',['folder',d]);
    if(!title)return choose(['all']);
    $('title').textContent=title;$('title').title=title;
    const math=type()==='acceleration',compat=type()==='compatibility';
    $('bar').hidden=math||compat;$('miniActions').hidden=math||compat;
    $('rows').setAttribute('aria-label',math?'硬件加速设置':compat?'兼容宏转换':'文件列表');
    if(compat)return renderCompatibility();
    if(math)return renderAcceleration();
    listActions();renderFiles();
  }
  $('titleIcon').append(icon('project'));
  $('scope').onchange=()=>choose(JSON.parse($('scope').value));
  $('search').oninput=()=>{last='';renderFiles();};
  document.addEventListener('keydown',e=>{
    if(['acceleration','compatibility'].includes(type())||e.isComposing||busy||!data||$('dialog').open||e.target.closest('select,input:not([type=checkbox]),textarea'))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'&&!['missing','includes'].includes(type())){
      e.preventDefault();sel=new Set(files);sync();return;
    }
    if(e.key==='Escape'){sel.clear();sync();return;}
    if(!sel.size||!['group','all','folder','ungrouped'].includes(type()))return;
    if(e.key==='F2'&&sel.size===1){e.preventDefault();rename();}
    if(e.key==='Delete'){e.preventDefault();remove();}
    if(e.key==='Enter'&&sel.size===1&&!e.target.closest('button')){e.preventDefault();post('open',{file:[...sel][0]});}
  });
  window.addEventListener('message',e=>{
    const m=e.data;if(m?.type!=='state')return;
    if(m.passive&&(busy||(m.data?.stamp===data?.stamp&&m.data?.unsupportedCLI===data?.unsupportedCLI)))return;
    if($('dialog').open&&m.data?.stamp!==data?.stamp)$('dialog').close();
    busy=false;$('actions').inert=false;$('editName').inert=false;
    data=m.data;
    if(m.view||m.selected){$('search').value='';last='';sel=new Set(m.selected||[]);}
    if(m.view)view=m.view;
    render();
    const reminder=data?.missing.length?'请先检查失效引用。':data&&!data.files.some(f=>/\.c$/i.test(f))?'编译前请先添加 C 源文件。':'';
    msg(m.error||[m.note,reminder].filter(Boolean).join(' ')||(type()==='compatibility'?'':'修改自动保存到 stc.json'),!!m.error);
  });
  post('ready');
}

