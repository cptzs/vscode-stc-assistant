'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const p=require('./project'),templates=require('./templates');
const compat=require('./stc-compat');
const json=x=>JSON.stringify(x,null,2)+'\n';
const must=(test,msg)=>{if(!test)throw Error(msg);};
const targetOf=s=>Object.keys(p.devices).find(n=>String(s).toUpperCase().includes(n));
function validName(n){
  const s=p.safe(n);
  must(s===p.slash(n)&&s.length<238&&!s.split('/').some(v=>v.startsWith('.')||/[. ]$/.test(v)||/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(v)||p.skip.has(p.key(v))),'无法导入路径 '+n);
  return s;
}
async function saveAs(dir,files){
  const st=await fs.lstat(dir);
  must(st.isDirectory()&&!(await fs.readdir(dir)).length,'请选择空的普通文件夹，原工程将保留。');
  const used=new Set();
  for(const n of Object.keys(files)){
    validName(n);
    must(!used.has(p.key(n))&&!n.split('/').slice(0,-1).some((_,i)=>Object.hasOwn(files,n.split('/').slice(0,i+1).join('/'))),'导入路径冲突 '+n);
    used.add(p.key(n));
  }
  for(const [n,b] of Object.entries(files)){
    const f=path.join(dir,n);
    await fs.mkdir(path.dirname(f),{recursive:true});
    await fs.writeFile(f,b,{flag:'wx'});
  }
}
async function read(file){
  const stat=await fs.lstat(file);
  must(stat.isFile()&&stat.size<=32*1024*1024,'只读取普通文件，单文件上限 32 MB。');
  const b=await fs.readFile(file);
  if(b[0]===255&&b[1]===254)return new TextDecoder('utf-16le').decode(b);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(b);}
  catch{return new TextDecoder('gb18030',{fatal:true}).decode(b);}
}
function fromWeb(obj){
  const b=obj?.bundle||obj;
  must(b?.kind==='stc251-project'&&b.v===3&&Array.isArray(b.files)&&b.files.length<=1600,'仅支持官方 STC IDE 的 v3 工程包。');
  must(Object.hasOwn(p.devices,b.target),'工程型号不在本版支持范围内。');
  const files=Object.create(null),includes=new Set(),libs=[],seen=new Set(),sources=[];
  for(const f of b.files){
    const n=validName(f.path);
    must(/\.[ch]$/i.test(n)&&typeof f.content==='string','不支持此工程文件 '+n+'，请单独保留该文件。');
    must(!seen.has(p.key(n)),'文件名重复 '+n);seen.add(p.key(n));
    files[n]=f.content;
    if(/\.c$/i.test(n))sources.push(n);else includes.add(path.posix.dirname(n));
  }
  must(sources.length,'工程中没有 C 源文件。');
  for(const lib of b.libs||[]){
    const n=validName('lib/'+lib.name),data=lib.text||lib.content;
    must(/\.lib$/i.test(n)&&typeof data==='string'&&JSON.parse(data)?.magic==='WC251LIB'&&!seen.has(p.key(n)),'不能无损导入工程内的库，请导出无库版并另行提供源码。');
    seen.add(p.key(n));files[n]=data;libs.push(n);
  }
  const ide={name:String(b.name||b.target),eepromSize:b.eepromSize??1024,stringEncoding:b.stringEncoding||'gb2312'};
  must(Number.isSafeInteger(ide.eepromSize)&&ide.eepromSize>=0&&ide.eepromSize<=p.devices[b.target].rom&&['utf8','utf-8','gb2312'].includes(ide.stringEncoding),'网页工程的 EEPROM 或编码参数无效。');
  files['stc.json']=json({target:b.target,layout:'ide',sources,includePaths:[...includes],libraries:libs,ide});
  return files;
}
function xml(s,tag){
  return [...s.matchAll(new RegExp('<'+tag+'(?:\\s[^>]*)?>([^<>]*)<\\/'+tag+'>','gi'))]
    .map(x=>x[1].trim().replace(/&amp;/g,'&').replace(/&quot;/g,'"'));
}
async function cubeInfo(entry){
  const folder=(await fs.lstat(entry)).isDirectory()?entry:path.dirname(entry);
  const names=await fs.readdir(folder);
  const get=s=>names.find(n=>p.key(n)===p.key(s));
  const aic=/\.aic$/i.test(entry)?path.basename(entry):names.find(n=>/\.aic$/i.test(n));
  const uv=/\.uvprojx?$/i.test(entry)?path.basename(entry):get(path.parse(aic||'').name+'.uvproj')||names.find(n=>/\.uvprojx?$/i.test(n));
  const a=aic?await read(path.join(folder,aic)):'',u=uv?await read(path.join(folder,uv)):'';
  if(aic)must(/<Project\s+[^>]*token=["']AiCube["']/i.test(a),'无法识别 .aic 文件。');
  const raw=xml(a,'McuName')[0]||xml(u,'Device')[0]||'';
  const config=await read(path.join(folder,'Sources','inc','config.h')).catch(()=>'');
  const chip=targetOf(raw)||targetOf(config.match(/#\s*include\s*[<"](?:stc|STC)[A-Za-z0-9_]+\.h[>"]/i)?.[0]);
  const mhz=Number(xml(a,'HIRCFreqency')[0]||0);
  return {folder,aic,uv,u,raw,chip,mhz,unsupported:!!raw&&!chip&&!/^(?:STC32G|STC32F|STC8A)(?:[ -]|$)/i.test(raw)};
}
async function fromCube(entry,target){
  const info=await cubeInfo(entry);
  const {folder,aic,uv,u,chip,raw}=info;
  must(!info.unsupported,'原工程为 '+raw+'，不能直接替换芯片。');
  target=target||chip;
  must(Object.hasOwn(p.devices,target)&&(!chip||chip===target),'请选择与原工程相同的目标型号。');
  const files=Object.create(null),inc=new Set(),notes=[],headers=[],dirs=new Set(),sourceNames=[];
  const clean=n=>p.safe(p.slash(n).replace(/^\.\//,''));
  const list=xml(u,'FilePath').filter(s=>/\.c$/i.test(s)).map(clean);
  const ipaths=xml(u,'IncludePath').flatMap(s=>s.split(';')).filter(Boolean).map(clean);
  const skip=new Set(['objects','listings','build','out','output','dist','node_modules']);
  let total=0;
  async function walk(sub){
    const d=path.join(folder,sub);
    dirs.add(p.key(sub));
    for(const e of await fs.readdir(d,{withFileTypes:true})){
      if(e.isSymbolicLink()||e.name.startsWith('.')||skip.has(p.key(e.name)))continue;
      const n=path.posix.join(sub,e.name);
      if(e.isDirectory()){await walk(n);continue;}
      if(!e.isFile())continue;
      if(/\.(lib|a51|a251|asm|obj)$/i.test(n)){notes.push('未链接的原工具文件 '+n);continue;}
      if(!/\.[ch]$/i.test(n))continue;
      validName(n);
      const s=await read(path.join(folder,n));total+=s.length;
      must(total<=32000000&&Object.keys(files).length<1600,'源文件数量或总大小超出上限。');
      files[n]=s;
      if(/\.c$/i.test(n))sourceNames.push(n);else headers.push(n);
    }
  }
  await walk('.');
  must(dirs.has('sources')&&sourceNames.length,'请选择含 Sources 及已生成 C 文件的 AiCube 工程根目录。');
  for(const i of [...ipaths,'Sources/inc',...headers.map(h=>path.posix.dirname(h))])if(dirs.has(p.key(i)))inc.add(i);
  const sources=list.length?list.map(n=>{
    const actual=sourceNames.find(f=>p.key(f)===p.key(n));
    must(actual,'工程引用的源文件缺失 '+n);return actual;
  }):['Sources/**/*.c'];
  if(aic)files[validName(aic)]=await fs.readFile(path.join(folder,aic));
  if(uv)files[validName(uv)]=await fs.readFile(path.join(folder,uv));
  files['stc.json']=json({target,layout:'aicube',sources,includePaths:[...inc],libraries:[],exclude:[]});
  files['Sources/lib/README.txt']='这里可放入与当前目标兼容的 STC 官方 CLI 静态库。\n';
  if(notes.length)files['导入提示.txt']=notes.join('\n')+'\n请从原工程取得对应源码后再编译。';
  return {files,notes};
}
function prepare(target,layout){
  if(layout==='modular'||layout==='classroom')return {files:templates.example(target),folders:['src','drivers','include']};
  if(layout==='ide'){
    const b={kind:'stc251-project',v:3,name:target+'_Lab',target,eepromSize:1024,stringEncoding:'gb2312',libs:[],
      files:[{path:'main.c',content:templates.main(target)},{path:compat.file,content:compat.header}]};
    const files=fromWeb(b);
    files[b.name+'.stcproj.json']=json(b);
    return {files};
  }
  must(layout==='aicube','工程架构无效。');
  const files={'stc.json':json({target,layout:'aicube',sources:['Sources/**/*.c'],includePaths:['Sources/inc'],exclude:[],libraries:[]}),
    'Sources/main.c':templates.main(target),[compat.file]:compat.header};
  return {files,folders:['Sources/inc','Sources/lib']};
}
async function create(dir,target,layout){
  const {files,folders=[]}=prepare(target,layout);
  await saveAs(dir,files);
  for(const name of folders)await fs.mkdir(path.join(dir,name),{recursive:true});
}
module.exports={prepare,fromCube,cubeInfo,fromWeb,saveAs,read,create,validName};
