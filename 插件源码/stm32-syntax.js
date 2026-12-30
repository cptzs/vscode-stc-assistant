'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const arm=require('./stm32-build'),project=require('./stm32-project');
// CMake emits a quoted Windows compiler command. Tokenize it without invoking a shell.
function splitCommand(s){
  const args=[];
  for(let i=0;i<s.length;){
    if(/\s/.test(s[i])){i++;continue;}
    let arg='',quoted=false;
    while(i<s.length&&(quoted||!/\s/.test(s[i]))){
      let n=0;
      while(s[i]==='\\'){i++;n++;}
      if(s[i]==='"'){
        arg+='\\'.repeat(n>>1);
        if(n%2)arg+='"';else quoted=!quoted;
        i++;
      }else{
        arg+='\\'.repeat(n);
        if(i<s.length&&(quoted||!/\s/.test(s[i])))arg+=s[i++];
      }
    }
    if(quoted)throw Error('编译数据库中的引号不匹配。');
    args.push(arg);
  }
  return args;
}
const equal=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
function syntaxArgs(row,source,gcc,buffer){
  const [compiler,...flags]=row.arguments||splitCommand(row.command);
  if(!equal(compiler,gcc))throw Error('源文件编译器与工程配置不一致。');
  const args=[];
  let found=0;
  for(let i=0;i<flags.length;i++){
    const flag=flags[i];
    if(['-o','-MF','-MT','-MQ','-MJ'].includes(flag)){i++;continue;}
    if(['-c','-MD','-MMD','-MP','-fstack-usage'].includes(flag))continue;
    if(flag.startsWith('@'))throw Error('暂不支持响应文件，请用整工程检查。');
    if(equal(path.resolve(row.directory,flag),source)){found++;continue;}
    args.push(flag);
  }
  if(found!==1)throw Error('找不到唯一的编译输入。');
  args.push('-fsyntax-only','-fdiagnostics-color=never');
  if(buffer)args.push('-fno-diagnostics-show-caret','-iquote',path.dirname(source),'-x','c','-');
  else args.push(source);
  return args;
}
// GCC can reopen a #line path to render its caret, even for stdin. Keep
// logical filenames for __FILE__ and locations, render only our own snapshot.
function snapshotExcerpt(source,text){
  const lines=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/);
  return line=>{
    const match=/^(.+?):(\d+):(?:\d+:)?\s+(?:fatal error|error|warning|note):/.exec(line);
    if(!match||!equal(source,match[1]))return line;
    const excerpt=lines[Number(match[2])-1];
    if(excerpt===undefined)return line;
    return line+'\n '+match[2]+' | '+excerpt.slice(0,512).replace(/[\x00-\x08\x0b-\x1f\x7f]/g,' ');
  };
}
async function syntax(dir,file,options,text){
  const invalid=message=>{throw Object.assign(Error(message),{code:'SOURCE'});};
  const source=path.resolve(dir,file);
  if(!/\.c$/i.test(source)||!project.inside(dir,source)||!project.inside(dir,await fs.realpath(source)))
    invalid('请选择本工程已参与编译的 C 文件。');
  const {database,t}=await arm.configure(dir,options);
  const rows=JSON.parse(await fs.readFile(database,'utf8'));
  const match=rows.filter(r=>equal(path.resolve(r.directory,r.file),source));
  if(match.length!==1)invalid('文件没有唯一的编译记录，请核对 CMake 目标。');
  const row=match[0],args=syntaxArgs(row,source,t.gcc,text!==undefined);
  let stdin;
  if(text!==undefined){
    stdin='#line 1 '+JSON.stringify(source.replaceAll('\\','/'))+'\n'+text.replace(/^\uFEFF/,'');
  }
  await arm.run(t.gcc,args,row.directory,t.env,{step:options.step,log:options.log,stdin,formatLine:text===undefined?undefined:snapshotExcerpt(source,text)});
  return {validation:'translation-unit'};
}
module.exports={syntax,splitCommand,syntaxArgs,snapshotExcerpt};
