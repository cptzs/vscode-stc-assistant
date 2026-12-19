'use strict';
const v = require('vscode');
const project = require('./project');
const path = require('node:path');
const compiler = require('./compiler');
const { workspace, languages, window } = v;
const id='stc-c',intel=require('./intelligence');
const selector=[id,'c','cpp'].map(language=>({scheme:'file',language}));
const keyOf = name => process.platform === 'win32' ? name.toLowerCase() : name;
const uriOf = (dir, file) => v.Uri.file(path.join(dir, file));
const docOf = name => workspace.textDocuments.find(d => d.uri.scheme === 'file' && keyOf(d.fileName) === keyOf(name));

// 只在缓存中检查正在编辑的内容。
function snapshot(dir) {
  return project.snapshot(dir,full=>{
    const doc=docOf(full);
    return doc?.isDirty ? doc.getText() : undefined;
  });
}

function collect(dir, snap, raw, error, memory, notices=[]) {
  const entries = new Map();
  const files = new Map(snap.files.map(f=>[keyOf(f.path),f]));
  const first = snap.files[0];
  function push(file,line,column,msg,level) {
    const lines = file.content.split(/\r?\n/);
    let at = Math.min(Math.max(0,line-1),lines.length-1);
    // The compiler sometimes counts preprocessed lines. Use its original
    // source snippet only when it identifies one unambiguous source line.
    const hint=/这一行[：:]\s*([^\r\n]*?)(?:）|$)/.exec(msg)?.[1]?.trim();
    if(hint&&lines[at].trim()!==hint){
      const candidates=lines.flatMap((row,i)=>row.trim()===hint?[i]:[]);
      if(candidates.length===1)at=candidates[0];
    }
    if(/缺少\s*['"]?;/.test(msg)&&hint&&lines[at].trim()===hint){
      const brace=lines[at].lastIndexOf('}');
      if(brace>0&&/[^;{}\s]\s*$/.test(lines[at].slice(0,brace)))column=brace+1;
      else if(at>0&&/[^;{}\s]\s*$/.test(lines[at-1])){at--;column=lines[at].trimEnd().length;}
    }
    const row = lines[at];
    let start = column ? Math.max(0,column-1) : Math.max(0,row.search(/\S/));
    const symbol = /(?:标识符|未定义的变量或寄存器)[:：]\s*(\w+)/.exec(msg)?.[1];
    if (symbol && row.includes(symbol)) start = row.indexOf(symbol);
    if (/位号/.test(msg) && /\^\s*\d+/.test(row)) start = row.indexOf('^')+1;
    start = Math.min(start,Math.max(0,row.length-1));
    const word = row.slice(start).match(/^\s*\w+/)?.[0];
    const end = column || symbol || /位号/.test(msg) ? start+(word?.length || 1) : Math.max(start+1,row.length);
    const severity = level ?? v.DiagnosticSeverity.Error;
    const list = entries.get(file.path) || [];
    if (list.some(d=>d.range.start.line===at && d.severity===severity && (severity===v.DiagnosticSeverity.Error || d.message===msg))) return;
    const d = new v.Diagnostic(new v.Range(at,start,at,end),msg,severity);
    d.source='STC助手';
    list.push(d);
    entries.set(file.path,list);
  }
  const cfg = {path:'stc.json',content:docOf(path.join(dir,'stc.json'))?.getText() || ''};
  if (error) {
    const body = raw.split(/编译失败[:：]\s*/).at(-1).trim();
    for (const line of body.split(/\r?\n/)) {
      const m = /^(?:(.+?\.[ch])\s*)?第\s*(\d+)\s*行(?:第\s*(\d+)\s*列)?\s*[:：]\s*(.+)$/i.exec(line.trim());
      if (!m) continue;
      const header=/找不到头文件\s*[<"]([^>"]+)/.exec(m[4])?.[1];
      const culprit=header&&snap.files.find(f=>f.dependencies?.some(d=>d.line===Number(m[2])&&project.key(d.name)===project.key(header)));
      const file = m[1] ? files.get(project.key(m[1])) : culprit||first;
      if (file) push(file, +m[2], Number(m[3]), m[4].split(' ｜ ')[0]);
    }
    if (!entries.size) {
      const msg = (body || error.message).split(/\r?\n/)[0].slice(0,540);
      push(/内存|超限|容量|溢出|stc\.json|warnAtBytes|不支持的 STC/.test(msg) ? cfg : first,1,0,msg);
    }
  } else {
    const warn = raw.split(/^告警 \d+ 条[:：]\s*$/m)[1]?.split(/^提示 \d+ 条/m)[0] || '';
    for (const w of warn.split(/\r?\n/).filter(s=>s.includes('⚠'))) {
      const msg = w.replace(/^[\s⚠️]+/u,'').trim();
      // CLI 0.93 also reports whole-program warnings, even for guarded divisions.
      // Keep them in the build card without inventing a source location.
      const loc = /^(?:(.+?\.[ch])\s+)?第\s*(\d+)\s*行/i.exec(msg);
      const file = loc?.[1] ? files.get(project.key(loc[1])) : snap.config.sources.length===1 && first;
      const line = Number(loc?.[2]);
      if (file && line>0 && line<=file.content.split(/\r?\n/).length) {
        push(file,line,0,msg,v.DiagnosticSeverity.Warning);
      } else {
        const summary=/^运行期除法\/取模（(\d+)\s*处）的除数可能为 0/.exec(msg);
        notices.push(summary?'有 '+summary[1]+' 处运行时除法或取余。请确认除数非零，已判零的代码也可能收到此提醒。':msg);
      }
    }
    for (const msg of memory.warnings) {
      const line = cfg.content.split(/\r?\n/).findIndex(s=>s.includes('"'+msg.split(' ')[0].toLowerCase()+'"')) + 1;
      push(cfg,line||1,0,msg,v.DiagnosticSeverity.Warning);
    }
  }
  return Array.from(entries, ([file,items])=>[uriOf(dir,file),items]);
}

