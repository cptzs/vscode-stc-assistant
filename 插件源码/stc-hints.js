'use strict';
// Source offsets are UTF-16. Keep the text used for display distinct from
// the masked text used to find declarations (string literals may contain //).
const {evaluate}=require('./stc-constant');
const {key}=require('./project');
const tokens=/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\.|[^"\\\r\n])*"?|'(?:\\.|[^'\\\r\n])*'?/g;
const blank=s=>s.replace(/[^\r\n]/g,' ');
const clean=text=>text.replace(tokens,blank);
const compact=s=>s.trim().replace(/\s+/g,' ');
const identifier=/^[A-Za-z_]\w*$/;

function notes(text){
  const docs=new Map(),endings=new Map();
  const code=text.replace(tokens,(raw,at)=>{
    if(raw[0]!=='/')return raw;
    const note=raw.slice(0,4096).replace(/^\/(?:\/+|[*]+)[!<]?/,'').replace(/\*\/$/,'')
      .replace(/^[ \t]*\*?[ \t]?/gm,'').trim();
    if(note){
      const record={at,end:at+raw.length,note};
      docs.set(at,record);endings.set(record.end,record);
    }
    return blank(raw);
  });
  const leading=at=>{
    const lines=[];
    for(let i=0;i<48;i++){
      while(at&&/[ \t]/.test(text[at-1]))at--;
      if(text[at-1]==='\n')at--;
      if(text[at-1]==='\r')at--;
      while(at&&/[ \t]/.test(text[at-1]))at--;
      const item=endings.get(at);
      if(!item)break;
      const start=text.lastIndexOf('\n',item.at-1)+1;
      if(text.slice(start,item.at).trim())break; // trailing note on a different declaration
      lines.unshift(item.note);
      at=start;
    }
    return lines.join('\n').slice(0,4096);
  };
  const trailing=at=>{
    while(/[ \t]/.test(text[at]))at++;
    return docs.get(at)?.note||'';
  };
  return {code,leading,trailing};
}

function documentation(note){
  if(!note)return;
  const lines=[],params=Object.create(null);
  let active;
  for(const row of note.split(/\r?\n/)){
    const s=row.trim();
    const m=/^[@\\](brief|param|returns?|note|details?|retval|warning)\b\s*(?:\[[^\]]*\]\s*)?(.*)$/i.exec(s);
    if(m){
      const tag=m[1].toLowerCase(),body=m[2].trim();
      active=undefined;
      if(tag==='param'){
        const p=/^([A-Za-z_]\w*)\s*[-:：]?\s*(.*)$/.exec(body);
        if(p&&p[1]!=='void'){
          active=p[1];params[active]=p[2];
          lines.push('参数 '+active+'　'+p[2]);
        }
      }else lines.push((tag.startsWith('ret')?'返回　':tag==='note'?'说明　':tag==='warning'?'注意　':'')+body);
    }else if(s){
      if(active)params[active]+=' '+s;
      lines.push(s);
    }
  }
  return {text:lines.join('\n'),params};
}

