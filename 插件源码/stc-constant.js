'use strict';

// STC C int / unsigned int / long / unsigned long (offline/stdlib/common/limits.h).
// A resolved symbol carries only its value. Keep all plausible types and give
// up if the result depends on one particular type, wraps or overflows.
const types=[0,1,2,3],min=[-32768n,0n,-2147483648n,0n],max=[32767n,65535n,2147483647n,4294967295n];
const fits=(n,t)=>n>=min[t]&&n<=max[t];
const precedence=new Map([['|',1],['^',2],['&',3],['<<',4],['>>',4],['+',5],['-',5],['*',6],['/',6],['%',6]]);
const escapes=new Map([['a',7],['b',8],['f',12],['n',10],['r',13],['t',9],['v',11]]);
function atom(s,resolve){
  if(s.startsWith("'")){
    const c=s.slice(1,-1);
    const value=c[0]!=='\\'?c.charCodeAt(0):c[1]==='x'?parseInt(c.slice(2),16):
      /[0-7]/.test(c[1])?parseInt(c.slice(1),8):escapes.get(c[1])??c.charCodeAt(1);
    // Only single-byte ASCII is independent of the project source encoding.
    if(value<=127&&(c[0]==='\\'||(value>=32&&value<127)))return {n:BigInt(value),ts:[0]};
    return;
  }
  if(/^[a-z_]/i.test(s)){
    const n=resolve?.(s);
    if(typeof n!=='bigint')return;
    const ts=types.filter(t=>fits(n,t));
    if(ts.length)return {n,ts};
    return;
  }
  const m=/^(0x[\da-f]+|0b[01]+|0[0-7]*|[1-9]\d*)(u?l?|lu)$/i.exec(s);
  if(!m)return;
  const [,digits,suffix]=m,n=BigInt(/^0\d/.test(digits)?'0o'+digits:digits);
  const unsigned=/u/i.test(suffix),long=/l/i.test(suffix),decimal=/^[1-9]/.test(digits);
  const t=types.find(t=>(!long||t>=2)&&(unsigned?t%2:!decimal||!(t%2))&&fits(n,t));
  if(t!==undefined)return {n,ts:[t]};
}
function operation(op,a,b){
  const ts=new Set(),x=a.n,y=b?.n;
  let n;
  for(const l of a.ts)for(const r of b?.ts??[l]){
    // For this ABI signed long represents the entire unsigned int range.
    let t=Math.max(l,r),value;
    if(op==='<<'||op==='>>'){
      if(x<0n||y<0n||y>=(l<2?16n:32n))return;
      t=l;value=op==='<<'?x<<y:x>>y;
    }else if(!b){
      if(op==='!'){value=x===0n?1n:0n;t=0;}
      if(op==='~')value=l%2?max[l]^x:~x;
      if(op==='-')value=-x;
      if(op==='+')value=x;
    }else{
      if((t%2&&(x<0n||y<0n))||((op==='/'||op==='%')&&(y===0n||x===min[t]&&y===-1n)))return;
      switch(op){
        case '+':value=x+y;break;
        case '-':value=x-y;break;
        case '*':value=x*y;break;
        case '/':value=x/y;break;
        case '%':value=x%y;break;
        case '&':value=x&y;break;
        case '^':value=x^y;break;
        case '|':value=x|y;break;
      }
    }
    if(!fits(value,t)||n!==undefined&&value!==n)return;
    n=value;ts.add(t);
  }
  return {n,ts};
}
function evaluate(expression,resolve){
  if(typeof expression!=='string'||expression.length>2048)return;
  const lex=/\s+|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|'(?:[^'\\\r\n]|\\(?:['"?\\abfnrtv]|[0-7]{1,3}|x[\da-fA-F]+))'|[A-Za-z_0-9]+|<<|>>|\+\+|--|&&|\|\||[()~!+*/%&^|-]/y;
  const tokens=[];
  for(let i=0;i<expression.length;){
    lex.lastIndex=i;
    const m=lex.exec(expression);
    if(!m||tokens.length>=192)return;
    i=lex.lastIndex;
    if(!/^\s|^\/[/*]/.test(m[0]))tokens.push(m[0]);
  }
  let cursor=0;
  function parse(level,depth){
    if(depth>32||cursor>=tokens.length)return;
    const token=tokens[cursor++];
    let left;
    if(token==='('){
      left=parse(1,depth+1);
      if(tokens[cursor++]!==')')return;
    }else if(['+','-','~','!'].includes(token)){
      const arg=parse(7,depth+1);
      if(arg)left=operation(token,arg);
    }else left=atom(token,resolve);
    while(left&&precedence.get(tokens[cursor])>=level){
      const op=tokens[cursor++],right=parse(precedence.get(op)+1,depth+1);
      if(!right)return;
      left=operation(op,left,right);
    }
    return left;
  }
  const result=parse(1,0);
  if(cursor===tokens.length)return result?.n;
}
module.exports={evaluate};
