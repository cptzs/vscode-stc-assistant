'use strict';
// Isolated extension host, no file writes, downloads or compiler required.
const assert=require('node:assert/strict'),Module=require('node:module'),pkg=require('../package.json');
const panels=[],settings=new Map(),calls=[];
let checks=0,deploys=0,missing=true;
const resources={
  async check(){checks++;return {rows:[{name:'STC251-CLI 0.93',state:'ready'},{state:missing?'missing':'ready'}]};},
  async deploy(){deploys++;missing=false;}
};
const host={
  workspace:{isTrusted:false,textDocuments:[]},commands:{executeCommand:id=>calls.push(id)},
  Uri:{file:fsPath=>({fsPath})},ViewColumn:{Active:1},
  DiagnosticSeverity:{Error:0,Warning:1},
  Diagnostic:class{constructor(range,message,severity){Object.assign(this,{range,message,severity});}},
  Range:class{constructor(line){this.start={line};}},
  window:{createWebviewPanel(){
    const p={reveals:0,reveal(){p.reveals++;},onDidDispose(fn){p.dispose=fn;},
      webview:{onDidReceiveMessage(fn){p.send=fn;},postMessage(data){p.last=data;}}};
    panels.push(p);return p;
  }}
};
const load=Module._load;
Module._load=function(n,...args){return n==='vscode'?host:n==='./resources'?resources:load.call(this,n,...args);};
const {attach}=require('../resource-panel'),{collect}=require('../language');
Module._load=load;
function start(){
  const ctx={globalStorageUri:{fsPath:'unused'},globalState:{get:k=>settings.get(k),update:(k,v)=>settings.set(k,v)},subscriptions:[]};
  return attach(ctx,{}, {busy:()=>false,run:(_,__,fn)=>fn(()=>{})},console,()=>{});
}
async function run(){
  assert(pkg.activationEvents.includes('onStartupFinished'));
  assert(pkg.contributes.menus['view/title'].some(m=>m.command==='stcAssistant.resources'&&m.when==='view == stcAssistant.toolbar'));
  const setup=start();
  await setup.suggest();setup.open();assert.equal(checks,0);assert.equal(panels.length,0);
  host.workspace.isTrusted=true;
  await Promise.all([setup.suggest(),setup.suggest()]);
  assert.equal(checks,1);assert.equal(panels.length,1);assert(setup.state.needed);
  const page=panels[0];
  await page.send({action:'check'});setup.open();assert.equal(page.reveals,1);
  await page.send({action:'create'});assert.equal(calls.length,0);
  await page.send({action:'deploy',consent:false});assert.equal(deploys,0);
  page.dispose();
  const again=start();await again.suggest();assert.equal(panels.length,1);assert(again.state.needed);
  again.open();const retry=panels[1];await retry.send({action:'check'});
  await retry.send({action:'deploy',consent:true});assert.equal(deploys,1);assert(!again.state.needed);
  await retry.send({action:'create'});assert.deepEqual(calls,['stcAssistant.newProject']);
  settings.clear();const ready=start();await ready.suggest();assert.equal(panels.length,2);assert.equal(ready.state.version,'0.93');

  const snap={config:{sources:['main.c']},files:[{path:'main.c',content:'#include <STC8A8K64D4.H>\nvoid main(void){\n q=n/0;\n}'}]};
  const notices=[];
  const entries=collect('.',snap,'告警 3 条:\n  ⚠️ 运行期除法/取模（5 处）的除数可能为 0：详情\n ⚠️ main.c 第 3 行: 定位提示\n ⚠️ other.c 第 8 行: 其他提醒',null,{warnings:[]},notices);
  assert.equal(entries.length,1);assert.equal(entries[0][1].length,1);
  assert.equal(entries[0][1][0].range.start.line,2);assert.equal(entries[0][1][0].severity,1);
  assert.equal(notices.length,2);assert.match(notices[0],/5 处/);
  const error=collect('.',snap,'编译失败:\n第 3 行: 除数为常量 0',Error(),null);
  assert.equal(error[0][1][0].range.start.line,2);assert.equal(error[0][1][0].severity,0);
  console.log('PASS first-run setup, consent, manual reopen, project notices and source diagnostics');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
