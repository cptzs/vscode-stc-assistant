'use strict';
// Path and content checks are shared by all brands. Previews never create a staging directory.
const path=require('node:path'),fs=require('node:fs/promises'),crypto=require('node:crypto');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const stat=f=>fs.lstat(f).catch(e=>{if(e.code!=='ENOENT')throw e;});
const stale=()=>{throw Error('输入已改变，请重新预览。');};
function relative(s){
  if(typeof s!=='string'||!s||s.split('/').some(n=>!n||n==='.'||n==='..'||/[. ]$|[<>:"\\|?*\x00-\x1f]/.test(n)||
     ['.git','.vscode'].includes(n.toLowerCase())||/^(?:node_modules|build|con|nul|aux|prn|lpt[1-9¹²³]|com[1-9¹²³])(?:\.|$)/i.test(n)))throw Error('无效或保留的工程路径 '+s);
  return s;
}
async function destination(dir){
  const parent=await fs.realpath(path.dirname(dir)),leaf=relative(path.basename(dir));
  const root=path.join(parent,leaf),st=await stat(root);
  if(st&&(!st.isDirectory()||(await fs.readdir(root)).length))throw Error('请选择不存在的目录或空目录，不覆盖已有工程。');
  return root;
}
async function check(dir,name,mode){
  let at=dir;
  for(const part of relative(name).split('/')){
    at=path.join(at,part);
    const s=await stat(at);
    if(!s){if(mode==='new')return;stale();}
    if(at!==path.join(dir,name)){
      if(!s.isDirectory()||await stat(path.join(at,'stc.json'))||await stat(path.join(at,'mcu.json')))throw Error('禁止经过链接或嵌套工程 '+name);
    }else if(mode==='new'||!s.isFile()||s.nlink!==1)throw Error('目标已存在或不是普通文件 '+name);
  }
}
async function preview(dir,plan,opts,fresh){
  const {platform,part,stamp,notes=[],created=[],rename,edits=[],manifest,manifestName,changed,custom}=plan;
  const operations=[],targets=new Set(),dirs=new Set(plan.folders||[]);
  if(plan.mkdir)dirs.add(plan.mkdir);
  const enqueue=async(file,source,old)=>{
    const name=relative(file.replaceAll('\\','/'));
    if(targets.has(name.toLowerCase()))throw Error('重复写入 '+name);
    targets.add(name.toLowerCase());
    await check(dir,name,old===undefined?'new':'edit');
    if(old!==undefined&&!(await fs.readFile(path.join(dir,name))).equals(old))stale();
    const data=Buffer.from(source);
    if(fresh)for(let d=path.posix.dirname(name);d!=='.';d=path.posix.dirname(d))dirs.add(d);
    operations.push({name,data,old});
  };
  if(fresh)for(const [n,content] of Object.entries(plan.files))await enqueue(n,content);
  for(const f of created)await enqueue(f.path,f.contents);
  for(const edit of edits){
    await check(dir,edit.file,'edit');
    const old=await fs.readFile(path.join(dir,edit.file)),text=old.toString('utf8');
    if(text.replace(/^\uFEFF/,'')!==edit.text||!Buffer.from(text).equals(old))stale();
    let next=edit.text;
    for(const x of [...edit.changes].sort((a,b)=>b.at-a.at))next=next.slice(0,x.at)+x.name+next.slice(x.end);
    await enqueue(edit.file,(text.startsWith('\uFEFF')?'\uFEFF':'')+next,old);
  }
  if(rename){
    await check(dir,rename.from,'edit');await check(dir,rename.to,'new');
    rename.digest=hash(await fs.readFile(path.join(dir,rename.from)));
  }
  if(changed)await enqueue(manifestName,JSON.stringify(manifest,null,2)+'\n',plan.before);
  const folders=[...dirs].sort((a,b)=>a.length-b.length);
  for(const name of folders){
    await check(dir,name,'new');
    if(targets.has(name.toLowerCase()))throw Error('文件与目录冲突 '+name);
  }
  if(!operations.length&&!rename&&!folders.length&&!custom)throw Error('没有需要应用的变更。');
  const changes=operations.map(({name,data,old})=>({path:name,action:old?'update':'create',bytes:data.length,
    before:old&&hash(old),after:hash(data)}));
  const summary={dir,part,platform,applied:false,folders,changes,rename,notes,
    config:changed?manifest:undefined,stack:plan.stack};
  const params=Object.entries(opts).filter(([k])=>!['apply','format'].includes(k)).sort();
  summary.planId='sha256:'+hash(JSON.stringify([params,summary,stamp]));
  return {summary,operations,custom,fresh};
}
async function commit({summary,operations,custom,fresh}){
  const {dir,rename,folders}=summary;
  if(fresh){
    if(await destination(dir)!==dir)stale();
    if(!await stat(dir))await fs.mkdir(dir);
  }
  if((await fs.realpath(dir)).toLowerCase()!==dir.toLowerCase())stale();
  if(custom)return custom();
  const undo=[],id=crypto.randomUUID();
  async function replace(file,data,prior){
    const tmp=file+'.'+crypto.randomUUID()+'.tmp';
    await fs.writeFile(tmp,data,{flag:'wx'});
    if(!(await fs.readFile(file)).equals(prior))stale();
    await fs.rename(tmp,file);
  }
  try{
    for(const name of folders){
      await check(dir,name,'new');
      await fs.mkdir(path.join(dir,name));
    }
    for(const {name,data,old} of operations){
      const file=path.join(dir,name);
      await check(dir,name,old?'edit':'new');
      if(old)await replace(file,data,old);
      else await fs.writeFile(file,data,{flag:'wx'});
      undo.push(async()=>{
        if(old)return replace(file,old,data);
        if(!(await fs.readFile(file)).equals(data))stale();
        await fs.rename(file,path.join(path.dirname(file),'.mcu-recovery-'+id+'-'+path.basename(file)));
      });
    }
    if(rename){
      await check(dir,rename.from,'edit');await check(dir,rename.to,'new');
      const src=path.join(dir,rename.from),updated=operations.find(op=>op.name===rename.from);
      if(hash(await fs.readFile(src))!==(updated?hash(updated.data):rename.digest))stale();
      await fs.rename(src,path.join(dir,rename.to));
    }
  }catch(e){
    const errors=[];
    for(const rollback of undo.reverse())try{await rollback();}catch(err){errors.push(err.message);}
    throw Error(e.message+(undo.length||folders.length?' 请检查残留目录及 .mcu-recovery-'+id+' 备份。':'')+errors.join(' '));
  }
}
module.exports={check,relative,preview,commit,destination};
