'use strict';
const fs=require('node:fs/promises'), path=require('node:path');
const project=require('./project');
const {devices}=project;
const {execute}=require('./distribution');
function checkHex(content) {
  const lines = content.trim().split(/\r?\n/);
  if (lines.pop()?.toUpperCase() !== ':00000001FF' || !lines.length) throw Error('HEX 不完整。');
  let size = 0;
  for (const line of lines) {
    if (!/^:(?:[a-f0-9]{2}){5,}$/i.test(line)) throw Error('HEX 格式有误。');
    const r = Buffer.from(line.slice(1), 'hex');
    if (r.length !== r[0] + 5 || (r.reduce((a,b) => a + b, 0) & 255) !== 0 || r[3] === 1)
      throw Error('HEX 记录长度或校验和有误。');
    if (r[3] === 0) size += r[0];
  }
  if (!size) throw Error('HEX 没有程序数据。');
  return size;
}

function report(config, text) {
  const { target, warnAt } = config;
  const chip = devices[target];
  const line = text.split(/\r?\n/).find(v=>v.startsWith('ROM:')) || '';
  const usage = Object.fromEntries([...line.matchAll(/(ROM|edata|xdata):\s*(\d+)/g)]
    .map(m => [m[1].toLowerCase(), Number(m[2])]));
  const rows = [], warnings = [];
  for (const key of ['rom','edata','xdata']) {
    if (!chip[key]) continue;
    if (usage[key] === undefined) throw Error('无法读取 ' + key + ' 用量。请检查官方编译器版本。');
    const label = key.toUpperCase();
    const limit=chip.compatible ? Math.min(chip[key],devices[chip.compatible][key]) : chip[key];
    if(chip.compatible && usage[key]>limit)throw Error(target+' 的 '+label+' 已超兼容编译范围 '+limit+' B。');
    rows.push(label + ' ' + usage[key] + ' / ' + limit + ' B'+(limit<chip[key]?'（硬件 '+chip[key]+' B）':''));
    if (usage[key] >= warnAt[key]) warnings.push(label + ' 已用 ' + usage[key] + ' B，达到提醒阈值 ' + warnAt[key] + ' B。');
  }
  return { usage, warnings, text: rows.join('    ') };
}

function checkCompatible(hex,cfg){
  checkHex(hex);
  const max=cfg.chip.rom-(cfg.raw?.ide?.eepromSize||0);
  let base=0;
  for(const line of hex.trim().split(/\r?\n/)){
    const b=Buffer.from(line.slice(1),'hex'),type=b[3];
    if(type===2||type===4){if(b[0]!==2)throw Error('HEX 地址记录非法');base=b.readUInt16BE(4)*(type===2?16:65536);}
    else if(type===0 && base+b.readUInt16BE(1)+b[0]>max)throw Error(cfg.target+' 的 HEX 超过程序区或占用 EEPROM 预留区域。');
    else if(![0,1,3,5].includes(type))throw Error('未知 HEX 记录类型');
  }
}

