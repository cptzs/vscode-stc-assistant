'use strict';
// Exercise the actual providers selected by VS Code, without opening any board.
const v=require('vscode'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const log=s=>fs.appendFileSync(path.join(__dirname,'../hints.log'),s+'\n');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const text=x=>typeof x==='string'?x:x?.value||'';
const run=(name,...args)=>v.commands.executeCommand('vscode.execute'+name+'Provider',...args);
exports.run=async()=>{
  const shell=await v.extensions.getExtension('lidranger.mcu-assistant').activate();
  const stc=v.extensions.getExtension('lidranger.stc-assistant');
  await stc.activate();
  await shell.scan();
  const file=name=>v.Uri.joinPath(v.workspace.workspaceFolders[0].uri,name);
  const uri=file('main.c');
  await v.window.showTextDocument(await v.workspace.openTextDocument(uri));
  const current=()=>v.workspace.textDocuments.find(doc=>doc.uri.fsPath===uri.fsPath);
  for(let i=0;i<80&&current()?.languageId!=='stc-c';i++)await wait(100);
  const doc=current();
  assert.equal(doc?.languageId,'stc-c');
  log('STC '+stc.packageJSON.version+' language '+doc.languageId);
  if(fs.existsSync(path.join(__dirname,'with-cpptools'))){
    const cpp=v.extensions.getExtension('ms-vscode.cpptools');
    assert(cpp);
    await cpp.activate();
    log('C/C++ '+cpp.packageJSON.version);
  }
  const misses=[];
  function check(key,raw,expected){
    const plain=raw.replace(/\\([\\_`*{}()[\]#+.!\-])/g,'$1').replace(/\s+/g,' ').trim();
    const ok=expected.every(re=>re.test(plain));
    log((ok?'ok ':'FAIL ')+key+' '+JSON.stringify(plain.slice(0,260)));
    if(!ok)misses.push(key);
  }
  function at(name,delta){
    const offset=doc.getText().lastIndexOf(name);
    assert(offset>=0,'Missing reference '+name);
    return doc.positionAt(offset+delta);
  }
  async function inspect(name,...expected){
    const hover=await run('Hover',uri,at(name,2));
    check('hover '+name,hover.flatMap(h=>h.contents).map(text).join(' '),expected);
    const list=await run('CompletionItem',uri,at(name,name.length-1),undefined,40);
    const matches=list.items.filter(x=>(x.label.label||x.label)===name);
    check('complete '+name,matches.map(x=>[x.detail,text(x.documentation),x.label.detail].join(' ')).join(' '),expected);
  }
  const signature=async(position,index)=>{
    const help=await run('SignatureHelp',uri,position,index?',':'(');
    const sig=help?.signatures?.[help.activeSignature??0];
    const key='signature Seg_Show argument '+(index+1)+' ';
    check(key+'active',String(sig?.activeParameter??help?.activeParameter),[index?/^1$/:/^0$/]);
    check(key+'prototype',sig?.label||'',[/\bSeg_Show\s*\(/]);
    check(key+'description',text(sig?.documentation),[/显示数字到数码管/]);
    check(key+'parameter count',String(sig?.parameters?.length),[/^2$/]);
    for(const [i,name,expected] of [[0,'number',/要显示的数字/],[1,'dpPos',/小数点位置/]]){
      const p=sig?.parameters?.[i],label=p?.label;
      const nameText=Array.isArray(label)?sig.label.slice(...label):label;
      check(key+name+' name',nameText||'',[new RegExp('\\b'+name+'\\b')]);
      check(key+name+' documentation',text(p?.documentation),[expected]);
    }
  };
  await inspect('KEYPAD_SHORT',/短按/,/\b1\b/);
  await inspect('SEG_DP_NONE',/不显示小数点/,/\b4\b/);
  const definitions=await run('Definition',uri,at('SEG_DP_NONE',2));
  assert(definitions.some(d=>path.basename((d.targetUri||d.uri).fsPath)==='seg_display.h'),'Missing enum definition');
  log('ok definition SEG_DP_NONE');
  await inspect('KEYPAD_NONE',/无按键/,/0xff/i);
  await inspect('Keypad_Init',/矩阵键盘初始化/);
  await inspect('Seg_Show',/显示数字到数码管/);
  await signature(at('Seg_Show(','Seg_Show('.length),0);
  // The real project casts an indexed expression. The standalone example
  // puts an extra comma inside a nested call, which must not advance Seg_Show.
  const call=doc.getText().lastIndexOf('Seg_Show(');
  const comma=doc.getText().lastIndexOf(',',doc.getText().lastIndexOf('SEG_DP_NONE'));
  assert(comma>call&&/\(\s*\(\s*\w+\s*\)/.test(doc.getText().slice(call,comma)));
  await signature(doc.positionAt(comma+1),1);
  async function update(document,pattern,change){
    const m=pattern.exec(document.getText());
    assert(m,'Missing fixture '+pattern);
    const edit=new v.WorkspaceEdit();
    edit.replace(document.uri,new v.Range(document.positionAt(m.index),document.positionAt(m.index+m[0].length)),change);
    assert(await v.workspace.applyEdit(edit));
    assert(document.isDirty);
  }
  const header=await v.workspace.openTextDocument(file('seg_display.h'));
  await update(header,/SEG_DP_NONE\s*=\s*4/,'SEG_DP_NONE = 17');
  await update(doc,/#define\s+KEYPAD_NONE\s+0xFF/i,'#define KEYPAD_NONE 0xBC');
  await update(doc,/矩阵键盘初始化/,'未保存键盘说明');
  await inspect('KEYPAD_NONE',/0xbc/i,/无按键/);
  await inspect('SEG_DP_NONE',/\b17\b/,/不显示小数点/);
  await inspect('Keypad_Init',/未保存键盘说明/);
  assert(doc.isDirty&&header.isDirty);
  assert.deepEqual(misses,[],'Missing hints: '+misses.join(', '));
  log('PASS');
};
