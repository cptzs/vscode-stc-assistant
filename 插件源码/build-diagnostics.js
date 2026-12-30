'use strict';
const path=require('node:path');
// GCC can report a column either before the severity or in the message.
function diagnostic(line,dir){
  const r=/^(.+?):(\d+)(?::(\d+))?:\s*(fatal error|syntax error|error|warning|note)\b(?:\s+\d+)?\s*:?\s*(.*)$/i.exec(line.trim());
  if(!r)return;
  const severity=r[4].toLowerCase().replace(/^(fatal |syntax )/,'');
  const column=r[3]||r[5].match(/\bcolumn\s+(\d+)/i)?.[1];
  return {file:path.relative(dir,path.resolve(dir,r[1])).replaceAll('\\','/'),line:+r[2],column:column?+column:null,
    severity,message:/^syntax error/i.test(r[4])?r[4]+' '+r[5]:r[5]};
}
module.exports={diagnostic};
