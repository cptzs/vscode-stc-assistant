'use strict';
// Run only via test-stc-hints.ps1 -Native, on a disposable copy.
const v=require('vscode'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const log=s=>fs.appendFileSync(path.join(__dirname,'../hints.log'),s+'\n');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){
  for(let i=0;i<70;i++){const x=await fn();if(x)return x;await delay(250);}
  throw Error('Timed out: '+fn.toString().slice(0,120));
}
exports.run=async()=>{
 try{
  const core=await v.extensions.getExtension('lidranger.mcu-assistant').activate();
  const stc=v.extensions.getExtension('lidranger.stc-assistant'),cpp=v.extensions.getExtension('ms-vscode.cpptools');
  await stc.activate();await core.scan();await cpp.activate();
  const folder=v.workspace.workspaceFolders[0].uri;
  const file=name=>v.Uri.joinPath(folder,name);
  const open=async name=>{
    const doc=await v.workspace.openTextDocument(file(name));
    await v.window.showTextDocument(doc,{preview:false});
    return doc;
  };
  const doc=await open('main.c');
  await until(()=>v.workspace.getConfiguration('C_Cpp',doc.uri).get('default.configurationProvider')===stc.id);
  const diag=d=>v.languages.getDiagnostics(d.uri).filter(e=>e.severity===v.DiagnosticSeverity.Error);
  const command=(name,...args)=>v.commands.executeCommand('vscode.execute'+name+'Provider',doc.uri,...args);
  const pos=(s,n=2)=>{const at=doc.getText().lastIndexOf(s);assert(at>=0,'missing '+s);return doc.positionAt(at+n);};
  const hover=async s=>(await command('Hover',pos(s))).flatMap(h=>h.contents).map(x=>x.value||x).join(' ').replace(/\\([_.*])/g,'$1');
  log('STC '+stc.packageJSON.version+' / C++ '+cpp.packageJSON.version);
  await until(async()=>/Keypad_Init/.test(await hover('Keypad_Init')));
  await delay(1800);
  const symbols=['Keypad_Init','KEYPAD_NONE','SEG_TIMEMODE_NONE','Seg_Show','Timer0_Isr','INTERRUPT'];
  if(/\bUSING\s*\(/.test(doc.getText()))symbols.push('USING');
  for(const s of symbols){
    const content=await hover(s);
    log('hover '+s+' '+content.replace(/\s+/g,' ').slice(0,275));
    assert(content.includes(s),'missing hover '+s);
    if(s==='USING')assert(/#define\s+USING\(bank\)/.test(content));
    if(s==='KEYPAD_NONE')assert(/0xff|255/i.test(content));
    if(s==='SEG_TIMEMODE_NONE')assert(/\b0\b/.test(content));
    if(s==='Timer0_Isr')assert(/void\s+Timer0_Isr\(void\)/.test(content)&&/定时器/.test(content));
    if(s==='Seg_Show')assert(/数码管/.test(content));
  }
  if(doc.getText().includes('SBIT(SampleBit, P1, 2);')){
    for(const name of ['SBIT','SBIT_ADDR','AT']){
      const at=pos(name+'(',1);
      const text=(await command('Hover',at)).flatMap(h=>h.contents).map(x=>x.value||x).join(' ').replace(/\\_/g,'_');
      log('hover '+name+' '+text.replace(/\s+/g,' ').slice(0,190));
      assert(text.includes('#define '+name+'('),'missing macro hover '+name);
      const defs=await command('Definition',at);
      assert(defs.some(x=>/stc_compat\.h$/i.test((x.targetUri||x.uri).fsPath)),name+' macro definition');
    }
    for(const name of ['SampleBit','SampleReady','SampleData']){
      const text=await hover(name);
      assert(text.includes(name),'missing symbol hover '+name);
      const defs=await command('Definition',pos(name));
      assert(defs.some(x=>/main\.c$/i.test((x.targetUri||x.uri).fsPath)),name+' symbol definition');
    }
    log('PASS storage macros and declarations: hover and definition');
  }
  const completion=await command('CompletionItem',pos('Keypad_Init',7));
  assert(completion.items.some(x=>(x.label.label||x.label)==='Keypad_Init'));
  const sign=await command('SignatureHelp',pos('Seg_Show(',9),'(');
  log('signature '+JSON.stringify(sign?.signatures?.[0]?.label));assert.equal(sign?.signatures?.[0]?.parameters.length,2);
  const defs=await command('Definition',pos('Keypad_Init'));
  assert(defs.some(x=>/keypad\.[ch]$/i.test((x.targetUri||x.uri).fsPath)));
  for(const name of ['main.c','keypad.c','seg_display.c','keypad.h','seg_display.h','stc_compat.h']){
    const current=await open(name);await delay(700);
    const errors=diag(current).map(e=>e.source+' '+e.message.slice(0,110));
    log(name+' '+current.languageId+' '+JSON.stringify(errors));
    assert(['c','cpp'].includes(current.languageId)&&!current.isClosed);
    assert.deepEqual(errors,[]);
  }
  await open('main.c');
  const original=doc.getText();
  const edit=new v.WorkspaceEdit();
  edit.insert(doc.uri,doc.positionAt(doc.getText().length),'\nvoid HintTest(void) { bogusHintName45 = 1; }\n');
  assert(await v.workspace.applyEdit(edit));
  const live=await until(()=>diag(doc).find(e=>e.source==='C/C++'&&e.message.includes('bogusHintName45')));
  log('native live error '+live.message);
  await v.commands.executeCommand('undo');
  try{
    await until(()=>doc.getText()===original&&!diag(doc).length);
    log('undo restored main.c and cleared live errors');
  }catch(e){
    log('undo restored='+String(doc.getText()===original)+' active='+v.window.activeTextEditor?.document.fileName);
    log('remaining diagnostics '+JSON.stringify(diag(doc).map(d=>[d.source,d.message.slice(0,250)])));
    throw e;
  }
  log('PASS');
 }catch(e){log(e.stack);throw e;}
};
