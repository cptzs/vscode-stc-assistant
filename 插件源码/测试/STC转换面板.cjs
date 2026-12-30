'use strict';
// Same panel controller, real project snapshots, synthetic VS Code documents.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),Module=require('node:module');
const assert=require('node:assert/strict');
const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'stc-preview-')));
const source='\uFEFF/// @brief 定时器\r\nvoid Tick(void) interrupt 1 using 2 {}\r\n';
const service=require('../stc-project-service'),compat=require('../stc-compat');
const html=require('../management-panel').html();
for(const item of ['兼容宏转换','预览转换','应用转换','查看差异','compatApply','compatCancel'])
  assert(html.includes(item),item);
assert.doesNotMatch(html,/\.innerHTML|eval\(/);
let confirm,writes=0,disposed=false,provider,diffs=[],opened=0,allowed=true;
const host={
  Uri:{
    file:fsPath=>({fsPath,scheme:'file'}),
    from:({scheme,path})=>({scheme,path,toString(){return scheme+':'+path;}})
  },
  WorkspaceEdit:class{
    ops=[];
    createFile(uri,opts){assert(!opts.overwrite&&!opts.ignoreIfExists);this.ops.push({uri,opts});}
    replace(uri,range,text){this.ops.push({uri,range,text});}
  },
  ViewColumn:{Beside:2},
  Range:class{constructor(start,end){this.start=start;this.end=end;}},
  window:{showWarningMessage:async(label,opts,approve)=>{
    assert(opts.modal&&opts.detail.includes('main.c'));assert.equal(approve,'应用转换');
    return await confirm(approve);
  }},
  commands:{executeCommand:async(name,a,b)=>{
    assert.equal(name,'vscode.diff');
    assert.notEqual(a.scheme,'file');assert.notEqual(b.scheme,'file');
    diffs.push([provider.provideTextDocumentContent(a),provider.provideTextDocumentContent(b)]);
  }},
  workspace:{
    isTrusted:true,textDocuments:[],
    registerTextDocumentContentProvider(s,p){provider=p;return {dispose(){disposed=true;}};},
    async openTextDocument(uri){
      const existing=this.textDocuments.find(d=>d.uri.fsPath===uri.fsPath);
      if(existing)return existing;
      opened++;
      const bytes=fs.readFileSync(uri.fsPath,'utf8'),bom=bytes.startsWith('\uFEFF')?'\uFEFF':'';
      const doc={uri,version:1,isDirty:false,text:bytes.slice(bom.length),positionAt:n=>n,
        getText(){return this.text;},
        async save(){fs.writeFileSync(uri.fsPath,bom+this.text);this.isDirty=false;return true;}};
      this.textDocuments.push(doc);return doc;
    },
    async applyEdit(edit){
      writes++;
      for(const {uri,range,text,opts} of edit.ops){
        if(opts)fs.writeFileSync(uri.fsPath,opts.contents,{flag:'wx'});
        else{
          const doc=await this.openTextDocument(uri);
          assert.equal(range.start,0);assert.equal(range.end,doc.getText().length);
          doc.text=text;doc.version++;doc.isDirty=true;
        }
      }
      return true;
    }
  }
};
const load=Module._load;
Module._load=function(n,...a){return n==='vscode'?host:load.call(this,n,...a);};
const controller=require('../stc-convert-editor');
Module._load=load;
async function fixture(name){
  const dir=path.join(base,name);fs.mkdirSync(dir);
  const save=(f,t)=>fs.writeFileSync(path.join(dir,f),t);
  save('stc.json','{"target":"STC8A8K64D4","sources":["main.c"]}');
  save('main.c',source);
  const view=controller.create(dir,()=>allowed);
  const file=n=>path.join(dir,n);
  async function preview(){
    const {stamp}=await service.inspect(dir);
    await view.handle({action:'compatPreview',stamp});
    const result=view.summary(stamp);
    return {...result,send:(action,o)=>view.handle({action,stamp,token:result.token,...o})};
  }
  return {view,file,preview,save};
}
async function run(){
  const {preview,view,file}=await fixture('预览与取消');
  const p=await preview();
  assert.equal(p.count,1);assert.equal(p.files.length,2);assert.equal(opened,0);
  assert(!p.files.some(f=>'before' in f||'after' in f));assert(!fs.existsSync(file(compat.file)));
  await p.send('compatDiff',{index:p.files.findIndex(f=>f.path==='main.c')});
  assert.match(diffs[0][0],/interrupt 1/);assert.match(diffs[0][1],/void Tick\(void\) INTERRUPT\(1\) USING\(2\)/);
  await assert.rejects(p.send('compatDiff',{index:'../main.c'}));
  await assert.rejects(p.send('compatApply',{token:'forged'}));
  await p.send('compatCancel');await assert.rejects(p.send('compatApply'));
  confirm=()=>undefined;
  await (await preview()).send('compatApply');
  assert.equal(opened,0);assert.equal(writes,0);assert.equal(fs.readFileSync(file('main.c'),'utf8'),source);
  view.dispose();assert(disposed);

  for(const reason of ['dirty','changed','revised','added','trust','busy']){
    const {preview,file,save}=await fixture(reason);
    const doc=await host.workspace.openTextDocument(host.Uri.file(file('main.c')));
    doc.isDirty=true;await assert.rejects(preview(),/保存/);doc.isDirty=false;
    const current=await preview();
    confirm=approve=>{
      if(reason==='dirty')doc.isDirty=true;
      if(reason==='changed')save('main.c',source+'// changed\n');
      if(reason==='revised')doc.version++;
      if(reason==='added')save(compat.file,'preserve');
      if(reason==='trust')host.workspace.isTrusted=false;
      if(reason==='busy')allowed=false;
      return approve;
    };
    await assert.rejects(current.send('compatApply'));
    host.workspace.isTrusted=allowed=true;
    assert.equal(writes,0);
    if(reason==='added'){
      assert.equal(fs.readFileSync(file(compat.file),'utf8'),'preserve');
      const blocked=await preview();
      assert(!blocked.files.length&&blocked.issues.some(i=>i.blocking));
      await assert.rejects(blocked.send('compatApply'));assert.equal(writes,0);
    }else assert(!fs.existsSync(file(compat.file)));
  }
  const current=await fixture('应用'),m=await current.preview();
  confirm=approve=>approve;
  await m.send('compatApply',{files:[{path:'../override.c',after:'void bad();'}]});
  assert.equal(writes,1);assert(!fs.existsSync(path.join(base,'override.c')));
  const changed=fs.readFileSync(current.file('main.c'),'utf8');
  assert(changed.startsWith('\uFEFF#include "stc_compat.h"\r\n'));
  assert.match(changed,/void Tick\(void\) INTERRUPT\(1\) USING\(2\)/);
  assert.equal(fs.readFileSync(current.file(compat.file),'utf8').replaceAll('\r\n','\n'),compat.header);
  await assert.rejects(m.send('compatApply'));
  assert.equal((await current.preview()).files.length,0);
  console.log('PASS compatibility panel, immutable diff, cancel, dirty, stale, forged, conflict, trust, busy, one edit and replay');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
