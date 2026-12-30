'use strict';
// Local formatting only. Never write the source file or load project-provided executables.
const {execFile}=require('node:child_process');
const path=require('node:path');
function style(tabSize,insertSpaces){
  const width=Number.isInteger(tabSize)&&tabSize>=1&&tabSize<=16?tabSize:4;
  return '{BasedOnStyle: Microsoft, ColumnLimit: 0, SortIncludes: Never, ReflowComments: false, '+
    'BreakStringLiterals: false, FixNamespaceComments: false, IndentWidth: '+width+', TabWidth: '+width+
    ', UseTab: '+(insertSpaces===false?'ForIndentation':'Never')+'}';
}
function minimalEdit(before,after){
  if(before===after)return;
  if(before.replace(/\s/g,'')!==after.replace(/\s/g,''))throw Error('格式化结果包含非空白字符改动，已保留原文。');
  let start=0,end=before.length,next=after.length;
  while(start<end&&before[start]===after[start])start++;
  while(end>start&&next>start&&before[end-1]===after[next-1]){end--;next--;}
  if(before[start-1]==='\r')start--;
  if(before[end-1]==='\r'&&before[end]==='\n'){end++;next++;}
  return {start,end,text:after.slice(start,next)};
}
async function format(exe,text,{tabSize,insertSpaces,lines,signal}={}){
  if(!path.isAbsolute(exe))throw Error('需要本地 clang-format 路径。');
  if(!text.length||text.length>2*1024*1024||signal?.aborted)return;
  const args=['--assume-filename=main.c','--style='+style(tabSize,insertSpaces)];
  if(lines){
    const [first,last]=lines;
    if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first)throw Error('格式化范围不正确。');
    args.push('--lines='+first+':'+last);
  }
  const result=await new Promise((resolve,reject)=>{
    const child=execFile(exe,args,{windowsHide:true,encoding:'utf8',timeout:3500,maxBuffer:12*1024*1024,signal},
      (error,out)=>error?reject(error):resolve(out));
    child.stdin?.on('error',reject);
    child.stdin?.end(text,'utf8');
  });
  if(signal?.aborted)return;
  const eol=text.includes('\r\n')?'\r\n':'\n';
  return minimalEdit(text,result.replace(/\r?\n/g,eol));
}
module.exports={format,minimalEdit};
