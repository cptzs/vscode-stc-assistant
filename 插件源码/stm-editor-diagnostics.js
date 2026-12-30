'use strict';
const v=require('vscode'),path=require('node:path');
const {diagnostic}=require('./build-diagnostics');
const {inside}=require('./stm32-project');
function append(rows,dir,line,source){
  const hit=diagnostic(line,dir);
  if(!hit||hit.severity==='note')return;
  const file=path.resolve(dir,hit.file);
  if(!inside(dir,file))return;
  const start=new v.Position(Math.max(0,hit.line-1),Math.max(0,(hit.column||1)-1));
  const severity=hit.severity==='warning'?v.DiagnosticSeverity.Warning:v.DiagnosticSeverity.Error;
  const item=new v.Diagnostic(new v.Range(start,start.translate(0,1)),hit.message,severity);
  item.source=source;
  if(!rows.has(file))rows.set(file,[]);
  rows.get(file).push(item);
}
module.exports={append};
