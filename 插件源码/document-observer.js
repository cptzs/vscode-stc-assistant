'use strict';
const {claim}=require('./document-guard');
function attach(context,workspace){
  const held=new Map();
  function release(doc){
    const item=held.get(doc);
    if(!item)return;
    held.delete(doc);clearTimeout(item.timer);item.close?.();
  }
  function update(doc){
    if(!doc?.isDirty||doc.isClosed)return release(doc);
    if(doc.uri.scheme!=='file'||!/(?:\.[ch]|(?:^|[\\/])stc\.json)$/i.test(doc.fileName)||held.has(doc))return;
    const item={};held.set(doc,item);
    async function hold(){
      const close=await claim(doc.fileName).catch(()=>null);
      if(held.get(doc)!==item)return close?.();
      if(close)item.close=close;
      else item.timer=setTimeout(hold,250);
    }
    void hold();
  }
  for(const doc of workspace.textDocuments||[])update(doc);
  for(const handler of [workspace.onDidChangeTextDocument?.(e=>update(e.document)),
    workspace.onDidSaveTextDocument?.(release),workspace.onDidCloseTextDocument?.(release)])
    if(handler)context.subscriptions.push(handler);
  context.subscriptions.push({dispose(){for(const doc of held.keys())release(doc);}});
}
module.exports={attach};
