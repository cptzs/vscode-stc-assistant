'use strict';
const v=require('vscode'),fs=require('node:fs/promises'),path=require('node:path');
const project=require('./project'),standard=require('./standard');
const registers=new Map();
const clean=text=>text.replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|"(?:\\.|[^"\n\\])*"?|'(?:\\.|[^'\n\\])*'?/g,m=>m.replace(/[^\r\n]/g,' '));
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
    const b=/\b(?:__)?sbit\s+\w+\s*=\s*\w+\s*\^\s*(\d+)\s*;/.exec(row);
    if(b&&Number(b[1])>7){
      const at=b.index+b[0].lastIndexOf(b[1]);result.push([n,at,at+b[1].length,'sbit 位号应为 0 到 7。']);
    }
  }
  return result;

}
function parse(text,source){
  const body=clean(text),items=[];
  const put=(type,name,detail,at,params)=>items.push({type,name,detail:detail.trim().replace(/\s+/g,' '),source,at,params});
  for(const m of body.matchAll(/^[ \t]*#\s*define\s+([A-Za-z_]\w*)\b([^\n]*)/gm))
    put('Constant',m[1],m[0].slice(0,168),m.index+m[0].indexOf(m[1]));
  // Index standard typedefs only when their header is in the include graph.
  for(const m of body.matchAll(/^[ \t]*typedef[ \t]+(?:(?:un)?signed[ \t]+)?(?:char|int|long|short)[ \t]+(u?int(?:8|16|32)_t)[ \t]*;/gm))
    put('TypeParameter',m[1],m[0],m.index+m[0].lastIndexOf(m[1]));
  for(const m of body.matchAll(/^[ \t]*((?:(?:static|extern|const|volatile|unsigned|signed|long|short|struct|enum|union|bit|sbit|sfr\d*|xdata|edata|idata|pdata|code|data)\s+)*(?:void|char|short|int|long|float|double|bit|sbit|sfr\d*|[A-Za-z_]\w*_t)(?:[ \t]+(?:xdata|edata|idata|pdata|code|data))?[ \t*]+)([A-Za-z_]\w*)\s*(\([^(){};]*\))?\s*(?=[;={,\[]|interrupt\b|using\b)/gm)){
    const type=m[3]?'Function':/\b(?:sfr\d*|sbit)\b/.test(m[1])?'Field':'Variable';
    const line=type==='Field'?body.slice(m.index,body.indexOf(';',m.index)+1).slice(0,110):m[1]+m[2]+(m[3]||'');
    put(type,m[2],line,m.index+m[0].indexOf(m[2],m[0].indexOf(m[1])+m[1].length),m[3]);
  }
  return items;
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
  async function index(doc,token){
    if(!/\.[ch]$/i.test(doc.fileName)||!v.workspace.isTrusted)return;
    const dir=await locate(doc.uri);
    if(!dir||token?.isCancellationRequested)return;
    const snap=await snapshot(dir).catch(()=>null);if(!snap||token?.isCancellationRequested)return;
    const name=snap.config.chip.header;
    const chip=await header(name);
    const map=new Map(chip.items.map(x=>[x.name,x]));
    const own=project.key(path.relative(dir,doc.fileName));
    const rel=project.slash(path.relative(dir,doc.fileName));
    const lib=standard.referenced(snap.config,snap.files,rel);
    for(const [name,header] of lib){
      for(const item of symbols({path:name,content:header.content}))if(!map.has(item.name))map.set(item.name,item);
    }
    for(const f of snap.files){
      if(f.synthetic&&standard.lib(snap.config).has(f.path))continue;
      for(const x of symbols(f)){
        if(/\bstatic\b/.test(x.detail)&&project.key(f.path)!==own&&/\.c$/i.test(f.path))continue;
        if(!map.has(x.name)||project.key(f.path)===own||!/^extern\b/.test(x.detail))map.set(x.name,x);
      }
    }
    return {dir,snap,map,chip,lib};
  }
  const words=['void','unsigned','signed','char','int','short','long','float','double','return','for','while','volatile','const','if','else','static','switch','case','typedef','struct','enum','extern','break','continue','do','default','sizeof','union','sfr16','sfr32','bdata','pdata','reentrant','using','_at_'];
  ctx.subscriptions.push(v.languages.registerCompletionItemProvider(selector,{
    async provideCompletionItems(doc,pos,token){
      const x=await index(doc,token);if(!x||token.isCancellationRequested)return;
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
        const item=new v.CompletionItem(x.name,v.CompletionItemKind[x.type]);
        item.detail=x.detail+(x.source?'   ·   '+x.source:'');
        item.sortText=(x.type==='Function'?'0':x.source===cfg.chip.header?'3':'1')+x.name;
        entries.push(item);
      }
      return entries;
    }
  },'"','<','/'),v.languages.registerHoverProvider(selector,{
    async provideHover(doc,pos,token){
      const range=doc.getWordRangeAtPosition(pos);if(!range)return;
      const x=await index(doc,token);if(!x)return;
      const name=doc.getText(range),item=x.map.get(name);
      if(!item&&!Object.hasOwn(tips,name))return;
      if(cpp.handles(doc)&&!Object.hasOwn(tips,name))return;
      const md=new v.MarkdownString();
      if(item)md.appendCodeblock(item.detail,'c');
      if(Object.hasOwn(tips,name))md.appendText(tips[name]+' ');
      if(item)md.appendText(item.source);
      return new v.Hover(md,range);
    }
  }),v.languages.registerSignatureHelpProvider(selector,{
    async provideSignatureHelp(doc,pos,token){
      if(cpp.handles(doc))return;
      const line=doc.lineAt(pos).text.slice(0,pos.character);
      const m=/\b([A-Za-z_]\w*)\s*\(([^();]*)$/.exec(line);if(!m)return;
      const x=await index(doc,token),fn=x?.map.get(m[1]);if(!fn?.params)return;
      const sig=new v.SignatureInformation(fn.detail,fn.source);
      const args=fn.params.slice(1,-1).trim();
      if(args&&args!=='void')sig.parameters=args.split(',').map(p=>new v.ParameterInformation(p.trim()));
      const result=new v.SignatureHelp();result.signatures=[sig];result.activeSignature=0;
      result.activeParameter=Math.min(m[2].split(',').length-1,Math.max(0,sig.parameters.length-1));return result;
    }
  },'(',','),v.languages.registerDefinitionProvider(selector,{
    async provideDefinition(doc,pos,token){
      const range=doc.getWordRangeAtPosition(pos);if(!range)return;
      const x=await index(doc,token),item=x?.map.get(doc.getText(range));
      if(!item)return;
      const h=x.lib.get(item.source);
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
