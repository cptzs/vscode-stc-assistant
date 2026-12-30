'use strict';
const v=require('vscode'),path=require('node:path');
const {format}=require('./stc-format');
function attach(ctx,locate,output){
  const ext=v.extensions.getExtension('ms-vscode.cpptools');
  if(!ext)return;
  const exe=path.join(ext.extensionPath,'LLVM','bin',process.platform==='win32'?'clang-format.exe':'clang-format');
  const selector={scheme:'file',language:'stc-c'};
  async function edits(doc,range,options,token){
    const version=doc.version;
    const stale=()=>doc.isClosed||doc.version!==version||token.isCancellationRequested;
    if(!v.workspace.isTrusted||!await locate(doc.uri)||stale())return [];
    const controller=new AbortController();
    const sub=token.onCancellationRequested(()=>controller.abort());
    try{
      const lines=range?[range.start.line+1,Math.max(range.start.line+1,range.end.line+(range.end.character?1:0))]:undefined;
      const result=await format(exe,doc.getText(),{tabSize:options.tabSize,insertSpaces:options.insertSpaces,lines,signal:controller.signal});
      if(!result||stale())return [];
      return [v.TextEdit.replace(new v.Range(doc.positionAt(result.start),doc.positionAt(result.end)),result.text)];
    }catch(e){
      if(!stale())output.appendLine('STC C 格式化失败 · '+e.message);
      return [];
    }finally{sub.dispose();}
  }
  ctx.subscriptions.push(
    v.languages.registerDocumentFormattingEditProvider(selector,{provideDocumentFormattingEdits:(doc,options,token)=>edits(doc,null,options,token)}),
    v.languages.registerDocumentRangeFormattingEditProvider(selector,{provideDocumentRangeFormattingEdits:edits}),
    v.languages.registerOnTypeFormattingEditProvider(selector,{
      provideOnTypeFormattingEdits:(doc,pos,ch,options,token)=>edits(doc,doc.lineAt(pos.line).range,options,token)
    },';','}'));
}
module.exports={attach};
