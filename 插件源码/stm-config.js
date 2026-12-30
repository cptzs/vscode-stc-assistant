'use strict';
const v=require('vscode'),managed=require('./stm-managed');
let storage;
function bind(home){storage=home;}
function current(){
  const config=v.workspace.getConfiguration('stmAssistant');
  const raw=Object.fromEntries(Object.keys(require('./stm-tool-inspect').tools).map(k=>[k,config.get(k)||undefined]));
  let selected;
  try{selected=managed.resolve(storage,raw);}catch{selected=raw;}
  return {get:(key,fallback)=>selected[key]??config.get(key,fallback),update:(...args)=>config.update(...args)};
}
module.exports={bind,current};

