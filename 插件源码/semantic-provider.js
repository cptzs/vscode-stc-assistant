'use strict';
const v=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const project=require('./project'),std=require('./standard'),semantic=require('./semantic');

// Reuse the chip symbol index and project include order. Only read reachable
// headers, never stage a build, run a compiler, or publish diagnostics here.
async function context(dir,doc,includes,header,stale){
  const cfg=await project.config(dir);
  if(stale())return;
  const chip=await header(cfg.chip.header);
  const names=new Map(),seen=new Set(),library=std.lib(cfg);
  for(const item of chip.items){
    const kind={Constant:'macro',Function:'function',Field:'variable.global',Variable:'variable.global'}[item.type];
    if(kind)names.set(item.name,kind);
  }
  const own=project.slash(path.relative(dir,doc.fileName));
  seen.add(project.key(own));
  async function visit(from,refs){
    for(const [name,quoted] of refs){
      if(stale())return;
      const alias=std.alias(cfg,name);
      const local=project.lookup(cfg,from,name,quoted)||(alias&&project.lookup(cfg,from,alias,false));
      const key=(alias||name).toLowerCase();
      if(!local&&key===cfg.chip.header.toLowerCase()){
        if(!cfg.chip.edata&&!seen.has('<stc8>')){
          seen.add('<stc8>');
          await visit(from,[['stdio.h',false],['intrins.h',false]]);
        }
        continue;
      }
      const included=local?project.key(local):'<'+key+'>';
      if(seen.has(included))continue;
      seen.add(included);
      let text;
      if(local){
        const full=path.join(dir,local),file=project.key(full);
        const open=v.workspace.textDocuments.find(d=>d.uri.scheme==='file'&&project.key(d.fileName)===file);
        text=open?open.getText():await fs.readFile(full,'utf8').catch(()=>undefined);
      }else text=library.get(key)?.content;
      if(!text||stale())continue;
      const parsed=semantic.scan(text);
      await visit(local||'__stdlib__/'+key,parsed.includes);
      if(!stale())semantic.analyze(parsed,names);
    }
  }
  await visit(own,includes);
  return names;
}

function attach(ctx,locate,header){
  const legend=new v.SemanticTokensLegend(semantic.types,semantic.modifiers);
  const changed=new v.EventEmitter(),cache=new Map();
  let epoch=0,timer,closed=false;
  const selector={language:'stc-c',scheme:'file'};
  const provider={
    onDidChangeSemanticTokens:changed.event,
    async provideDocumentSemanticTokens(doc,token){
      if(closed||!v.workspace.isTrusted||token.isCancellationRequested)return;
      const version=doc.version,generation=epoch,key=project.key(doc.fileName);
      const stale=()=>closed||epoch!==generation||token.isCancellationRequested||doc.isClosed||
        doc.version!==version||doc.languageId!=='stc-c';
      const dir=await locate(doc.uri);
      if(!dir||stale())return;
      const parsed=semantic.scan(doc.getText(),token);
      if(!parsed||stale())return;
      const signature=JSON.stringify([dir,parsed.includes]);
      let saved=cache.get(key);
      if(!saved||saved.signature!==signature){
        // A typing event cancels its own token request. Keep the header read
        // reusable by the next version unless an actual dependency changed.
        const loading=context(dir,doc,parsed.includes,header,()=>closed||generation!==epoch).catch(()=>undefined);
        saved={signature,loading};
        if(cache.size>=32)cache.delete(cache.keys().next().value);
        cache.set(key,saved);
      }
      const names=await saved.loading;
      if(stale())return;
      if(!names&&cache.get(key)===saved)cache.delete(key);
      const builder=new v.SemanticTokensBuilder(legend);
      semantic.analyze(parsed,names,(line,x,len,kind,mods)=>builder.push(line,x,len,kind,mods),token);
      if(!stale())return builder.build();
    }
  };
  // VS Code already refreshes the edited document. Invalidate other documents
  // on header edits, including unsaved buffers and changes outside the editor.
  const relevant=doc=>doc.uri.scheme==='file'&&/\.h$/i.test(doc.fileName);
  function invalidate(){
    if(closed)return;
    epoch++;cache.clear();clearTimeout(timer);
    timer=setTimeout(()=>{if(!closed)changed.fire();},90);
  }
  const watcher=v.workspace.createFileSystemWatcher('**/{stc.json,*.[hH]}');
  ctx.subscriptions.push(changed,watcher,
    v.languages.registerDocumentSemanticTokensProvider(selector,provider,legend),
    watcher.onDidCreate(invalidate),watcher.onDidDelete(invalidate),watcher.onDidChange(invalidate),
    v.workspace.onDidChangeTextDocument(e=>{if(e.contentChanges.length&&relevant(e.document))invalidate();}),
    v.workspace.onDidCloseTextDocument(doc=>{
      cache.delete(project.key(doc.fileName));
      if(relevant(doc))invalidate();
    }),
    {dispose(){closed=true;clearTimeout(timer);cache.clear();}});
  return invalidate;
}
module.exports={attach};
