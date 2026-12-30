'use strict';
const project=require('./project');
// Lines and UTF-16 columns are one-based. End columns are exclusive.
function diagnostic(line){
  const m=/^(⚠️?\s*)?(?:(.+?\.[ch])\s*)?第\s*(\d+)\s*行(?:第\s*(\d+)\s*列)?\s*[:：]\s*(.+)$/i.exec(line.trim());
  if(m)return {file:m[2]?.replaceAll('\\','/')||null,line:+m[3],column:m[4]?+m[4]:null,
    severity:m[1]?'warning':'error',message:m[5]};
}
function collect(snap, raw, error, memory, notices=[],configText='') {
  const entries = new Map();
  const files = new Map(snap.files.map(f=>[project.key(f.path),f]));
  const first = snap.files[0];
  function push(file,line,column,msg,level) {
    const lines = file.content.split(/\r?\n/);
    let at = Math.min(Math.max(0,line-1),lines.length-1);
    // The compiler sometimes counts preprocessed lines. Use its original
    // source snippet only when it identifies one unambiguous source line.
    const hint=/这一行[：:]\s*([^\r\n]*?)(?:）|$)/.exec(msg)?.[1]?.trim();
    if(hint&&lines[at].trim()!==hint){
      const candidates=lines.flatMap((row,i)=>row.trim()===hint?[i]:[]);
      if(candidates.length===1)at=candidates[0];
    }
    if(/缺少\s*['"]?;/.test(msg)&&hint&&lines[at].trim()===hint){
      const brace=lines[at].lastIndexOf('}');
      if(brace>0&&/[^;{}\s]\s*$/.test(lines[at].slice(0,brace)))column=brace+1;
      else if(at>0&&/[^;{}\s]\s*$/.test(lines[at-1])){at--;column=lines[at].trimEnd().length;}
    }
    const row = lines[at];
    let start = column ? Math.max(0,column-1) : Math.max(0,row.search(/\S/));
    const symbol = /(?:标识符|未定义的变量或寄存器)[:：]\s*(\w+)/.exec(msg)?.[1];
    if (symbol && row.includes(symbol)) start = row.indexOf(symbol);
    if (/位号/.test(msg) && /\^\s*\d+/.test(row)) start = row.indexOf('^')+1;
    start = Math.min(start,Math.max(0,row.length-1));
    const word = row.slice(start).match(/^\s*\w+/)?.[0];
    const end = column || symbol || /位号/.test(msg) ? start+(word?.length || 1) : Math.max(start+1,row.length);
    const severity = level ?? 'error';
    const list = entries.get(file.path) || [];
    if (list.some(d=>d.line===at+1 && d.severity===severity && (severity==='error' || d.message===msg))) return;
    list.push({file:file.path,line:at+1,column:start+1,endColumn:end+1,message:msg,severity});
    entries.set(file.path,list);
  }
  const cfg = {path:'stc.json',content:configText};
  if (error) {
    const body = raw.split(/编译失败[:：]\s*/).at(-1).trim();
    for (const line of body.split(/\r?\n/)) {
      const m = /^(?:(.+?\.[ch])\s*)?第\s*(\d+)\s*行(?:第\s*(\d+)\s*列)?\s*[:：]\s*(.+)$/i.exec(line.trim());
      if (!m) continue;
      const header=/找不到头文件\s*[<"]([^>"]+)/.exec(m[4])?.[1];
      const culprit=header&&snap.files.find(f=>f.dependencies?.some(d=>d.line===Number(m[2])&&project.key(d.name)===project.key(header)));
      const file = m[1] ? files.get(project.key(m[1])) : culprit||first;
      if (file) push(file, +m[2], Number(m[3]), m[4].split(' ｜ ')[0]);
    }
    if (!entries.size) {
      const msg = (body || error.message).split(/\r?\n/)[0].slice(0,540);
      push(/内存|超限|容量|溢出|stc\.json|warnAtBytes|不支持的 STC/.test(msg) ? cfg : first,1,0,msg);
    }
  } else {
    const warn = raw.split(/^告警 \d+ 条[:：]\s*$/m)[1]?.split(/^提示 \d+ 条/m)[0] || '';
    for (const w of warn.split(/\r?\n/).filter(s=>s.includes('⚠'))) {
      const msg = w.replace(/^[\s⚠️]+/u,'').trim();
      // CLI 0.93 also reports whole-program warnings, even for guarded divisions.
      // Keep them in the build card without inventing a source location.
      const loc = /^(?:(.+?\.[ch])\s+)?第\s*(\d+)\s*行/i.exec(msg);
      const file = loc?.[1] ? files.get(project.key(loc[1])) : snap.config.sources.length===1 && first;
      const line = Number(loc?.[2]);
      if (file && line>0 && line<=file.content.split(/\r?\n/).length) {
        push(file,line,0,msg,'warning');
      } else {
        const summary=/^运行期除法\/取模（(\d+)\s*处）的除数可能为 0/.exec(msg);
        notices.push(summary?'有 '+summary[1]+' 处运行时除法或取余。请确认除数非零，已判零的代码也可能收到此提醒。':msg);
      }
    }
    for (const msg of memory.warnings) {
      const line = cfg.content.split(/\r?\n/).findIndex(s=>s.includes('"'+msg.split(' ')[0].toLowerCase()+'"')) + 1;
      push(cfg,line||1,0,msg,'warning');
    }
  }
  return [...entries.values()].flat();
}

module.exports={collect,diagnostic};
