'use strict';
// Planning is read-only. Only a client holding the editor revision may commit the returned edits.
const fs=require('node:fs/promises'),path=require('node:path'),p=require('./project');
const items=require('./project-items'),tree=require('./project-rules');
const read=dir=>p.config(dir,{allowEmpty:true,inventory:true});
const eq=(a,b)=>p.key(a)===p.key(b);
const guard=(root,n,dir=false)=>tree.guard(root,path.join(root,n),dir);
const configFile='stc.json';
async function inspect(root){
  await guard(root,configFile);
  return items.model(root,await read(root));
}
async function plan(root,m,{picked,readText,dirty=()=>false,before}={}){
  await guard(root,configFile);
  const cfg=await read(root),data=items.model(root,cfg);
  const raw=before===undefined?structuredClone(cfg.raw):JSON.parse(before.replace(/^\uFEFF/,''));
  if(data.stamp!==m.stamp||JSON.stringify(raw)!==JSON.stringify(cfg.raw))throw Error(items.stale);
  if(m.action!=='add'&&picked!==undefined)throw Error('此操作不接受外部文件。');
  if(m.action==='add'&&!picked?.length)throw Error('需要指定待加入的文件。');
  const {action:a,folder,group,name}=m;
  let files=[];
  let created=[],rename,plan=[],mkdir;
  const validateFolder=async f=>{items.selected([f],data.folders);await guard(root,f,true);};
  const checkVacant=async f=>{
    await guard(root,path.posix.dirname(f),true);
    if(await tree.exists(path.join(root,f)))throw Error('已存在 '+f+'，不会覆盖同名文件。');
  };
  const clean=async f=>{
    await guard(root,f);
    if(dirty(path.join(root,f)))throw Error('请先保存 '+f+'。');
  };
  const enroll=enrolled=>{
    files=enrolled;
    for(const f of files){
      if(/\.lib$/i.test(f)&&!cfg.chip.edata)throw Error('STC8 请使用 .c 和 .h 源码。');
      items.add(raw,f);
    }
    if(group)items.assign(raw,files,group);
  };
  if(a==='acceleration'){
    require('./acceleration').update(raw,m.key,m.enabled);
  }else if(a==='threshold'){
    if(!['rom','xdata','edata'].includes(m.key)||!cfg.chip[m.key]||!Number.isSafeInteger(m.bytes)||m.bytes<1||m.bytes>cfg.chip[m.key])throw Error('存储告警值超出芯片容量。');
    (raw.warnAtBytes??={})[m.key]=m.bytes;
  }else if(a==='renameProject'){
    raw.name=p.label(name);
  }else if(['newGroup','renameGroup','dropGroup','sortGroup','sortFile'].includes(a)){
    items.alterGroup(raw,m);
    if(a==='newGroup'&&m.files)items.assign(raw,items.selected(m.files,data.files),name);
  }else if(a==='assign'){
    files=items.selected(m.files,data.files);
    items.assign(raw,files,group);
  }else if(a==='remove'){
    files=items.selected(m.files,data.files);
    for(const f of files){await clean(f);tree.change(raw,'removeFile',f);}
  }else if(a==='newFolder'){
    await validateFolder(folder);
    mkdir=path.posix.join(folder,tree.leaf(name));
    tree.enlisted(raw,mkdir);await checkVacant(mkdir);
  }else if(a==='deleteFolder'){
    await validateFolder(folder);
    if(folder==='.'||cfg.missing.length)throw Error('请先修复失效引用，并选择一个空子目录。');
    if(!m.confirmed)throw Error('请确认删除空文件夹。');
    if((await fs.readdir(path.join(root,folder))).length)throw Error('此文件夹不为空，未删除任何内容。');
    return {deleteFolder:folder};
  }else if(['newC','newH','module','add'].includes(a)){
    await validateFolder(folder);
    if(picked){
      for(const full of picked)if(dirty(full))throw Error('请先保存 '+path.basename(full)+'。');
      const batch=await items.imports(root,folder,picked,data);
      created=batch.created;enroll(batch.added);
    }else{
      created=items.moduleFiles(folder,name,a);
      enroll(created.map(x=>x.path));
    }
  }else if(a==='enroll'){
    const pending=items.selected(m.files,data.inactive);
    for(const f of pending){
      await clean(f);
      if(/\.lib$/i.test(f))await items.checkLib(f,await fs.readFile(path.join(root,f)));
    }
    enroll(pending);
  }else if(a==='restore'){
    const rules=items.selected(m.files,data.excluded);
    for(const x of rules)if(!/[?*]/.test(x)&&/\.c$/i.test(x)&&raw.sources)await guard(root,p.safe(x));
    items.restore(raw,rules);
  }else if(a==='forget'){
    if(!cfg.missing.some(x=>x.name===name&&x.field===m.field))throw Error(items.stale);
    raw[m.field]=raw[m.field].filter(x=>!eq(p.safe(x,true),name));
    if(m.field!=='includePaths')items.assign(raw,[name],'');
  }else if(['include','uninclude','sortInclude'].includes(a)){
    await validateFolder(folder);
    const i=raw.includePaths?.findIndex(x=>eq(p.safe(x),folder))??-1;
    if(a==='include')items.include(raw,folder);
    else if(i<0)throw Error(items.stale);
    else if(a==='uninclude')raw.includePaths.splice(i,1);
    else items.shift(raw.includePaths,i,m.by);
  }else if(a==='renameFile'||a==='renameFolder'){
    if(data.missing.length)throw Error('请先处理失效引用。');
    const isDir=a==='renameFolder',from=isDir?folder:m.file;
    if(isDir){await validateFolder(from);if(from==='.')throw Error('工程根目录不能改名。');}
    else {items.selected([from],data.files);await clean(from);}
    const to=path.posix.join(path.posix.dirname(from),tree.leaf(name,isDir?'':path.extname(from)));
    if(from===to)return {unchanged:true};
    if(eq(from,to))throw Error('仅改变大小写时，请先改为另一个名称。');
    await checkVacant(to);
    if(isDir)await items.checkFolder(path.join(root,from),from);
    const move=items.relocate(raw,cfg,from,to,isDir);
    if(isDir||/\.h$/i.test(from))plan=await tree.references(root,cfg,from,to,move,readText);
    rename={from,to,isDir};
  }else throw Error('不支持的工程操作。');
  p.validateGroups(raw);
  const changed=JSON.stringify(raw)!==JSON.stringify(cfg.raw);
  for(const f of created)await checkVacant(f.path);
  if(rename){
    const {from,to,isDir}=rename;
    await guard(root,from,isDir);await checkVacant(to);
    if(dirty(path.join(root,from),isDir))
      throw Error('请先保存待改名的文件和目录中的修改。');
  }
  if((await inspect(root)).stamp!==m.stamp)throw Error(items.stale);
  return {stamp:m.stamp,manifest:raw,changed,files,created,rename,edits:plan,mkdir};
}
async function entry(dir){
  const cfg=await read(dir);
  const matches=cfg.sources.filter(name=>/(^|\/)main\.c$/i.test(name));
  return {part:cfg.target,main:matches.length===1?matches[0]:cfg.sources.length===1?cfg.sources[0]:undefined};
}
module.exports={plan,inspect,read,guard,configFile,entry};
