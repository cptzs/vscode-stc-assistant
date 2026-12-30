'use strict';
const path=require('node:path'),posix=path.posix,slash=s=>s.replaceAll('\\','/'),key=s=>slash(s).toLowerCase();
function lookup(cfg,from,name,quoted=true){
  const paths=quoted?[posix.dirname(from),...cfg.includePaths,'.']:[...cfg.includePaths,'.'];
  for(const base of paths){
    const full=posix.join(base,slash(name));
    const actual=cfg.headers.find(s=>key(s)===key(full));
    if(actual)return actual;
  }
}
function changesIn(text,cfg,source,oldName,newName,move){
  const rename=move?.map||((s)=>s===oldName?newName:s),dest=rename(source);
  const edits=[],pattern=/^([ \t]*#[ \t]*include[ \t]*)(["<])([^">\r\n]+)[">]/gm;
  const next=move?.next||{...cfg,headers:cfg.headers.map(rename)};
  // Mask comments while keeping every UTF-16 offset stable for WorkspaceEdit.
  const code=text.replace(/"(?:\\[^\r\n]|[^"\\\r\n])*"|'(?:\\[^\r\n]|[^'\\\r\n])*'|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    token=>token.startsWith('/')?token.replace(/[^\r\n]/g,' '):token);
  for(const m of code.matchAll(pattern)){
    if(m[0].at(-1)!==(m[2]==='"'?'"':'>'))continue;
    const from=lookup(cfg,source,m[3],m[2]==='"');
    const target=from&&rename(from),quoted=m[2]==='"';
    const findNext=s=>lookup(next,dest,s,quoted);
    if(findNext(m[3])===target)continue;
    if(!target)throw Error(source+' 的 '+m[3]+' 将被同名头文件遮挡，请先调整引用。');
    const options=[m[3].replace(/[^/\\]+$/,()=>path.posix.basename(target)),
      target,...(quoted?[path.posix.relative(path.posix.dirname(dest),target)]:[]),
      ...next.includePaths.map(base=>path.posix.relative(base,target))];
    const name=options.find(x=>findNext(x)===target);
    if(!name)throw Error(source+' 的头文件查找顺序有歧义，请先调整引用。');
    const at=m.index+m[1].length+1;
    edits.push({at,end:at+m[3].length,name});
  }
  return edits;
}
module.exports={lookup,changesIn};
