'use strict';
// Run in a fresh Node process, without VS Code, extensions, devices or SDKs.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {isBuiltin}=require('node:module'),{Script}=require('node:vm');
const dir=path.resolve(__dirname,'..'),packages=require('../packages.json'),roles=require('../architecture.json');
const layers=new Map(),allowed={
  backend:['backend'],editor:['backend','editor'],cli:['backend','cli'],worker:['backend']
};
const js=f=>/\.(?:[cm]?js)$/i.test(f);
for(const [role,files] of Object.entries(roles)){
  assert(Object.hasOwn(allowed,role),role);
  for(const f of files){
    assert(!layers.has(f),'Duplicate architecture entry '+f);
    layers.set(f,role);
  }
}
const shipped=new Set(Object.values(packages).flat().filter(js));
const sorted=set=>[...set].sort();
assert.deepEqual(sorted(layers.keys()),sorted(shipped),'Classify every shipped module in architecture.json');
assert.deepEqual(fs.readdirSync(dir).filter(js).sort(),sorted(shipped).filter(n=>!n.includes('/')),'Add new modules to packages.json');
for(const id of ['mcu','stc','stm']){
  const spec=require('../'+(id==='stc'?'':id+'.')+'package.json');
  assert.equal(layers.get(spec.main.slice(2)),'editor',id);
  assert.equal(layers.get(id+'-cli.js'),'cli',id);
}
assert.deepEqual([...roles.worker].sort(),['export-map.cjs','stc-debug-worker.js','stm-debug-worker.js']);
function check(file,src,files){
  const role=layers.get(file);
  const deny=why=>{throw Error(file+' ['+role+'] '+why);};
  if(role!=='editor'){
    if(/\b(?:acquireVsCodeApi|vscode|WorkspaceEdit|createWebviewPanel|show(?:WarningMessage|ErrorMessage|InformationMessage|QuickPick|OpenDialog|InputBox)|c_cpp_properties\.json)\b|\.(?:workspaceState|globalState|globalStorageUri|textDocuments|fsPath|workspace|webview|appendLine)\b/.test(
        src.replace(/^\s*\/\/.*$/gm,'').replace(/['"]\.vscode['"]/g,"''")))deny('editor API outside editor layer');
    if(role==='backend'&&/\bprocess\.(?:argv|stdout|stderr|stdin|exit|send)\b|\bconsole\.(?:log|error|warn)\s*\(/.test(src))deny('process I/O belongs to the entry point');
  }
  // The only runtime dispatch is the validated brand entry selected by platforms.json.
  const text=file==='mcu-cli.js'?src.replace("require(path.join(ext.dir,key+'-cli.js'))","null"):src;
  if(/\b(?:import\s*\(|createRequire\s*\(|module\.require|require\.resolve|require\s*\(\s*[^'"\s])/.test(text))
    deny('use literal CommonJS imports');
  for(const match of text.matchAll(/\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g)){
    const id=match[2];
    if(isBuiltin(id)||role==='editor'&&id==='vscode')continue;
    if(!id.startsWith('./'))deny('unexpected dependency '+id);
    const rel=path.posix.join(path.posix.dirname(file),id);
    if(rel==='offline/stdlib-manifest.json'&&files.includes('standard.js'))continue;
    const dest=files.includes(rel)?rel:rel+'.js';
    if(!files.includes(dest))deny('missing packaged dependency '+id);
    if(js(dest)&&!allowed[role].includes(layers.get(dest)))deny('cannot depend on '+dest+' ['+layers.get(dest)+']');
  }
  const residual=text.replace(/\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g,'');
  if(/\brequire\s*\(/.test(residual))deny('non-literal require');
}
for(const [name,files] of Object.entries(packages)){
  for(const f of files.filter(js)){
    const src=fs.readFileSync(path.join(dir,f),'utf8');
    new Script(src,{filename:name+'/'+f});
    check(f,src,files);
  }
}
// Negative fixtures ensure the gate detects lazy imports too, even if never invoked.
for(const bad of ["require('vscode')","const lazy=()=>require('./tree-actions')","require('./stc-cli')",
  "require('./'+name)","import('vscode')","api.workspace.textDocuments","window.showOpenDialog({})","process.stdout.write('hi')"])
  assert.throws(()=>check('project.js',bad,packages.stc),/project\.js/);
assert.throws(()=>check('stc-cli.js',"require('./language')",packages.stc),/cannot depend/);
assert.throws(()=>check('management.js',"require('./stc-cli')",packages.stc),/cannot depend/);
// Also execute every service's module initializer. No fake VS Code host and no preloaded compiler hook.
assert.throws(()=>check('stm-debug-worker.js',`require('./stm-cli')`,packages.stm),/cannot depend/);
assert.throws(()=>check('stc-debug-worker.js',`require('vscode')`,packages.stc),/editor API/);
for(const f of [...roles.backend,...roles.cli])require(path.join(dir,f));
console.log('PASS architecture: '+roles.backend.length+' backend, '+roles.editor.length+' editor, '+roles.cli.length+' CLI, 2 debug workers, 1 compiler hook');