function remap(text,snap){
  for(const f of [...snap.files,...snap.libs]) {
    if(f.alias!==f.path){
      const esc=f.alias.replace(/[.*+?^$()|[\]\\]/g,'\\$&');
      text=text.replace(new RegExp('(^|[\\s「（(：:])'+esc+'(?=[\\s」（)）:：]|$)','gmi'),(_,a)=>a+f.path);
    }
    for(const dep of f.dependencies||[])if(!dep.found)text=text.replaceAll('__missing_'+dep.line+'_'+path.posix.basename(dep.name.replace(/\\/g,'/')).replace(/[^a-z0-9._]/gi,'_'),dep.name);
  }
  return text;
}
async function outputDir(dir,cli=false){
  const build=path.join(dir,'build');
  await fs.mkdir(build,{recursive:true});
  if(!(await fs.lstat(build)).isDirectory())throw Error('build 必须是工程内的普通目录。');
  if(!cli)return build;
  const folder=path.join(build,'CLI-Build');
  await fs.mkdir(folder,{recursive:true});
  if(!(await fs.lstat(folder)).isDirectory())throw Error('CLI-Build 必须是工程内的普通目录。');
  return folder;
}
async function publish(filename,data){
  const existing=await fs.lstat(filename).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(existing&&(!existing.isFile()||existing.nlink!==1))throw Error('输出目标不是普通文件。');
  await fs.writeFile(filename,data);
}
function checkGlobals(text,snap){
  const bad=[...text.matchAll(/外部符号\s+([^\r\n：]+?)\s+没有找到定义/g)];
  if(!bad.length)return;
  const messages=[];
  for(const [,names] of bad)for(const symbol of names.split(/[,，、]\s*/)){
    const word=symbol.trim();
    let f=snap.files[0],line=1;
    for(const input of snap.files){
      const idx=input.content.split(/\r?\n/).findIndex(s=>/\bextern\b/.test(s)&&s.split(/\W+/).includes(word));
      if(idx>=0){f=input;line=idx+1;break;}
    }
    messages.push(f.path+' 第 '+line+' 行: extern 变量 '+word+' 缺少定义，请在一个已纳入工程的 .c 文件中定义一次。');
  }
  const e=Error('存在未定义的外部变量。');
  e.transcript='编译失败:\n'+messages.join('\n');
  throw e;
}
async function staleMap(out){
  try{
    const file=path.join(out,'stc.debug.json');
    if((await fs.lstat(out)).isDirectory()&&(await fs.lstat(file)).isFile())await fs.rename(file,file+'.stale-'+Date.now());
  }catch{}
}
async function build(snap,cache,entry,log,write=false,libraryNames=null,step=()=>{},cli=false){
  const cfg=snap.config,t=cfg.target,isLib=!!libraryNames;
  if((isLib||snap.libs.length)&&entry.version==='0.93'&&!cfg.chip.edata)
    throw Error('官方 CLI 0.93 的 8 位库工具未通过测试。请将模块的 .c 和 .h 直接放入 STC8 工程。');
  const active=isLib?libraryNames:cfg.sources;
  const inputs=active.map(source=>{
    const f=snap.files.find(f=>f.path===source);
    if(!f||!/\.c$/i.test(f.alias))throw Error('请从已纳入工程的 C 文件中选择模块。');
    return f.alias;
  });
  if(!inputs.length)throw Error('未选择源文件。');
  step('准备 '+active.length+' 个编译单元');
  const folder=await project.stage(cache,snap,isLib?'library':write?'build':'check');
  const resultName=isLib?'module.lib':t+'.hex';
  const output=isLib?(active.length===1?path.basename(active[0]).replace(/\.c$/i,''):'modules')+'-'+t+'.lib':resultName;
  const target=cfg.chip.compatible||t;
  const args=isLib?[...inputs,'-I','.', '--target',target,'-o',resultName]:
    [...inputs,resultName,'--target',target,'--verbose',...snap.libs.flatMap(f=>['--lib',f.alias])];
  const auto=write&&!isLib&&!!cfg.chip.edata;
  const trace=!isLib&&entry.project===require('./distribution').pinned.project?require('node:crypto').randomBytes(16).toString('hex'):null;
  let raw;
  try{
    step((isLib?'正在建库 ':'正在编译和链接 ')+t);
    raw=await execute(entry,folder,folder,args,isLib,trace,step.signal,auto,cfg.acceleration);
    step(isLib?'检查库格式':'校验 HEX 和存储占用');
    checkGlobals(raw,snap);
    const data=await fs.readFile(path.join(folder,resultName));
    const note=cfg.chip.compatible?'兼容编译  '+t+'  使用官方 CLI 的 '+target+' 代码生成配置。目标板仍为 '+t+'，edata 限 4096 B，检查 54 KiB Flash 和 4 KiB xdata。\n':'';
    let shown=note+remap(raw,snap);
    let result,info,infoError;
    if(isLib){
      if(JSON.parse(data.toString('utf8')).magic!=='WC251LIB')throw Error('库产物格式错误。');
      result={target:t,bytes:data.length};
    }else{
      if(!raw.includes(target))throw Error('编译器未报告正确目标。');
      if(cfg.chip.compatible) checkCompatible(data.toString('utf8'),cfg);
      if(trace){
        try{info=await require('./source-map').readInfo(folder,trace,data.toString('utf8'));}
        catch(e){infoError=e;}
      }
      const summary=trace?require('./acceleration').describe(cfg.acceleration,info?.acceleration):'当前 CLI 未适配硬件加速选项，使用编译器默认设置。';
      shown+='\n'+summary+'\n';
      result={target:t,acceleration:info?.acceleration,accelerationText:summary,bytes:checkHex(data.toString('utf8')),memory:report(cfg,raw),hexDigest:require('./distribution').sha(data),transcript:shown};
      require('./memory').enrich(t,result.memory,info?.resources);
    }
    log(shown);
    if(write){
      const out=await outputDir(snap.dir,cli);
      const dest=path.join(out,output);
      // Only publish matching outputs. A cancelled compile leaves the last good pair intact.
      let meta;
      if(auto){
        step('生成源码行号和变量映射');
        try{
          if(!trace)throw Error('该编译器版本尚未适配，请在编译器管理中切回 0.93。');
          if(infoError)throw infoError;
          meta=require('./source-map').capture(snap,entry,info,data.toString('utf8'));
        }catch(e){result.mapError=e.message;}
      }
      step('保存 '+output);
      await publish(dest,data);
      if(isLib)result.library=dest;
      else {
        result.hex=dest;result.firmware=data.toString('utf8');
        if(auto){
          const file=path.join(out,'stc.debug.json');
          if(meta){
            try{
              await publish(file,JSON.stringify(meta,null,2)+'\n');
              result.debugFile=file;result.debugMeta=meta;
              log('源码调试  '+meta.lines.length+' 个可停行 · '+meta.symbols.length+' 个符号  '+file+'\n');
            }catch(e){result.mapError=e.message;}
          }
          if(!result.debugMeta){log('源码调试信息不可用，已保留 HEX。'+result.mapError+'\n');await staleMap(out);}
        }
      }
    }
    step.check?.();
    return result;
  }catch(e){
    if(e.code==="MCU_STOP")throw e;
    if(e.transcript){
      e.transcript=remap(e.transcript,snap);
      log(e.transcript);
    }
    if(auto&&!cli)await staleMap(path.join(snap.dir,'build'));
    if(write&&!isLib&&!cli){
      const dest=path.join(snap.dir,'build',output);
      try{
        if((await fs.lstat(path.dirname(dest))).isDirectory() && (await fs.lstat(dest)).isFile()){
          const old=dest+'.stale-'+Date.now();
          await fs.rename(dest,old);
          log('上次 HEX 已标记为过期  '+old);
        }
      }catch(err){if(err.code!=='ENOENT')log('请勿下载旧 HEX。'+err.message);}
    }
    throw e;
  }
}
module.exports={checkCompatible,build,report,checkHex,devices};