const tips = {
  bit:'单个位变量，例如 bit ready;',
  sbit:'位别名，例如 sbit LED = P1^0; 位号为 0 到 7。',
  sfr:'特殊功能寄存器。芯片头文件已定义常用寄存器。',
  data:'直接寻址数据区', idata:'8051 间接寻址数据区',
  edata:'STC32 内部扩展数据区', xdata:'扩展数据区，适合较大的缓冲区。',
  code:'程序存储区，适合只读表。', interrupt:'中断服务函数声明，例如 void tick(void) interrupt 1',
  EA:'总中断允许位', ET0:'定时器 0 中断允许位', TR0:'定时器 0 启动位', P1:'端口 1', P10:'端口 P1.0'
};
function attach(context, tools, output, locate) {
  const roots=new Map(),previous=new Map(),switching=new Set();
  const cpp=require('./cpp').create(context,locate);
  let cppWarning=false;
  function backend(){
    void cpp.start().catch(err=>{
      if(!cppWarning)output.appendLine('C/C++ 配置未接入，继续本地 STC 诊断。'+err.message);
      cppWarning=true;
    });
  }
  function label(dir,kind,text,detail){
    const mode=require('./upgrade').options(workspace,v.Uri.file(dir)).get('check','typing');
    const title=mode==='typing'?'实时诊断':mode==='save'?'保存时诊断':'手动诊断';
    output.diagnosis?.(dir,{kind,text,detail,title});
  }
  function verdict(dir,entries){
    state(dir).verdict=entries;updateCounts(dir,entries);
  }
  function updateCounts(dir,entries){
    const stc=entries.flatMap(([uri,items])=>filtered(uri,items));
    const native=[];
    if(cpp.installed)for(const doc of workspace.textDocuments){
      if(roots.get(keyOf(doc.fileName))!==dir||!['c','cpp'].includes(doc.languageId))continue;
      for(const d of languages.getDiagnostics(doc.uri)){
        if(d.source==='C/C++'&&d.severity<=v.DiagnosticSeverity.Warning)native.push(d);
      }
    }
    const all=stc.concat(native).sort((a,b)=>a.severity-b.severity);
    const errors=all.filter(x=>x.severity===v.DiagnosticSeverity.Error).length;
    const prefix=native.length&&!stc.length?'C/C++ · ':'';
    label(dir,errors?'error':all.length?'warn':'ok',prefix+(errors?errors+' 个错误':all.length?all.length+' 个警告':'无错误'),
      all.length?all[0].source+' · '+all[0].message:'STC 编译器已检查当前工程');
  }
  const diagnostics = languages.createDiagnosticCollection('stc-assistant');
  const sessions = new Map();
  const mem = window.createStatusBarItem(v.StatusBarAlignment.Left,64);
  mem.command = 'stcAssistant.check';
  const cache = path.join((context.storageUri || context.globalStorageUri).fsPath,'syntax');
  let disposed = false;
  const current = () => window.activeTextEditor?.document;
  function state(dir) {
    if (!sessions.has(dir)) sessions.set(dir,{ generation:0, tail:Promise.resolve(), reported:[] });
    return sessions.get(dir);
  }
  function display() {
    const doc = current();
    const s = doc && sessions.get(roots.get(keyOf(doc.fileName)));
    if (!s?.status || !selector.some(x=>x.language===doc?.languageId)) return mem.hide();
    mem.text = s.status;
    mem.tooltip = s.detail || '点击检查语法与存储占用';
    mem.show();
  }
  // Keep the compiler's findings, hiding an overlapping error for as long
  // as the native C/C++ diagnostic is visible. Never clear another provider.
  const original=new Map();
  function filtered(uri,items){
    if(!cpp.installed||!items.length)return items;
    const external=languages.getDiagnostics(uri).filter(d=>d.source==='C/C++'&&d.severity===v.DiagnosticSeverity.Error);
    return external.length?items.filter(d=>d.severity!==v.DiagnosticSeverity.Error||
      !external.some(e=>e.range.start.line===d.range.start.line&&e.range.intersection(d.range))):items;
  }
  if(cpp.installed)context.subscriptions.push(languages.onDidChangeDiagnostics(event=>{
    if(disposed)return;
    const changed=new Set();
    for(const uri of event.uris){
      const dir=roots.get(keyOf(uri.fsPath));if(dir)changed.add(dir);
      const items=original.get(keyOf(uri.fsPath));if(!items)continue;
      const next=filtered(uri,items),was=diagnostics.get(uri)||[];
      if(was.length!==next.length||was.some((d,i)=>d.message!==next[i].message||!d.range.isEqual(next[i].range)))
        diagnostics.set(uri,next);
    }
    for(const dir of changed){const entries=sessions.get(dir)?.verdict;if(entries)updateCounts(dir,entries);}
  }));
  function replace(s,entries) {
    if (disposed) return;
    const keep=new Set(entries.map(([uri])=>keyOf(uri.fsPath)));
    const batch=[];
    for(const uri of s.reported){
      const key=keyOf(uri.fsPath);original.delete(key);
      if(!keep.has(key))batch.push([uri,undefined]);
    }
    for(const [uri,items] of entries){
      original.set(keyOf(uri.fsPath),items);
      batch.push([uri,filtered(uri,items)]);
    }
    diagnostics.set(batch);
    s.reported = entries.map(e=>e[0]);
  }
  function run(dir,publish=false,manual=false,download=false,step=()=>{}) {
    const s=state(dir);s.verdict=null;
    clearTimeout(s.timer);clearTimeout(s.preview);
    s.background?.abort();s.background=undefined;
    const generation=++s.generation;
    const controller=manual?null:new AbortController();
    if(controller){
      s.background=controller;
      step=Object.assign(()=>controller.signal.throwIfAborted(),{signal:controller.signal});
    }
    const live=()=>!disposed && s.generation===generation;
    const job=async()=>{
      if (!live() && !manual) return;
      let raw='', snap={files:[{path:'stc.json',content:''}]};
      try {
        if(live())label(dir,'run','检查中…');
        step('检查官方编译器');
        const entry=manual ? await tools.ensure(true,step) : await tools.running();
        if (!entry) {
          if (live()) { label(dir,'warn','等待编译器');s.status='$(cloud-download) F7 配置编译器'; display(); }
          return;
        }
        step('读取源文件、头文件和库');
        snap=await snapshot(dir);
        if (manual) output.appendLine('参与编译  '+snap.config.sources.join('，')+'\n静态库  '+(snap.config.libraries.join('，')||'无'));
        if (!live() && !manual) return;
        const result=await compiler.build(snap,cache,entry,txt=>{
          raw=txt;
          if (manual) output.appendLine(txt.trim());
        },publish,null,step);
        const m=result.memory;
        if(publish||live())output.usage(dir,result,publish);
        if (live()) {
          const notices=[];
          const entries=collect(dir,snap,raw,null,m,notices);
          replace(s,entries);verdict(dir,entries);
          if(manual)output.problems(entries,notices);
          s.status=(m.warnings.length?'$(warning) ':'$(check) ')+'ROM '+m.usage.rom+' B   '+(snap.config.chip.edata?'EDATA '+m.usage.edata+' B   ':'')+'XDATA '+m.usage.xdata+' B';
          s.detail=m.text+'\n点击查看各存储区的占用';
          display();
        }
        if (manual) {
          output.appendLine('\n'+m.text);
          output.appendLine('右侧概览可查看分区与栈深估算。ROM 须考虑 EEPROM 和预留区。');
          m.warnings.forEach(w=>output.appendLine('提醒  '+w));
          if (!publish) output.appendLine('仅检查编辑内容，工程 build 下的固件保持不变。');
        }
        if(download)result.snap=snap;
        else {delete result.firmware;delete result.debugMeta;}
        return result;
      } catch(e) {
        if(controller?.signal.aborted||!manual&&!live())return;
        if(e.code==='STC_STOP'){if(live())label(dir,'off','已停止');throw e;}
        const entries=collect(dir,snap,e.transcript||raw,e,null);
        if(manual)output.problems(entries);
        if (live()) {
          replace(s,entries);verdict(dir,entries);
          s.status='$(error) STC 检查未通过';
          s.detail='按 Ctrl+Shift+M 查看问题';
          display();
        }
        if (manual) throw e;
      }
    };
    const task=s.tail.then(job);
    s.tail=task.catch(()=>{});
    return task;
  }
  function schedule(dir,event,doc) {
    const s=state(dir);s.verdict=null;
    const mode=require('./upgrade').options(workspace,doc.uri).get('check','typing');
    clearTimeout(s.timer);clearTimeout(s.preview);
    ++s.generation;
    s.background?.abort();s.background=undefined;
    if(mode==='build'||event==='typing'&&mode!=='typing'){
      label(dir,'off',mode==='build'?'等待编译':'等待保存');return;
    }
    if(event==='typing'){
      const version=doc.version;
      s.preview=setTimeout(()=>{
        if(disposed||doc.isClosed||doc.version!==version)return;
        const old=diagnostics.get(doc.uri)||[];
        const quick=intel.fast(doc.getText()).map(([line,a,b,text])=>{
          const d=new v.Diagnostic(new v.Range(line,a,line,b),text,v.DiagnosticSeverity.Error);
          d.source='STC助手';d.code='preview';return d;
        });
        if(quick.length||old.length){
          diagnostics.set(doc.uri,filtered(doc.uri,quick));
          if(!s.reported.some(uri=>keyOf(uri.fsPath)===keyOf(doc.fileName)))s.reported.push(doc.uri);
        }
        if(quick.length)label(dir,'error',quick.length+' 个错误',quick[0].message);
        else label(dir,'run','检查中…');
      },65);
    }
    s.timer=setTimeout(()=>{if(!disposed)void run(dir);},event==='typing'?185:65);
  }
  async function track(doc,event) {
    if(!doc||doc.isClosed||disposed||!workspace.isTrusted||doc.uri.scheme!=='file')return;
    const name=path.basename(doc.fileName),key=keyOf(doc.fileName),version=doc.version;
    if(switching.has(key)||!/\.[ch]$/i.test(name)&&name!=='stc.json')return;
    const dir=await locate(doc.uri);
    if(!dir||doc.isClosed||disposed||version!==doc.version||switching.has(key))return;
    roots.set(key,dir);
    if(name==='stc.json'&&event==='typing')return;
    if(name!=='stc.json'){
      const mode=require('./upgrade').options(workspace,doc.uri).get('editorMode','auto');
      const native=doc.languageId==='c'||doc.languageId==='cpp';
      const text=mode==='auto'?doc.getText():'';
      const masked=intel.clean(text);
      const special=mode==='dialect'||mode==='auto'&&(intel.needsDialect(text,masked)||
        (cpp.installed&&intel.usesTargetHeaders(text,masked)&&await cpp.nestedDialect(doc,dir)));
      if(doc.isClosed||disposed||version!==doc.version||switching.has(key))return;
      let next;
      if(special&&(native||doc.languageId==='plaintext')){
        previous.set(key,native?doc.languageId:'c');next=id;
      }else if(!special&&doc.languageId===id&&previous.has(key)){next=previous.get(key);previous.delete(key);}
      else if(!special&&doc.languageId==='plaintext'&&event==='open')next='c';
      if(next){
        switching.add(key);
        try{doc=await languages.setTextDocumentLanguage(doc,next);}
        catch{}finally{switching.delete(key);}
        if(doc.isClosed||disposed)return;
      }
    }
    schedule(dir,event,doc);
    display();
  }
  function recheck(){
    const seen=new Set();
    for(const doc of workspace.textDocuments){
      if(doc.uri.scheme!=='file'||!/\.[ch]$/i.test(doc.fileName))continue;
      const root=roots.get(keyOf(doc.fileName));
      if(root)seen.add(root);
      void track(doc,'open');
    }
    for(const [dir,s] of sessions)if(!seen.has(dir)&&s.reported.length)void run(dir);
  }
  const refreshHeaders=intel.attach(context,selector,locate,snapshot,tips,cpp);
  context.subscriptions.push(diagnostics,mem,
    {dispose(){disposed=true;for(const s of sessions.values()){clearTimeout(s.timer);clearTimeout(s.preview);s.background?.abort();}}},
    workspace.onDidOpenTextDocument(doc=>track(doc,'open')),
    workspace.onDidChangeTextDocument(e=>{
      if(!e.contentChanges.length)return;
      const dir=roots.get(keyOf(e.document.fileName));
      const s=dir&&sessions.get(dir);
      if(s&&/\.[ch]$/i.test(e.document.fileName)){
        original.delete(keyOf(e.document.fileName));
        clearTimeout(s.timer);clearTimeout(s.preview);s.generation++;s.background?.abort();
      }
      void track(e.document,'typing');
    }),
    workspace.onDidSaveTextDocument(doc=>track(doc,'save')),
    workspace.onDidChangeConfiguration(e=>{
      if(e.affectsConfiguration('stcClass')||e.affectsConfiguration('stcAssistant.check')||e.affectsConfiguration('stcAssistant.editorMode')||
         e.affectsConfiguration('stcAssistant.autoConfigureCpp')||e.affectsConfiguration('C_Cpp.default')||
         e.affectsConfiguration('C_Cpp.intelliSenseEngine'))recheck();
    }),
    workspace.onDidCloseTextDocument(doc=>{
      const key=keyOf(doc.fileName),dir=roots.get(key);
      if(!dir||switching.has(key))return;
      roots.delete(key);previous.delete(key);
      if(sessions.has(dir)&&/\.[ch]$/i.test(doc.fileName))schedule(dir,'save',doc);
    }),
    window.onDidChangeActiveTextEditor(display),
    languages.registerDefinitionProvider(selector, {async provideDefinition(doc,pos){
      const dir=await locate(doc.uri);
      const snap=dir && await snapshot(dir).catch(()=>null);
      if(!snap)return;
      const src=snap.files.find(f=>project.key(f.path)===project.key(path.relative(dir,doc.fileName)));
      const inc=src?.dependencies.find(d=>d.line===pos.line+1);
      if(inc){
        const start=new v.Position(0,0);
        const std=require('./standard'),key=std.alias(snap.config,inc.name)||inc.name;
        const ref=std.lib(snap.config).get(project.key(key));
        if(ref&&(!inc.found||snap.files.some(f=>f.path===inc.found&&f.synthetic))){
          if(cpp.handles(doc))return;
          return new v.Location(v.Uri.file(ref.file),start);
        }
        if(inc.found){
          const f=snap.files.find(f=>f.path===inc.found);
          if(f?.synthetic){
            const dest=path.join(context.globalStorageUri.fsPath,'include',path.basename(f.path));
            const fs=require('node:fs/promises');
            await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,f.content);
            return new v.Location(v.Uri.file(dest),start);
          }
          return new v.Location(uriOf(dir,inc.found),start);
        }
        const name=snap.config.chip.header;
        if(project.key(key)===project.key(name)){
          const dest=path.join(context.globalStorageUri.fsPath,'include',name);
          if(await require('node:fs/promises').stat(dest).catch(()=>null))return new v.Location(v.Uri.file(dest),start);
          output.info('可运行“STC助手：修复离线头文件”恢复寄存器参考文本。编译可直接使用内置定义。');
        }
        return;
      }
      const range=doc.getWordRangeAtPosition(pos,/[A-Za-z_]\w*/);
      if(!range)return;
      const word=doc.getText(range);
      if(/^(for|if|while|return|switch|void|unsigned|char|int|static|volatile|extern|const)$/.test(word))return;
      const code=new RegExp('\\b'+word+'\\s*\\([^;{}()]*\\)\\s*(?:interrupt\\s+\\d+\\s*)?\\{','g');
      const data=new RegExp('^[ \\t]*(?!extern\\b|return\\b)(?:[A-Za-z_]\\w*[ \\t]+)+\\**('+word+')\\b[ \\t]*(?:\\[|=|;)','gm');
      const macro=new RegExp('^[ \\t]*#[ \\t]*define[ \\t]+('+word+')\\b','gm');
      const found=[];
      for(const f of snap.files){
        const content=f.content.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"/g,s=>s.replace(/[^\r\n]/g,' '));
        for(const re of [code,data,macro])for(const match of content.matchAll(re)){
          const at=match.index+(re===code?0:match[0].lastIndexOf(word));
          const pre=content.slice(0,at).split('\n');
          let dest=uriOf(dir,f.path);
          if(f.synthetic){
            const fs=require('node:fs/promises'),home=path.join(context.globalStorageUri.fsPath,'include');
            await fs.mkdir(home,{recursive:true});
            dest=uriOf(home,path.basename(f.path));await fs.writeFile(dest.fsPath,f.content);
          }
          found.push(new v.Location(dest,new v.Position(pre.length-1,pre.at(-1).length)));
        }
      }
      return found;
    }}));
  for(const doc of workspace.textDocuments)void track(doc,'open');
  return {run,recheck,backend,resourcesChanged(){refreshHeaders();backend();recheck();}};
}

module.exports={attach,snapshot,collect};
