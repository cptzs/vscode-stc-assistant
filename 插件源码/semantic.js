'use strict';
// VS Code C token types and scope modifiers. No colors are chosen here.
const types=['macro','enumMember','variable','parameter','type','function','property','label'];
const modifiers=['global','local'];
const kinds=new Map(types.map((name,i)=>[name,i]));
const globalVar='variable.global',localVar='variable.local';
const primitive=new Set('void signed unsigned char short int long float double _Bool _Complex _Imaginary bit sbit sfr sfr16 sfr32 xfr'.split(' '));
const qualifier=new Set('const volatile static auto extern register inline restrict _Atomic _Noreturn _Thread_local data bdata idata pdata xdata edata hdata code near far huge reentrant small compact large'.split(' '));
const keyword=new Set('if else switch case default break continue do while for goto return sizeof _Alignas _Alignof _Generic _Static_assert interrupt using _at_ asm __asm _asm _endasm'.split(' '));
const stdType=/^(?:(?:u?int(?:_least|_fast)?(?:8|16|32|64)|u?intptr|u?intmax|size|ptrdiff|wchar|time|clock)_t|bool|va_list)$/;
const ident=/^[A-Za-z_]/;
const isSTC=/^__(?:sfr(?:16|32)?|sbit|bit|xfr|data|bdata|idata|pdata|xdata|edata|hdata|code|near|far|huge|interrupt|using|reentrant|_at_)$/;
function word(s){return isSTC.test(s)?s.slice(2):s;}
function reserved(s){const w=word(s);return primitive.has(w)||qualifier.has(w)||keyword.has(w)||['enum','struct','union','typedef'].includes(w);}

