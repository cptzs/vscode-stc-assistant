'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),p=require('./project'),forms=require('./formats');
const service=require('./stc-project-service');
const platform='stc',manifestName='stc.json';
async function prepare(dir,o){
  const target=o.part?.toUpperCase();
  if(o.pack)throw Error('STC 模板不接受 --pack。');
  let data;
  if(o.cmd==='project init')data=forms.prepare(target,o.layout||'ide');
  else if(o.kind==='stc-ide')data={files:forms.fromWeb(JSON.parse(await forms.read(o.source)))};
  else{
    const {folder}=await forms.cubeInfo(o.source);
    const rel=path.relative(await fs.realpath(folder),dir);
    if(!rel||!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel))throw Error('请在 AiCube 目录外创建副本。');
    data=await forms.fromCube(o.source,target);
  }
  const part=JSON.parse(data.files[manifestName]).target;
  if(target&&target!==part)throw Error('指定的型号与源工程不一致。');
  return {...data,platform,part};
}
async function describe(dir,cmd){
  const data=await service.inspect(dir);
  const base={dir,platform,part:data.target};
  if(cmd==='project config'){
    const cfg=await service.read(dir);
    return {...base,config:cfg.raw,acceleration:data.acceleration,settings:['name','warnAtBytes.rom','warnAtBytes.xdata',
      ...(cfg.chip.edata?['warnAtBytes.edata']:[]),...data.acceleration.filter(a=>a.supported).map(a=>'acceleration.'+a.key)]};
  }
  return {...base,...data};
}
async function plan(dir,o){
  const data=await service.inspect(dir);
  const before=await fs.readFile(path.join(dir,manifestName));
  const m={...o,stamp:data.stamp,folder:p.safe(o.folder||'.'),file:o.file&&p.safe(o.file)};
  if(m.file)m.files=[m.file];
  const actions={'group add':'newGroup','group rename':'renameGroup','group remove':'dropGroup',
    'group assign':'assign','group unassign':'assign','file remove':'remove','file rename':'renameFile',
    'folder new':'newFolder','module new':'module','file add':'add','include add':'include','include remove':'uninclude'};
  m.action=actions[o.cmd];
  if(o.cmd==='file new'){
    if(!/\.[ch]$/i.test(o.name))throw Error('请指定 .c 或 .h 文件名。');
    m.action=/\.h$/i.test(o.name)?'newH':'newC';
  }
  if(o.cmd==='project set'){
    if(o.key==='name'){m.action='renameProject';m.name=o.value;}
    else if(/^acceleration\.(integer|float|trig|sqrt)$/.test(o.key)&&['true','false'].includes(o.value)){
      m.action='acceleration';m.key=o.key.split('.')[1];m.enabled=o.value==='true';
    }else if(/^warnAtBytes\.(rom|xdata|edata)$/.test(o.key)){
      m.action='threshold';m.key=o.key.split('.')[1];m.bytes=Number(o.value);
    }else throw Error('不支持的设置或值，请查看 project config。');
  }
  const input={before:before.toString('utf8')};
  if(o.cmd==='file add')input.picked=[path.resolve(o.source)];
  const result=await service.plan(dir,m,input);
  return {...result,before,manifestName,platform,part:data.target,stamp:data.stamp};
}
// Keep the CLI transaction based on the same read-only plan as the editor.
async function compatibility(dir){
  const snap=await p.snapshot(dir);
  const {files,count,issues}=require('./stc-convert').plan(snap,{ensureHeader:true});
  const preview=files.map(f=>({path:f.path,changes:f.changes,create:f.before===null}));
  const created=[],edits=[];
  for(const f of files){
    if(f.before===null){
      require('./project-rules').enlisted(snap.config.raw,f.path);
      created.push({path:f.path,contents:f.after});
    }else{
      const text=f.before.replace(/^\uFEFF/,'');
      edits.push({file:f.path,text,changes:[{at:0,end:text.length,name:f.after.replace(/^\uFEFF/,'')}]});
    }
  }
  const hash=require('node:crypto').createHash('sha256').update(JSON.stringify(snap.config.raw));
  const inputs=[manifestName];
  for(const f of snap.files)if(!f.synthetic){
    hash.update(JSON.stringify([f.path,f.content]));
    inputs.push(f.path);
  }
  return {stamp:hash.digest('hex'),platform,part:snap.config.target,created,edits,inputs,
    details:{count,preview,issues}};
}
module.exports={prepare,describe,plan,compatibility};
