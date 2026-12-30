'use strict';
// Pure snapshot-to-preview transform. No filesystem access or compiler calls.
const {posix}=require('node:path');
const project=require('./project'),{scan}=require('./semantic');
const compat=require('./stc-compat');
const standard=require('./offline/stdlib-manifest.json');
const reserved=new Set([...Object.values(project.devices).map(x=>project.key(x.header)),
  ...Object.keys(standard.files).map(name=>posix.basename(name))]);
const identifier=s=>typeof s==='string'&&/^[A-Za-z_]\w*$/.test(s);
const number=s=>typeof s==='string'&&/^(?:0[xX][0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)$/.test(s);
const byte=s=>number(s)&&(/^0\d/.test(s)?parseInt(s,8):Number(s))<=255;
const macros=new Set([...compat.header.matchAll(/^#define\s+(\w+)/gm)].map(m=>m[1]));
const dialect=/^((?:__)?(?:sbit|interrupt|using)|_{1,3}at_)$/;
const include='#include "'+compat.file+'"';
const newline=text=>text.match(/\r\n?|\n/)?.[0]||'\n';
const references=name=>project.key(posix.normalize(project.slash(name)))===compat.file;
const boundary=t=>!t||t.op!==undefined||t.s===';'||t.s==='}';

// Only replace complete declarations. The semantic scanner discards comments,
// quoted literals and preprocessor bodies. Verify the intervening original
// text as well: never swallow an inline comment, a splice or a literal.
function convert(text,{ensureHeader=false}={}){
  if(typeof text!=='string')throw Error('无法读取源文件文本。');
  const changes=[],issues=[],edits=[];
  const issue=(line,message,flags={})=>issues.push({line,message,...flags});
  if(text.length>2*1024*1024||/<<AICUBE_USER_|USER CODE (?:BEGIN|END)|^[ \t]*(?:\/\/|\/\*|\*)[ \t]*@generated\b/im.test(text)){
    issue(1,'保留超大文件或带有生成器管理标记的文件，请手动核对。');
    return {text,changes,issues};
  }
  if(/[\0\uFFFD]/.test(text)){
    issue(1,'文件可能含有二进制内容或无效编码，请先检查编码。');
    return {text,changes,issues};
  }
  const starts=[0];
  for(const m of text.matchAll(/\r\n?|\n/g))starts.push(m.index+m[0].length);
  const {items:a}=scan(text);
  const s=i=>a[i]?.s;
  const at=i=>starts[a[i].line]+a[i].x;
  const end=i=>at(i)+s(i).length;
  function edit(i,j,after){
    for(let k=i;k<j;k++)if(!/^\s*$/.test(text.slice(end(k),at(k+1))))return false;
    const from=at(i),to=end(j);
    edits.push({from,to,after});
    changes.push({line:a[i].line+1,message:text.slice(from,to).replace(/\s+/g,' ')+' → '+after});
    return true;
  }
  function signature(fn,vector,bank){
    return 'void '+fn+'(void) INTERRUPT('+vector+')'+(bank===undefined?'':' USING('+bank+')');
  }
  function atDeclaration(start){
    return boundary(a[start-1])||s(start-1)==='static'&&boundary(a[start-2]);
  }
  function legacy(i){
    const banked=s(i)==='STC_ISR_USING',fn=s(i+2),vector=s(i+4);
    const last=i+(banked?7:5);
    if(!atDeclaration(i)||s(i+1)!=='('||!identifier(fn)||s(i+3)!==','||
       !(identifier(vector)||byte(vector))||s(last)!==')'||s(last+1)!=='{')return false;
    if(banked&&(s(i+5)!==','||!/^[0-3]$/.test(s(i+6))))return false;
    return edit(i,last,signature(fn,vector,banked?s(i+6):undefined));
  }
  function isr(i){
    let j=i-1;
    if(s(j--)!==')')return false;
    if(s(j)==='void')j--;
    if(s(j--)!=='('||!identifier(s(j))||s(j-1)!=='void')return false;
    const fn=s(j),start=j-1;
    if(!atDeclaration(start))return false;
    const vector=s(i+1);
    if(!identifier(vector)&&!byte(vector))return false;
    if(s(i+2)==='{')return edit(start,i+1,signature(fn,vector));
    if(!/^(?:__)?using$/.test(s(i+2))||!/^[0-3]$/.test(s(i+3))||s(i+4)!=='{')return false;
    return edit(start,i+3,signature(fn,vector,s(i+3)));
  }
  function bit(i){
    if(!boundary(a[i-1])||!identifier(s(i+1))||s(i+2)!=='=')return false;
    const pin=s(i+1),port=s(i+3);
    if(s(i+4)===';'&&byte(port))return edit(i,i+3,'SBIT_ADDR('+pin+', '+port+')');
    if(!(identifier(port)||byte(port))||s(i+4)!=='^'||!/^[0-7]$/.test(s(i+5))||s(i+6)!==';')return false;
    return edit(i,i+5,'SBIT('+pin+', '+port+', '+s(i+5)+')');
  }
  function suffix(i,keyword){
    if(keyword==='using'){
      if(s(i-1)!==')'||!/^[0-3]$/.test(s(i+1))||s(i+2)!=='{')return false;
      let j=i-2;
      while(j>=0&&i-j<128&&!boundary(a[j])&&s(j)!=='('&&s(j)!==')')j--;
      if(s(j)!=='('||!identifier(s(j-1))||!(identifier(s(j-2))||s(j-2)==='*'))return false;
      return edit(i,i+1,'USING('+s(i+1)+')');
    }
    if(!(number(s(i+1))||identifier(s(i+1)))||![';','='].includes(s(i+2))||!objectBefore(i))return false;
    return edit(i,i+1,'AT('+s(i+1)+')');
  }
  function objectBefore(i){
    let j=i-1;
    if(s(j)===']'){
      j--;if(number(s(j))||identifier(s(j)))j--;
      if(s(j--)!=='[')return false;
    }
    if(!identifier(s(j))||/^(?:void|char|int|long|short|float|double|signed|unsigned|const|volatile|static|extern|u?int(?:8|16|32)_t)$/.test(s(j)))return false;
    const variable=j;
    while(j>0&&i-j<40&&(identifier(s(j-1))||s(j-1)==='*'))j--;
    return j!==variable&&boundary(a[j-1]);
  }
  // Only treat a function-like name as a storage declaration when its
  // position, arity and operands agree. Plain identifiers (e.g. an enum AT)
  // do not invoke a function-like macro and must stay untouched.
  function storageDeclaration(i,op){
    const literalOrName=t=>number(t)||identifier(t);
    if(op==='AT')return objectBefore(i)&&literalOrName(s(i+2))&&s(i+3)===')'&&[';','='].includes(s(i+4));
    if(!boundary(a[i-1])||!identifier(s(i+2))||s(i+3)!==','||!(identifier(s(i+4))||byte(s(i+4))))return false;
    if(op==='SBIT_ADDR')return s(i+5)===')'&&s(i+6)===';';
    return s(i+5)===','&&(/^[0-7]$/.test(s(i+6))||identifier(s(i+6)))&&s(i+7)===')'&&s(i+8)===';';
  }
  let depth=0;
  for(let i=0;i<a.length;i++){
    const token=a[i];
    if(token.op!==undefined){
      const name=token.tokens[0];
      if((token.op==='define'||token.op==='undef')&&macros.has(name?.s))
        issue(name.line+1,'兼容宏 '+name.s+' 已在工程内定义或取消定义。',{blocking:true});
      continue;
    }
    if(token.s==='{')depth++;
    if(token.s==='}')depth--;
    if(depth===0&&['STC_ISR','STC_ISR_USING'].includes(token.s)&&s(i+1)==='('){
      if(!legacy(i))issue(token.line+1,'保留无法确认的旧中断声明，请核对。');
      continue;
    }
    if(s(i+1)==='('&&/^(?:STC_)?(?:SBIT(?:_ADDR)?|AT)$/.test(token.s)){
      const short=token.s.replace(/^STC_/,'');
      if(depth===0&&storageDeclaration(i,short)){
        if(short!==token.s)edit(i,i,short);
      }else if(short===token.s){
        issue(token.line+1,short+' 与兼容宏同名或声明无法确认，请先核对。',{blocking:true});
      }else issue(token.line+1,'保留无法确认的 '+token.s+' 声明，请核对。');
      continue;
    }
    // Rename just the attribute. Keep all comments, spaces, and the selected bank.
    if(token.s==='STC_USING'&&s(i+1)==='('){
      if(depth===0&&s(i-1)===')'&&(/^[0-3]$/.test(s(i+2))||identifier(s(i+2)))&&
         s(i+3)===')'&&['{',';'].includes(s(i+4))){
        edit(i,i,'USING');
      }else issue(token.line+1,'保留无法确认的 STC_USING 声明，请核对。');
      continue;
    }
    if((token.s==='INTERRUPT'||token.s==='USING')&&s(i+1)==='('&&(depth!==0||s(i-1)!==')')){
      issue(token.line+1,token.s+' 已有其他用途，无法自动添加同名宏。',{blocking:true});
      continue;
    }
    if(!dialect.test(token.s))continue;
    const keyword=token.s.replace(/^__/,'');
    if(depth===0&&(keyword==='interrupt'?isr(i):keyword==='sbit'?bit(i):suffix(i,keyword))){
      if(keyword==='interrupt'&&s(i+2)!=='{')i+=3;
      continue;
    }
    issue(token.line+1,'保留未确认的 '+token.s+' 声明，请手动核对。');
  }
  if(issues.some(x=>x.blocking))return {text,changes:[],issues};
  const invocation=a.findIndex((t,i)=>macros.has(t.s)&&s(i+1)==='(');
  const uses=edits.length||invocation>=0;
  const first=Math.min(edits[0]?.from??Infinity,invocation<0?Infinity:at(invocation));
  let nesting=0,present=false;
  for(const t of a){
    if(!t.op){if(starts[t.line]+t.x>=first)break;continue;}
    if(['ifdef','ifndef','if'].includes(t.op))nesting++;
    if(t.op==='endif')nesting=Math.max(0,nesting-1);
    if(!nesting&&t.include&&references(t.include)){present=true;break;}
  }
  if((uses||ensureHeader)&&!present){
    // Insert before declaration comments and outside conditionals, while
    // keeping BOM and the newline convention of the original document.
    const from=text.charCodeAt(0)===0xfeff?1:0,nl=newline(text);
    edits.unshift({from,to:from,after:include+nl});
    changes.unshift({line:1,message:'添加 '+include,include:true});
  }
  let offset=0,result='';
  for(const e of edits){result+=text.slice(offset,e.from)+e.after;offset=e.to;}
  return {text:result+text.slice(offset),changes,issues};
}

function plan(snap,{ensureHeader=false}={}){
  const cfg=snap?.config;
  if(!cfg||!Object.hasOwn(project.devices,cfg.target)||!Array.isArray(cfg.sources)||!Array.isArray(snap.files))
    throw Error('请选择有效的 STC 工程。');
  const byName=new Map(),files=[],issues=[];
  const blocked=(path,message)=>({files:[],count:0,issues:[{path,line:1,message,blocking:true}]});
  const key=project.key;
  let header;
  for(const f of snap.files){
    if(f.synthetic)continue;
    if(project.safe(f.path)!==f.path||f.path.split('/').some(s=>/[. ]$/.test(s)||!s))
      throw Error('工程文件路径无效。');
    const id=key(f.path);
    if(byName.has(id))throw Error('工程中存在同名文件 '+f.path);
    byName.set(id,f);
    if(posix.basename(id)===compat.file){
      if(f.path!==compat.file||!compat.headerVersion(f.content))
        return blocked(f.path,'兼容头文件同名或内容不同，已停止转换，不会覆盖。');
      header=f;
    }
  }
  const sources=cfg.sources.map(x=>byName.get(key(x))).filter(Boolean);
  const reachable=new Set(sources);
  for(const f of reachable){
    if(!f.dependencies?.length)continue;
    // Staging also sees include-like lines inside block comments. Never use
    // those as permission to edit a header outside the real include graph.
    const refs=new Set(scan(f.content).includes.map(([name])=>key(name)));
    for(const dep of f.dependencies){
      if(dep.line&&!refs.has(key(dep.name)))continue;
      const next=dep.found&&byName.get(key(dep.found));
      if(next)reachable.add(next);
    }
  }
  const entry=sources.find(f=>posix.basename(key(f.path))==='main.c')||(sources.length===1?sources[0]:null);
  let count=0,requested=false;
  for(const f of reachable){
    if(f===header)continue;
    const parts=key(f.path).split('/'),leaf=parts.at(-1);
    if(!/\.[ch]$/.test(leaf)||reserved.has(leaf)||
      parts.some(x=>project.skip.has(x)||x.startsWith('.')||['objects','listings'].includes(x)))continue;
    const output=convert(f.content,{ensureHeader:ensureHeader&&entry===f});
    for(const item of output.issues)issues.push({path:f.path,...item});
    if(output.changes.length){
      count+=output.changes.filter(x=>!x.include).length;
      files.push({path:f.path,before:f.content,after:output.text,changes:output.changes});
    }
    // Snapshot dependencies can also contain #include-looking lines inside
    // comments. Only repair a missing header when it is really referenced.
    requested ||= output.changes.length>0||(!header&&f.content.toLowerCase().includes(compat.file)&&
      f.content.length<=2*1024*1024&&scan(f.content).includes.some(([name])=>references(name)));
  }
  if(issues.some(x=>x.blocking))return {files:[],count:0,issues};
  const version=header&&compat.headerVersion(header.content);
  if(version&&version<49&&(requested||ensureHeader)){
    const before=header.content;
    const after=(before.startsWith('\uFEFF')?'\uFEFF':'')+compat.header.replace(/\n/g,newline(before));
    const added=[...(version===46?['INTERRUPT']:[]),...(version<=47?['USING']:[]),'SBIT','SBIT_ADDR','AT'].join('、');
    files.unshift({path:header.path,before,after,changes:[{line:1,message:'升级原版兼容头，添加 '+added+'，保留旧宏'}]});
  }
  if(requested&&!header){
    if(cfg.raw?.exclude?.some(glob=>project.pattern(project.safe(glob,true)).test(compat.file)))
      return blocked(compat.file,'兼容头文件被工程排除，请先调整排除项。');
    const after=compat.header.replace(/\n/g,newline(entry?.content||files[0]?.before||''));
    files.unshift({path:compat.file,before:null,after,changes:[{line:1,message:'新建兼容头文件'}]});
  }
  return {files,issues,count};
}
module.exports={convert,plan};
