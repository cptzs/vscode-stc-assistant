'use strict';
// The controller uses the real VS Code diff provider, WorkspaceEdit and save
// APIs. Only the decision in its final confirmation dialog is supplied here.
const v=require('vscode'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..','样例');
const log=s=>fs.appendFileSync(path.join(__dirname,'../conversion.log'),s+'\n');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const normalize=s=>s.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
async function run(){
  assert.equal(v.workspace.workspaceFolders.length,1);
  assert.equal(fs.realpathSync.native(v.workspace.workspaceFolders[0].uri.fsPath),fs.realpathSync.native(root));
  const source=fs.readFileSync(path.join(__dirname,'source.txt'),'utf8').trim();
  const {create}=require(path.join(source,'stc-convert-editor'));
  const {inspect}=require(path.join(source,'stc-project-service'));
  const compat=require(path.join(source,'stc-compat'));
  const file=path.join(root,'main.c'),header=path.join(root,compat.file);
  const config=fs.readFileSync(path.join(root,'stc.json'),'utf8');
  const original='\uFEFF/// @brief 定时器\r\nsbit Lamp = P1 ^ 0;\r\nsbit Latch = 0x93;\r\nuint8_t xdata values[4] _at_ 0x0100;\r\nvoid Tick(void) interrupt 1 using 2 { Lamp = 1; }\r\nvoid main(void) { while(1) {} }\r\n';
  fs.writeFileSync(file,original,{flag:'wx'});
  let approve=false,dialogs=0;
  const c=create(root,()=>true,async (question,opts,button)=>{
    assert.equal(button,'应用转换');assert(opts.modal);
    assert(opts.detail.includes('main.c')&&opts.detail.includes(compat.file));
    dialogs++;
    return approve?button:undefined;
  });
  async function preview(){
    const {stamp}=await inspect(root);
    await c.handle({action:'compatPreview',stamp});
    const result=c.summary(stamp);
    return {...result,send:(action,index)=>c.handle({action,index,token:result.token,stamp})};
  }
  try{
    const doc=await v.workspace.openTextDocument(v.Uri.file(file));
    const focus=()=>v.window.showTextDocument(doc,{viewColumn:v.ViewColumn.One,preview:false,preserveFocus:false});
    await focus();
    const p=await preview();
    assert.equal(p.count,4);assert.equal(p.files.length,2);
    await p.send('compatDiff',p.files.findIndex(f=>f.path==='main.c'));
    const sides=()=>v.workspace.textDocuments.filter(d=>d.uri.scheme.startsWith('stc-conversion-'));
    for(let i=0;i<50&&sides().length!==2;i++)await pause(100);
    assert.equal(sides().length,2);
    const text=side=>sides().find(d=>d.uri.path.endsWith('/'+side+'/main.c')).getText();
    assert.equal(normalize(text('before')),normalize(original));
    const expected=text('after');
    assert.match(expected,/void Tick\(void\) INTERRUPT\(1\) USING\(2\)/);
    assert.match(expected,/\bSBIT\(Lamp, P1, 0\)/);
    assert.match(expected,/\bSBIT_ADDR\(Latch, 0x93\)/);
    assert.match(expected,/values\[4\] AT\(0x0100\)/);
    assert(!fs.existsSync(header));assert.equal(fs.readFileSync(file,'utf8'),original);
    assert.match(await p.send('compatApply'),/已取消/);
    assert(!fs.existsSync(header));assert.equal(fs.readFileSync(file,'utf8'),original);
    log('PASS preview, read-only diff, cancel');
    approve=true;
    const apply=await preview();
    assert.match(await apply.send('compatApply'),/已转换并保存/);
    assert.equal(dialogs,2);
    assert.equal(doc.isDirty,false);
    const saved=fs.readFileSync(file,'utf8');
    assert.equal(saved,'\uFEFF'+normalize(expected).replace(/\n/g,'\r\n'));
    assert.equal(fs.readFileSync(header,'utf8'),compat.header.replace(/\n/g,'\r\n'));
    assert.equal((await preview()).files.length,0);
    log('PASS apply, save, BOM/CRLF, header, repeated preview');
    await focus();
    await Promise.race([v.commands.executeCommand('undo'),pause(6000).then(()=>{throw Error('Undo timeout');})]);
    assert.equal(doc.getText(),original.slice(1));
    if(doc.isDirty)assert(await doc.save());
    assert.equal(fs.readFileSync(file,'utf8'),original);
    assert.equal(fs.readFileSync(path.join(root,'stc.json'),'utf8'),config);
    log('PASS undo source, save original bytes, unchanged stc.json');
    assert(!fs.existsSync(header),'Created header must be removed by undo');
    log('PASS undo header');
  }finally{c.dispose();}
}
exports.run=async()=>{
  try{await run();log('PASS');}
  catch(error){log(error.stack||String(error));throw error;}
};