// Work in UTF-16 offsets, matching VS Code even after non-BMP text in comments.
// Keep preprocessor lines separate so e.g. braces in a macro never open a scope.
function scan(text,cancel){
  const lines=text.split(/\r\n?|\n/),items=[],includes=[];
  const atom=/[A-Za-z_]\w*|(?:\d|\.\d)(?:[EePp][+-]|\w|\.)*|->|\S/g;
  let comment=false,quote='',continued=false,directive,commentLine=false;
  for(let line=0;line<lines.length;line++){
    if((line&127)===0&&cancel?.isCancellationRequested)return;
    const raw=lines[line],more=raw.endsWith('\\');
    if(!continued)directive=undefined;
    const tokens=[];
    let i=0;
    while(i<raw.length&&!commentLine){
      if(comment){
        const end=raw.indexOf('*/',i);if(end<0)break;
        comment=false;i=end+2;continue;
      }
      if(quote){
        const c=raw[i++];if(c==='\\')i++;else if(c===quote)quote='';
        continue;
      }
      atom.lastIndex=i;
      const m=atom.exec(raw);if(!m)break;
      i=atom.lastIndex;
      const s=m[0];
      if(s==='/'&&raw[i]==='*'){comment=true;i++;continue;}
      if(s==='/'&&raw[i]==='/'){commentLine=true;break;}
      if(s==='"'||s==="'"){
        const last=tokens.at(-1);
        if(last&&/^(?:L|U|u|u8)$/.test(last.s)&&last.x+last.s.length===m.index)tokens.pop();
        quote=s;continue;
      }
      if(s==='\\'&&i===raw.length)break;
      tokens.push({s,line,x:m.index});
    }
    if(!more){quote='';commentLine=false;}
    if(!continued&&tokens[0]?.s==='#'){
      const name=tokens[1];
      directive={op:name?.s||'',tokens:[]};
      if(name?.s==='include'){
        const inc=/^\s*([<"])([^">]+)[">]/.exec(raw.slice(name.x+name.s.length));
        if(inc)includes.push([inc[2],inc[1]==='"']);
      }
      items.push(directive);
      tokens.splice(0,2);
    }
    if(directive){
      if(directive.op!=='include')for(const t of tokens)directive.tokens.push(t);
    }else for(const t of tokens)items.push(t);
    continued=more;
  }
  return {items,includes};
}

function analyze(parsed,seed,emit,cancel){
  // Header passes collect exports into the shared seed. The source buffer
  // gets a private copy so its own macros/locals cannot survive an edit.
  const globals=emit?new Map(seed):(seed||new Map());
  const stack=[];
  const frame=(kind,names=new Map())=>({kind,names});
  let scope=frame('file',globals);
  function lookup(name){
    if(scope.forNames?.has(name))return scope.forNames.get(name);
    if(scope.names.has(name))return scope.names.get(name);
    for(let i=stack.length-1;i>=0;i--){
      if(stack[i].forNames?.has(name))return stack[i].forNames.get(name);
      const m=stack[i].names;if(m.has(name))return m.get(name);
    }
  }
  function mark(t,kind){
    if(!emit||!kind)return;
    const variable=kind===globalVar||kind===localVar;
    emit(t.line,t.x,t.s.length,kinds.get(variable?'variable':kind),variable?(kind===globalVar?1:2):0);
  }
  function preprocessor({op,tokens:a}){
    if(!a.length||!['define','undef','ifdef','ifndef','if','elif','include'].includes(op))return;
    const define=op==='define',name=a[0],args=new Set();
    let i=0;
    if(define||op==='undef'||op==='ifdef'||op==='ifndef'){
      if(!ident.test(name.s))return;
      mark(name,'macro');i++;
      if(define)globals.set(name.s,'macro');
      if(op==='undef')globals.delete(name.s);
      if(define&&a[1]?.s==='('&&name.line===a[1].line&&a[1].x===name.x+name.s.length){
        for(i=2;i<a.length&&a[i].s!==')';i++)if(ident.test(a[i].s)){
          args.add(a[i].s);mark(a[i],'parameter');
        }
      }
    }
    for(;i<a.length;i++){
      const t=a[i];
      if(!ident.test(t.s)||t.s==='defined'||reserved(t.s))continue;
      const prev=a[i-1]?.s;
      const defined=prev==='defined'||prev==='('&&a[i-2]?.s==='defined';
      mark(t,args.has(t.s)?'parameter':defined?'macro':lookup(t.s)||(a[i+1]?.s==='('?'function':undefined));
    }
  }
  const {items}=parsed;
  let prev='',pendingFor=false;
  for(let i=0;i<items.length;i++){
    if((i&511)===0&&cancel?.isCancellationRequested)return;
    const t=items[i];
    if(t.op!==undefined){preprocessor(t);continue;}
    const s=t.s,w=word(s),next=items[i+1]?.s;
    const last=prev;prev=s;
    if(s==='('||s==='['||s==='{'){
      if(stack.length>=256)break;
      let kind=s==='['?'index':'group',names;
      if(s==='{'){
        if(scope.tag){kind=scope.tag==='enum'?'enum':'record';scope.tag=undefined;}
        else if(last==='='||scope.kind==='init')kind='init';
        else{kind='block';names=scope.params;scope.params=scope.decl=undefined;}
      }else if(s==='('&&scope.signature){kind='args';scope.signature=false;}
      else if(s==='('&&pendingFor){kind='for';pendingFor=false;}
      else if(s==='('&&next==='*'&&scope.decl?.want){kind='pointer';}
      stack.push(scope);scope=frame(kind,names);
      if(kind==='pointer'){
        const outer=stack.at(-1);
        scope.decl={want:true,pointerKind:outer.decl.alias?'type':outer.kind==='file'?globalVar:
          outer.kind==='args'?'parameter':outer.kind==='record'?'property':localVar};
      }
      continue;
    }
    if(s===')'||s===']'||s==='}'){
      if(stack.length){
        const inner=scope;scope=stack.pop();
        if(inner.kind==='args')scope.params=inner.names;
        if(inner.kind==='pointer'){
          for(const [name,kind] of inner.names)scope.names.set(name,kind);
          if(scope.decl)scope.decl.want=false;
        }
        if(inner.kind==='for')scope.forNames=inner.names;
        if(inner.kind==='block')scope.forNames=undefined;
      }
      continue;
    }
    if(s===';'){
      scope.decl=scope.params=scope.tag=scope.forNames=undefined;scope.signature=false;
      continue;
    }
    if(s===','){
      if(scope.kind==='args')scope.decl=undefined;
      else if(scope.decl)scope.decl.want=true;
      scope.value=false;
      continue;
    }
    if(!ident.test(s))continue;
    if(last==='.'||last==='->'){mark(t,'property');continue;}
    if(!reserved(s)&&(last==='goto'||next===':'&&[';','{','}'].includes(last))){mark(t,'label');continue;}
    const known=lookup(s);
    if(known==='macro'){mark(t,'macro');continue;}
    if(w==='typedef'){scope.decl={alias:true,want:true};continue;}
    if(['struct','union','enum'].includes(w)){
      scope.decl??={want:true};scope.tag=w;
      if(ident.test(next||'')){mark(items[++i],'type');prev=next;}
      if(items[i+1]?.s!=='{')scope.tag=undefined;
      continue;
    }
    if(primitive.has(w)){scope.decl??={want:true};continue;}
    if(qualifier.has(w))continue;
    if(keyword.has(w)){if(w==='for')pendingFor=true;continue;}
    if(scope.kind==='enum'&&!scope.value){
      scope.value=true;stack.at(-1).names.set(s,'enumMember');mark(t,'enumMember');continue;
    }
    if(known==='type'||!known&&stdType.test(s)){
      mark(t,'type');scope.decl??={want:true};continue;
    }
    if(scope.decl?.want){
      scope.decl.want=false;
      const fn=next==='('&&scope.kind!=='pointer';
      const kind=scope.decl.pointerKind||(scope.decl.alias?'type':scope.kind==='record'?'property':scope.kind==='args'?'parameter':
        fn?'function':scope.kind==='file'?globalVar:localVar);
      if(fn)scope.signature=true;
      scope.names.set(s,kind);mark(t,kind);continue;
    }
    mark(t,known||(next==='('?'function':undefined));
  }
  return globals;
}
module.exports={scan,analyze,types,modifiers};
