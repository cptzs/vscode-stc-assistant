'use strict';
const assert=require('node:assert/strict'),Module=require('node:module');
const sent=[],log=[],state=new Map(),sub={dispose(){}};
let provider,receive,view,visible;
const fake={
  StatusBarAlignment:{Right:1},ThemeColor:class{},CancellationTokenSource:class{dispose(){}},
  workspace:{isTrusted:true},commands:{registerCommand:()=>sub,executeCommand:async()=>{}},
  window:{
    createOutputChannel:()=>({...sub,append:t=>log.push(t)}),
    createStatusBarItem:()=>({...sub,show(){},hide(){}}),
    registerWebviewViewProvider:(_,value)=>{provider=value;return sub;},
    onDidChangeWindowState:()=>sub
  }
};
const load=Module._load;
Module._load=function(n,...args){return n==='vscode'?fake:load.call(this,n,...args);};
const ctx={subscriptions:[],workspaceState:{get:k=>state.get(k),update:(k,v)=>state.set(k,v)}};
const out=require('../messages').create(ctx,require('../overview').create),ui=require('../display').display(ctx,out);
Module._load=load;
const latest=()=>sent.filter(s=>s.type==='reset').at(-1);
view={visible:true,webview:{onDidReceiveMessage:cb=>{receive=cb;return sub;},postMessage:s=>{sent.push(structuredClone(s));}},
  onDidChangeVisibility:cb=>{visible=cb;return sub;},onDidDispose:()=>sub};
provider.resolveWebviewView(view);
(async()=>{
  const dir='project',target='STC8A8K64D4';
  out.info('环境检查');
  await ui.run('check',dir,async()=>({}));
  assert.equal(latest().messages.length,2);
  await ui.run('build',dir,async step=>{
    assert.equal(latest().messages.length,1);assert.equal(latest().messages[0].title,'编译');
    step('正在编译');
    out.usage(dir,{target,bytes:123,memory:{usage:{rom:123,xdata:0},warnings:[]}},true);
    return {target,bytes:123};
  });
  assert.equal(state.size,1);
  const previous=latest().first;
  out.info('其他操作');
  await ui.run('flash',dir,async step=>{
    assert.equal(latest().messages.length,1);assert(latest().first>previous);
    assert.equal(latest().messages[0].title,'编译并下载');
    step('编译阶段');step('下载阶段');
    await assert.rejects(ui.run('build',dir,async()=>({})),/请先停止/);
    throw Error('测试错误');
  });
  receive({action:'ready'});
  const m=latest().messages;assert.equal(m.length,1);assert.equal(m[0].kind,'error');
  assert.equal(m[0].error,'测试错误');assert.match(m[0].log,/编译阶段[\s\S]*下载阶段/);
  assert(!m[0].log.includes('其他操作'));assert(log.join('').includes('环境检查'));
  view.visible=false;await ui.run('build',dir,async()=>null);
  view.visible=true;visible();
  assert.equal(latest().messages.length,1);assert.equal(latest().messages[0].kind,'stopped');
  receive({action:'clear'});assert.equal(latest().messages.length,0);assert.equal(state.size,1);
  console.log('PASS automatic reset on build/download, preserve current stages, errors, stop, hidden feed and raw output');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>ctx.subscriptions.forEach(s=>s.dispose()));
