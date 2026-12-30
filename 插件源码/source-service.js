'use strict';
const path=require('node:path'),fs=require('node:fs/promises'),crypto=require('node:crypto');
const tx=require('./project-transaction'),semantic=require('./semantic');
function check(ok,message,code='SOURCE',exit=2){
  if(!ok)throw Object.assign(Error(message),{code,exit});
}
function fileName(inventory,requested){
  const name=tx.relative(requested.replaceAll('\\','/'));
  const actual=inventory.files.find(f=>f.toLowerCase()===name.toLowerCase());
  check(actual&&/\.[ch]$/i.test(actual),'请选择工程清单中的 .c 或 .h 文件。','FILE',4);
  return actual;
}
async function read(dir,file){
  await tx.check(dir,file,'edit');
  const full=path.join(dir,file);
  check((await fs.stat(full)).size<=2*1024*1024,'文件过大，请选择 2 MiB 以内的源码。');
  const raw=await fs.readFile(full);
  let text;
  try{text=new TextDecoder('utf8',{fatal:true}).decode(raw);}
  catch{check(false,'源文件不是有效的 UTF-8，已停止。','ENCODING',4);}
  check(!text.includes('\0'),'不能处理含 NUL 的文件。');
  const endings=new Set(text.match(/\r\n|\r|\n/g)||[]);
  const eol=endings.values().next().value;
  const newline=endings.size>1?'mixed':eol==='\r\n'?'crlf':eol==='\r'?'cr':eol?'lf':'none';
  const starts=[0];
  for(const match of text.matchAll(/\r\n|\r|\n/g))starts.push(match.index+match[0].length);
  return {file,text,starts,eol:eol||'\n',newline,encoding:raw.subarray(0,3).equals(Buffer.from([239,187,191]))?'utf8-bom':'utf8',
    lines:starts.length,hash:'sha256:'+crypto.createHash('sha256').update(raw).digest('hex')};
}
function slice(doc,line=1,count){
  const {starts,eol,text,...meta}=doc;
  check(line>=1&&line<=starts.length,'起始行超出源码范围。');
  return {...meta,line,text:text.slice(starts[line-1],count?starts[line-1+count]:undefined)};
}
function offset(doc,pos){
  const {line,column}=pos||{};
  check(Number.isInteger(line)&&line>=1&&line<=doc.lines&&Number.isInteger(column)&&column>=1,'行、列须为从 1 开始的整数。');
  const start=doc.starts[line-1],at=start+column-1,end=doc.starts[line]??doc.text.length;
  check(at<=end&&at<=start+doc.text.slice(start,end).replace(/[\r\n]+$/,'').length,'列超出行尾。');
  check(at===0||!/[\uD800-\uDBFF]/.test(doc.text[at-1]),'不能拆分 UTF-16 代理对。');
  return at;
}
function zones(text){
  const list=[];let pending;
  for(const m of text.matchAll(/^[ \t]*\/\* USER CODE (BEGIN|END) ([^\r\n*]+) \*\/[ \t]*(?:\r\n|\n|\r|$)/gm)){
    if(m[1]==='BEGIN'){
      check(!pending,'用户区标记嵌套。');
      pending={id:m[2],at:m.index+m[0].length};
    }else{
      check(pending?.id===m[2],'用户区标记不匹配。');
      list.push({...pending,end:m.index});pending=undefined;
    }
  }
  check(!pending,'用户区没有结束标记。');
  return list;
}
async function preview(dir,inv,doc,input,base){
  check(doc.hash===base,'原始散列已过期，请重新读取源码。','STALE',4);
  check(input&&Object.keys(input).length===1&&Array.isArray(input.edits)&&input.edits.length>=1&&input.edits.length<=128,'需要 1～128 个 edits。');
  const guarded=/USER CODE (?:BEGIN|END)/.test(doc.text);
  const areas=guarded?zones(doc.text):[];
  const changes=input.edits.map(e=>{
    check(e&&typeof e.text==='string'&&!e.text.includes('\0')&&Buffer.from(e.text).toString()===e.text,'需要有效的 UTF-8 替换文本。');
    const at=offset(doc,e.start),end=offset(doc,e.end);
    check(end>=at,'结束位置不能早于起始位置。');
    const name=e.text.replace(/\r\n?|\n/g,doc.eol);
    if(guarded){
      const area=areas.find(z=>at>=z.at&&end<=z.end);
      check(area&&!/USER CODE (?:BEGIN|END)/.test(name),'仅允许编辑 USER CODE 标记之间的内容。','GENERATED',4);
    }
    return {at,end,name,start:e.start,finish:e.end};
  }).sort((a,b)=>a.at-b.at);
  let next=doc.text;
  for(let i=changes.length-1;i>=0;i--){
    const {at,end,name}=changes[i],after=changes[i+1];
    check(!after||end<=after.at&&at!==after.at,'编辑范围重叠或重复。');
    next=next.slice(0,at)+name+next.slice(end);
  }
  if(guarded)check(zones(next).length===areas.length,'不能破坏用户区标记。','GENERATED',4);
  check(next!==doc.text&&Buffer.byteLength(next)<=2097149,'没有变化或结果超出文件大小上限。');
  const plan=await tx.preview(dir,{part:inv.part,platform:inv.platform,stamp:inv.stamp,edits:[{file:doc.file,text:doc.text,changes}]},{cmd:'source edit',base,file:doc.file},false);
  plan.summary.file=doc.file;plan.summary.hash=base;
  plan.summary.diff=changes.map(c=>({start:c.start,end:c.finish,before:doc.text.slice(c.at,c.end),after:c.name}));
  return plan;
}
function occurrences(doc,query,symbol){
  const parsed=semantic.scan(doc.text),declarations=new Map(),out=[];
  semantic.analyze(parsed,undefined,undefined,undefined,undefined,(token,kind)=>declarations.set(token,kind));
  let depth=0,owner,fn;
  function add(t,role,kind){
    if(symbol?t.s!==symbol:!kind||query&&!t.s.toLowerCase().includes(query.toLowerCase()))return;
    out.push({file:doc.file,line:t.line+1,column:t.x+1,name:t.s,role,kind,owner});
  }
  for(const [i,t] of parsed.items.entries()){
    if(t.op!==undefined){
      for(const a of t.tokens)if(/^[a-z_]\w*$/i.test(a.s))add(a,declarations.has(a)?'declaration':'preprocessor',declarations.get(a));
      continue;
    }
    if(t.s==='{'){if(!depth&&fn){owner=fn.name;fn.role='definition';}depth++;fn=null;}
    if(t.s==='}'){depth=Math.max(0,depth-1);if(!depth)owner=undefined;}
    if(!depth&&t.s===';')fn=null;
    if(!/^[a-z_]\w*$/i.test(t.s))continue;
    const kind=declarations.get(t);
    add(t,kind?'declaration':parsed.items[i+1]?.s==='('?'call':'reference',kind);
    if(!depth&&kind==='function')fn=out.at(-1)?.line===t.line+1&&out.at(-1)?.column===t.x+1?out.at(-1):{name:t.s};
  }
  return out;
}
async function index(dir,inv,{file,query,symbol}){
  if(symbol!==undefined)check(/^[a-z_]\w*$/i.test(symbol),'请输入单个 C 标识符。');
  const names=file?[fileName(inv,file)]:inv.files.filter(n=>/\.[ch]$/i.test(n)).sort();
  const result={evidence:'lexical-candidates',files:0,matches:[],truncated:false,skipped:[]};
  let bytes=0;
  for(const name of names){
    let doc;
    try{doc=await read(dir,name);}
    catch(e){if(file)throw e;result.skipped.push({file:name,reason:e.message});continue;}
    bytes+=Buffer.byteLength(doc.text);
    if(bytes>33554432||result.files>=2048){result.truncated=true;break;}
    result.files++;
    const found=occurrences(doc,query,symbol);
    const limit=2000-result.matches.length;
    result.matches.push(...found.slice(0,limit));
    if(found.length>limit){result.truncated=true;break;}
  }
  return result;
}
module.exports={fileName,read,slice,preview,index,occurrences};