// Only consume a comment that starts after this declaration's terminator.
function parse(text,source){
  const body=clean(text),{code,leading,trailing}=notes(text),items=[];
  function put(type,name,detail,at,note,extra){
    const item={type,name,detail,source,at,...extra};
    if(note)item.docs=documentation(note);
    items.push(item);return item;
  }
  for(const m of body.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)\b/gm)){
    const name=m[1],at=m.index+m[0].length-name.length;
    let end=at+name.length;
    do{
      end=text.indexOf('\n',end);
      if(end<0){end=text.length;break;}
      end++;
    }while(/\\\r?\n$/.test(text.slice(Math.max(0,end-3),end)));
    const raw=code.slice(at+name.length,end).trimEnd();
    const value=raw.replace(/\\\r?\n/g,'').trim();
    const note=trailing(at+name.length+raw.length)||leading(m.index);
    put('Constant',name,('#define '+name+(raw.startsWith('(')?'':' ')+value).trimEnd().slice(0,512),
      at,note,{macro:raw.startsWith('(')?undefined:value});
  }
  for(const m of body.matchAll(/^[ \t]*typedef[ \t]+(?:(?:un)?signed[ \t]+)?(?:char|int|long|short)[ \t]+(u?int(?:8|16|32)_t)[ \t]*;/gm))
    put('TypeParameter',m[1],compact(m[0]),m.index+m[0].lastIndexOf(m[1]),trailing(m.index+m[0].length)||leading(m.index));

  // Match named or anonymous enums. Keep the initializer text and the previous
  // member rather than guessing the next ordinal when an expression is unknown.
  for(const m of body.matchAll(/\b(typedef\s+)?enum\b\s*([A-Za-z_]\w*)?\s*\{([^{}]*)\}\s*([A-Za-z_]\w*)?/g)){
    const alias=m[1]&&m[4],owner=alias||m[2]||'enum';
    const begin=m.index+m[0].indexOf('{')+1,limit=begin+m[3].length;
    let start=begin,depth=0,previous;
    for(let i=begin;i<=limit;i++){
      if(body[i]==='(')depth++;
      if(body[i]===')')depth--;
      if(i!==limit&&(body[i]!==','||depth))continue;
      const entry=/^\s*([A-Za-z_]\w*)\s*(=)?/.exec(body.slice(start,i));
      if(entry){
        const name=entry[1],at=start+entry[0].indexOf(name);
        const eq=entry[2]?start+entry[0].indexOf('='):-1;
        const expr=eq>=0?code.slice(eq+1,i).trim():undefined;
        const end=start+code.slice(start,i).trimEnd().length;
        const note=trailing(end)||(i<limit&&trailing(i+1))||leading(at);
        const uncertain=body.slice(start,i).includes('#');
        previous=put('EnumMember',name,name,at,note,{owner,expr,previous:expr===undefined?previous:undefined,uncertain});
      }else if(body.slice(start,i).trim())previous={uncertain:true};
      start=i+1;
    }
    if(alias)put('TypeParameter',alias,'typedef enum '+alias,m.index+m[0].lastIndexOf(alias),leading(m.index));
  }
  // An interrupt attribute follows a real C declarator. Bind the name to
  // that declarator even when the vector and register bank span lines.
  const irq=/^\uFEFF?([ \t]*(?:(?:static|extern)\s+)?void\s+)([A-Za-z_]\w*)\s*\(\s*(?:void\s*)?\)\s*INTERRUPT\s*\(\s*(\w+)\s*\)(?:\s*(?:STC_)?USING\s*\(\s*(\w+)\s*\))?(?=\s*([;{]))/gm;
  for(const m of body.matchAll(irq)){
    const [,prefix,name,vector,bank,sep]=m,at=m.index+m[0].indexOf(prefix)+prefix.length;
    const detail=compact(prefix+name+'(void) interrupt '+vector+(bank?' using '+bank:''));
    const end=m.index+m[0].length;
    put('Function',name,detail,at,leading(m.index)||trailing(sep===';'?body.indexOf(';',end)+1:end),
      {params:'(void)',definition:sep==='{',wrapper:true});
  }
  // Keep wrapper names, declaration sites and docs available when cpptools
  // is absent or another declaration requires STC C in this translation unit.
  const wrapper=/^\uFEFF?[ \t]*(?:static[ \t]+)?(STC_ISR(?:_USING)?|(?:STC_)?SBIT(?:_ADDR)?)\s*\(\s*([A-Za-z_]\w*)\s*,\s*(\w+)\s*(?:,\s*(\w+)\s*)?\)/gm;
  for(const m of body.matchAll(wrapper)){
    const [,op,name,arg,third]=m,fn=op.startsWith('STC_ISR');
    if((op==='STC_ISR_USING'||op==='SBIT'||op==='STC_SBIT')!==(third!==undefined))continue;
    const end=m.index+m[0].length,at=m.index+m[0].indexOf(name,m[0].indexOf('(')+1);
    const detail=fn?'void '+name+'(void) interrupt '+arg+(third?' using '+third:''):
      'sbit '+name+' = '+arg+(third?' ^ '+third:'')+';';
    const inline=trailing(end+(body[end]===';'?1:0));
    put(fn?'Function':'Field',name,detail,at,fn?leading(m.index)||inline:inline||leading(m.index),
      {params:fn?'(void)':undefined,definition:fn,wrapper:true});
  }
  // A typedef returned by a function need not end in _t. Restrict this more
  // general form to function declarations, never a return statement or call.
  const decl=/^[ \t]*((?:(?:static|extern|inline|const|volatile|unsigned|signed|long|short|struct|enum|union|xdata|edata|idata|pdata|code|data|far|near|reentrant)[ \t]+)*[A-Za-z_]\w*(?:[ \t]+(?:xdata|edata|idata|pdata|code|data))?[ \t*]+)([A-Za-z_]\w*)[ \t]*(\([^(){};]*\))?[ \t]*(?=[;={,\[]|(?:\r?\n\s*)?\{|interrupt\b|using\b|reentrant\b|(?:STC_)?(?:AT|USING)\b)/gm;
  for(const m of body.matchAll(decl)){
    const prefix=m[1],name=m[2],at=m.index+m[0].indexOf(prefix)+prefix.length;
    if(/^(?:return|goto|break|case|else|if|while|for|switch|typedef)\b/.test(prefix))continue;
    if(/^STC_(?:ISR(?:_USING)?|SBIT(?:_ADDR)?)$/.test(name))continue;
    const type=m[3]?'Function':/\b(?:__)?(?:sfr\d*|sbit)\b/.test(prefix)?'Field':'Variable';
    if(type==='Variable'&&!/\b(?:void|char|short|int|long|float|double|bit|[A-Za-z_]\w*_t)\b/.test(prefix))continue;
    const stop=m.index+m[0].length,sep=body[stop];
    const semi=body.indexOf(';',stop),eol=body.indexOf('\n',stop);
    const end=semi>=0&&(eol<0||semi<eol)?semi+1:stop;
    const absolute=type==='Variable'&&/^((?:\s*\[[^\]\r\n]*\])*)\s*(?:STC_)?AT\s*\(\s*(\w+)\s*\)/.exec(body.slice(stop,stop+256));
    const detail=type==='Field'?compact(body.slice(m.index,end).slice(0,130)):
      compact(prefix+name+(absolute?absolute[1]+' _at_ '+absolute[2]:m[3]||''));
    const note=leading(m.index)||trailing(type==='Function'&&sep!==';'?stop:end);
    put(type,name,detail,at,note,{params:m[3],definition:type==='Function'&&sep!==';',...(absolute?{wrapper:true}:{})});
  }
  return items;
}

// Higher-priority declarations keep their own signature and source position.
// Never mutate a cached header when borrowing documentation from its definition.
function merge(map,item){
  const old=map.get(item.name);
  if(old?.type==='Function'&&item.type==='Function'){
    if(!item.docs?.text&&old.docs?.text)item={...item,docs:old.docs};
  }
  map.set(item.name,item);
}

// A header prototype can carry the signature while its C implementation
// carries Doxygen notes. Unrelated translation units don't export macros.
function addProject(map,files,relative,symbols){
  const byName=new Map(files.map(f=>[key(f.path),f]));
  const own=byName.get(key(relative)),included=new Set();
  const pending=own?[own]:[];
  while(pending.length){
    const file=pending.pop();
    if(included.has(file))continue;
    included.add(file);
    for(const dep of file.dependencies||[]){
      const next=dep.found&&byName.get(key(dep.found));
      if(next&&!included.has(next))pending.push(next);
    }
  }
  for(const file of files){
    if(included.has(file)||!/[.]c$/i.test(file.path))continue;
    for(const item of symbols(file)){
      if(item.type!=='Function'&&item.type!=='Variable')continue;
      if(/\bstatic\b/.test(item.detail)||map.has(item.name)&&/^extern\b/.test(item.detail))continue;
      merge(map,item);
    }
  }
  for(const file of [...included].reverse()){
    for(const item of symbols(file))merge(map,item);
  }
}

// Expand macro replacement lists as text, so e.g. 2 * A with A defined as
// 1 + 2 remains 2 * 1 + 2. No code is executed and all work is bounded.
function numberOf(item,map){
  const pending=new Set();
  let steps=0;
  function expand(s){
    if(s.length>512||pending.size>24)return;
    let failed=false;
    const out=s.replace(/'(?:\\.|[^'\\])*'|\b[A-Za-z_]\w*/g,name=>{
      const macro=map.get(name);
      if(macro?.type!=='Constant'||!macro.macro)return name;
      if(++steps>96||pending.has(macro)){failed=true;return '';}
      pending.add(macro);
      const part=expand(macro.macro);
      pending.delete(macro);
      if(part===undefined)failed=true;
      return part===undefined?'':' '+part+' ';
    });
    if(!failed&&out.length<=512)return out;
  }
  function value(symbol){
    if(!symbol||symbol.uncertain||pending.has(symbol)||++steps>256)return;
    if(symbol.type==='EnumMember'&&symbol.owner&&symbol.expr===undefined){
      if(!symbol.previous)return 0n;
      const last=value(symbol.previous);
      if(last!==undefined&&last<2147483647n)return last+1n;
      return;
    }
    const s=symbol.type==='Constant'?symbol.macro:symbol.expr;
    if(!s||s.includes('"'))return;
    pending.add(symbol);
    const expanded=expand(s);
    const result=expanded===undefined?undefined:evaluate(expanded,n=>value(map.get(n)));
    pending.delete(symbol);
    return result;
  }
  return value(item);
}
function describe(item,map){
  let detail=item.detail,extra='',value='';
  if(item.type==='Constant'||item.type==='EnumMember'){
    const n=numberOf(item,map);
    if(item.type==='EnumMember'){
      const display=n===undefined?item.expr:n.toString();
      detail=(item.owner||'enum')+' '+item.name+(display?' = '+display:'');
      value=display;
      if(n!==undefined&&item.expr&&item.expr!==display)extra='原式　'+item.expr;
    }else value=item.macro;
    if(n!==undefined){
      const hex=n<0n?'-0x'+(-n).toString(16).toUpperCase():'0x'+n.toString(16).toUpperCase();
      extra=[extra,'十进制 '+n+'　十六进制 '+hex].filter(Boolean).join('\n');
    }else if(item.macro&&identifier.test(item.macro)){
      const target=map.get(item.macro);
      if(target?.type==='Field')extra='寄存器定义　'+target.detail;
    }
  }
  const summary=item.docs?.text?.split('\n',1)[0];
  const description=[value?'= '+value:'',summary].filter(Boolean).join(' · ').slice(0,80);
  return {detail,description,documentation:[item.docs?.text,extra].filter(Boolean).join('\n')};
}

// Locate the innermost unfinished call, ignoring commas inside casts, nested
// calls, array indices, comments and strings. No compiler work on keystrokes.
function callAt(prefix){
  const text=clean(prefix);
  let depth=0,parameter=0;
  for(let i=text.length-1;i>=0;i--){
    const c=text[i];
    if(c===')'||c===']')depth++;
    else if(c==='('||c==='['){
      if(depth){depth--;continue;}
      if(c==='('){
        const name=/([A-Za-z_]\w*)\s*$/.exec(text.slice(Math.max(0,i-256),i));
        if(name)return {name:name[1],parameter};
      }
    }else if(!depth&&c===',')parameter++;
    else if(!depth&&';{}'.includes(c))break;
  }
}
module.exports={clean,parse,addProject,describe,callAt};
