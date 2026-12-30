'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path');
const project=require('./project'),standard=require('./standard');
const registers=new Map();
const semantic=require('./semantic');
const {clean,parse,addProject,describe,callAt}=require('./stc-hints');
const targetHeaders=new Set(['stc_fixed.h','stc/def.h',...Object.values(project.devices).flatMap(({header})=>
  [header.toLowerCase(),'stc/'+header.toLowerCase()])]);
function usesTargetHeaders(text,masked=clean(text)){
  // clean() masks comments and strings but preserves offsets. Read the
  // actual filename only after locating a real #include directive.
  for(const m of masked.matchAll(/^[ \t]*#[ \t]*include\b/gm)){
    const arg=/^[ \t]*[<"]([^">\r\n]+)[">]/.exec(text.slice(m.index+m[0].length));
    if(arg&&targetHeaders.has(project.key(arg[1])))return true;
  }
  return false;
}
function needsDialect(text,masked=clean(text)){
  // The editor branch of this header is ordinary C. The true C51/C251
  // spelling in its compiler branch must not change this document's language.
  if(masked.includes('MCU_STC_COMPAT_H')&&require('./stc-compat').headerVersion(text))return false;
  return /\b(?:__)?(?:sbit\s+\w+\s*=\s*[A-Za-z_]\w*\s*\^|interrupt\b\s*(?:\d+|[A-Za-z_]\w*)|_at_\s+\w+|using\s+\d+)/.test(masked);
}
function fast(text){
  const result=[],original=text.split(/\r?\n/);
  const lines=clean(text).split(/\r?\n/);
  for(let n=0;n<lines.length&&result.length<20;++n){
    const row=lines[n];
    if(/^\s*#/.test(row)||n>0&&/\\\s*$/.test(lines[n-1]))continue;
    const m=/(?:^|[^!=<>])=(?!=)\s*;/.exec(row);
    if(m){
      const col=row.indexOf('=',m.index);
      // A quoted character or string has been blanked by clean(). Do not flag it.
      const end=m.index+m[0].length;
      if(!original[n].slice(col+1,end-1).trim())result.push([n,col,end,'赋值号后缺少表达式。']);
    }
    const b=/\b(?:__)?sbit\s+\w+\s*=\s*\w+\s*\^\s*(\d+)\s*;/.exec(row)||
      /^\s*(?:STC_)?SBIT\s*\(\s*\w+\s*,\s*\w+\s*,\s*(\d+)\s*\)\s*;/.exec(row);
    if(b&&Number(b[1])>7){
      const at=b.index+b[0].lastIndexOf(b[1]);result.push([n,at,at+b[1].length,'sbit 位号应为 0 到 7。']);
    }
  }
  return result;

}
async function loadHeader(base,name){
  if(!registers.has(name))registers.set(name,(async()=>{
    const source=await require('./offline').readHeader(base,name);
    if(source===undefined)return {source:'',items:[]};
    return {source,items:parse(source,name)};
  })());
  return registers.get(name);
}
function attach(ctx,selector,locate,snapshot,tips,cpp){
  const header=name=>loadHeader(ctx.globalStorageUri.fsPath,name);
  const invalidate=require('./semantic-provider').attach(ctx,locate,header);
  ctx.subscriptions.push({dispose(){registers.clear();}});
  const cached=new Map();
  function symbols(file){
    const old=cached.get(file.path);
    if(old?.content===file.content)return old.items;
    const items=parse(file.content,file.path);
    if(cached.size>100)cached.clear();
    cached.set(file.path,{items,content:file.content});return items;
  }
  async function index(doc,token,pos){
    if(!/\.[ch]$/i.test(doc.fileName)||!v.workspace.isTrusted)return;
    const version=doc.version;
    const stale=()=>token?.isCancellationRequested||doc.isClosed||doc.version!==version;
    const dir=await locate(doc.uri);
    if(!dir||stale())return;
    const snap=await snapshot(dir).catch(()=>null);if(!snap||stale())return;
    const name=snap.config.chip.header;
    const chip=await header(name);
    if(stale())return;
    const map=new Map(chip.items.map(x=>[x.name,x]));
    const rel=project.slash(path.relative(dir,doc.fileName));
    const lib=standard.referenced(snap.config,snap.files,rel);
    for(const [name,header] of lib){
      for(const item of symbols({path:name,content:header.content}))if(!map.has(item.name))map.set(item.name,item);
    }
    addProject(map,snap.files.filter(f=>!f.synthetic||!standard.lib(snap.config).has(f.path)),rel,symbols);
    if(pos&&doc.languageId==='stc-c'){
      const visible=semantic.visibleAt(doc.getText().slice(0,doc.offsetAt(pos)),token);
      for(const [name,kind] of visible){
        if(!['variable.local','parameter','type','enumMember'].includes(kind))continue;
        const type=kind==='type'?'TypeParameter':kind==='enumMember'?'EnumMember':'Variable';
        if(map.get(name)?.type===type&&kind!=='parameter')continue;
        map.set(name,{name,type,detail:kind==='parameter'?'函数参数':kind==='variable.local'?'局部变量':kind==='type'?'类型':'枚举成员'});
      }
    }
    return {dir,snap,map,chip,lib};
  }
  const words=['void','unsigned','signed','char','int','short','long','float','double','return','for','while','volatile','const','if','else','static','switch','case','typedef','struct','enum','extern','break','continue','do','default','sizeof','union','sfr16','sfr32','bdata','pdata','reentrant','using','_at_'];
  ctx.subscriptions.push(v.languages.registerCompletionItemProvider(selector,{
    async provideCompletionItems(doc,pos,token){
      const x=await index(doc,token,pos);if(!x||token.isCancellationRequested)return;
      const {snap,map,dir}=x,cfg=snap.config;
      const prefix=doc.lineAt(pos).text.slice(0,pos.character);
      const inc=/^\s*#\s*include\s*["<]([^">]*)$/.exec(prefix);
      if(inc){
        const rel=project.slash(path.relative(dir,doc.fileName));
        return [...cfg.headers.map(h=>[path.posix.dirname(rel),...cfg.includePaths,'.'].map(d=>path.posix.relative(d,h))
          .filter(s=>!s.startsWith('../')&&project.lookup(cfg,rel,s,inc[0].includes('"'))===h).sort((a,b)=>a.length-b.length)[0]),
          cfg.chip.header,...standard.lib(cfg).keys()].filter((s,i,list)=>s&&list.indexOf(s)===i).map(h=>{
            const item=new v.CompletionItem(h,v.CompletionItemKind.File);
            item.range=new v.Range(pos.translate(0,-inc[1].length),pos);return item;
          });
      }
      if(/(?:\.|->)\w*$/.test(prefix))return;
      for(const name of [...Object.keys(tips),...words])if(!map.has(name))map.set(name,{name,type:'Keyword',detail:tips[name]||name});
      const start=/[A-Za-z_]\w*$/.exec(prefix)?.[0].toLowerCase();
      const native=cpp.handles(doc);
      const entries=[];
      for(const x of map.values()){
        if(native&&(x.type!=='Keyword'||!Object.hasOwn(tips,x.name)&&!['sfr16','sfr32','bdata','pdata','reentrant','using','_at_'].includes(x.name)))continue;
        if(start&&!x.name.toLowerCase().includes(start))continue;
        const info=describe(x,map);
        const label=info.description?{label:x.name,description:info.description}:x.name;
        const item=new v.CompletionItem(label,v.CompletionItemKind[x.type]);
        item.detail=info.detail+(x.source?'   ·   '+x.source:'');
        if(info.documentation)item.documentation=info.documentation;
        item.sortText=(x.type==='Function'?'0':x.source===cfg.chip.header?'3':'1')+x.name;
        entries.push(item);
      }
      return entries;
    }
  },'"','<','/'),v.languages.registerCodeActionsProvider(selector,{
    async provideCodeActions(doc,range,context,token){
      const actions=[],version=doc.version;
      for(const d of context.diagnostics){
        if(d.source!=='STC助手')continue;
        const word=/(?:未声明的标识符|未定义的变量或寄存器)[:：]\s*([A-Za-z_]\w*)/.exec(d.message)?.[1];
        if(!word||doc.getText(d.range)!==word)continue;
        const x=await index(doc,token,d.range.start);
        if(!x||doc.version!==version||token.isCancellationRequested)return;
        for(const name of semantic.suggestions(word,x.map.keys())){
          const action=new v.CodeAction('改为 '+name,v.CodeActionKind.QuickFix);
          action.edit=new v.WorkspaceEdit();
          action.edit.replace(doc.uri,d.range,name);
          action.diagnostics=[d];actions.push(action);
        }
      }
      return actions;
    }
  },{providedCodeActionKinds:[v.CodeActionKind.QuickFix]}),v.languages.registerHoverProvider(selector,{
    async provideHover(doc,pos,token){
      const range=doc.getWordRangeAtPosition(pos);if(!range)return;
      const x=await index(doc,token,pos);if(!x)return;
      const name=doc.getText(range),item=x.map.get(name);
      if(!item&&!Object.hasOwn(tips,name))return;
      if(cpp.handles(doc)&&!Object.hasOwn(tips,name))return;
      const md=new v.MarkdownString();
      if(item){
        const info=describe(item,x.map);
        md.appendCodeblock(info.detail,'c');
        if(info.documentation)md.appendText(info.documentation+'\n\n');
      }
      if(Object.hasOwn(tips,name))md.appendText(tips[name]+' ');
      if(item?.source)md.appendText(item.source);
      return new v.Hover(md,range);
    }
  }),v.languages.registerSignatureHelpProvider(selector,{
    async provideSignatureHelp(doc,pos,token){
      if(cpp.handles(doc))return;
      const call=callAt(doc.getText().slice(0,doc.offsetAt(pos)));if(!call)return;
      const x=await index(doc,token),fn=x?.map.get(call.name);if(!fn?.params)return;
      const sig=new v.SignatureInformation(fn.detail,fn.docs?.text||fn.source);
      const args=fn.params.slice(1,-1).trim();
      if(args&&args!=='void')sig.parameters=args.split(',').map(p=>{
        const name=/([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)*$/.exec(p)?.[1];
        return new v.ParameterInformation(p.trim(),fn.docs?.params[name]);
      });
      const result=new v.SignatureHelp();result.signatures=[sig];result.activeSignature=0;
      result.activeParameter=Math.min(call.parameter,Math.max(0,sig.parameters.length-1));return result;
    }
  },'(',','),v.languages.registerDefinitionProvider(selector,{
    async provideDefinition(doc,pos,token){
      const range=doc.getWordRangeAtPosition(pos);if(!range)return;
      const x=await index(doc,token),item=x?.map.get(doc.getText(range));
      if(!item)return;
      const h=x.lib.get(item.source);
      if((item.type==='EnumMember'||item.wrapper)&&!cpp.handles(doc)){
        const file=x.snap.files.find(f=>f.path===item.source);
        if(file&&!file.synthetic){
          const before=file.content.slice(0,item.at).split('\n');
          return new v.Location(v.Uri.file(path.join(x.dir,file.path)),new v.Position(before.length-1,before.at(-1).length));
        }
      }
      if(h&&!cpp.handles(doc)){
        const before=h.content.slice(0,item.at).split('\n');
        return new v.Location(v.Uri.file(h.file),new v.Position(before.length-1,before.at(-1).length));
      }
      if(item.source!==x.snap.config.chip.header)return;
      const at=x.chip.source.slice(0,item.at).split('\n');
      const dest=path.join(ctx.globalStorageUri.fsPath,'include',item.source);
      const file=await fs.stat(dest).then(()=>dest,()=>path.join(__dirname,'offline','include',item.source));
      return new v.Location(v.Uri.file(file),new v.Position(at.length-1,at.at(-1).length));
    }
  }));
  return ()=>{registers.clear();invalidate?.();};
}
module.exports={clean,fast,needsDialect,usesTargetHeaders,parse,attach};
