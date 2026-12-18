const fs=require('fs'),path=require('path'),assert=require('assert/strict'),mod=m=>require(path.join(path.resolve(__dirname,'..'),m)),cc=mod('compiler'),p=mod('project'),dist=mod('distribution');
const g=mod('peripherals')(mod('peripheral-base'),mod('oled-font.json'),mod('generator')),root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'stc-pwm-'));
function vec(hex,v){
 for(let line of hex.trim().split(/\r?\n/)){
 const b=Buffer.from(line.slice(1),'hex'),i=3+v*8-b.readUInt16BE(1);
 if(!b[3]&&i>=0&&i<b[0])return b[4+i];}
}
(async()=>{
 const cli=await dist.deploy(root,dist.readArchive(fs.readFileSync(path.join(path.resolve(__dirname,'..'),'offline',dist.nameFor(dist.pinned.version))),dist.pinned.version));
 console.log('START',root);let fail=0,pass=0;
 for(const target of g.targets){
 const board=g.plan(target),{units}=g.pwmOptions(board),sets={};
 const seed={tab:'pwm',target,hz:24000000,highHz:144000000,freq:20000,div:0,start:true,center:false,ea:false,kind:'poll',irq:false,format:'module',file:'c',fast:false,dead:12};
 function settings(unit,which,extra={}){
   const {rows}=g.pwmOptions(board,unit);
   const outputs=[];
   for(const r of rows){
     const {n,i,route}=r;
     let mode=which==='combo'?['p','n','pair','pair'][i%4]:which;
     if(!r.modes.includes(mode))mode='p';
     if(board.a8&&which==='dual'&&n%2)continue;
     const routeIndex=unit==='PWMF'?1:unit==='PWMC'&&n>=5?1:board.compat&&unit==='PWMA'&&n===2?1:board.compat&&unit==='PWMB'?2:0;
     outputs.push({n,mode,pin:mode==='n'?r.neg[routeIndex]:route[routeIndex],low:!!(i&1),permille:200+55*i,
       ...(mode==='dual'?{mate:n+1,matePin:rows[i+1].pins[0]}:{})});
   }
   return {...seed,unit,outputs,...extra};
 }
 const all=units.map(u=>settings(u,board.a8?'dual':'pair'));
 const combined=(many,format='module')=>({...seed,groups:many,unit:many[0].unit,format,ea:true});
 if(board.a8){
   sets.dual=all[0];
   sets.dualIRQ={...sets.dual,format:'example',irq:true,ea:true,kind:'irq'};
   sets.dualMix={...sets.dual,format:'snippet',outputs:[...sets.dual.outputs.slice(1),{n:0,mode:'p',pin:'20',low:false,permille:0},{n:1,mode:'p',pin:'21',low:true,permille:1000}]};
 }else{
   for(const unit of units.filter(u=>'ACE'.includes(u.at(-1)))){
     sets[unit+'-comp']=settings(unit,'pair',{irq:true,kind:'irq',ea:true});
     sets[unit+'-neg']=settings(unit,'n',{format:'example',center:true});
     sets[unit+'-mix']=settings(unit,'combo',{format:'snippet',fast:true,highHz:board.large?230000000:144000000});
   }
   sets.every=combined(all);
   sets.allHS=combined(all.map(r=>({...r,fast:true})),'example');
   sets.allIRQ=combined(all.map(r=>({...r,irq:true,kind:'irq'})));
 }
 for(const [title,param] of Object.entries(sets)){
 const c=param,dir=path.join(root,target+'-'+title),main=path.join(dir,'src','main.c');
 fs.mkdirSync(dir);await mod('templates').create(dir,target);
 const x=g.generate(c),id=target+' '+title;
 const groups=c.groups||[c];
 const calls=groups.map(r=>`${r.unit}_SetDuty(${r.outputs[0].n}, 250); ${r.unit}_SetCompare(${r.outputs.at(-1).n}, 350); ${r.unit}_Stop();`).join('\n    ');
 const exercise=s=>s.replace('while (1) {}\n}',calls+'\n    while (1) {}\n}');
 x.code=exercise(x.code);x.main=exercise(x.main);x.files['main.c']=exercise(x.files['main.c']);
 const vectors=groups.filter(r=>r.irq).map(r=>g.pwmOptions(board,r.unit).vec);
 if(c.format==='example')fs.writeFileSync(main,x.code);
 if(c.format==='snippet')fs.writeFileSync(main,x.inc+x.globals+'\n'+x.code+x.main);
 if(c.format==='module'){
 for(const [name,content] of Object.entries(x.files))if(name!=='main.c')fs.writeFileSync(path.join(dir,'drivers',name),content);
 fs.writeFileSync(main,x.files['main.c']);
 }
 try{
 assert.equal((x.texts.example.match(/\bEA\s*=\s*1/g)||[]).length,c.ea?1:0);
 const r=await cc.build(await p.snapshot(dir),root,cli,()=>{},true);
 assert(r.bytes>0&&cc.checkHex(r.firmware)===r.bytes);
 for(const v of vectors)assert([1,2,128].includes(vec(r.firmware,v)),'missing vector '+v);
 fs.writeFileSync(path.join(dir,'code.hex'),r.firmware);console.log('PASS',id,r.bytes);pass++;
 }catch(e){console.log('FAIL',id,e.message.slice(0,130),String(e.transcript||'').slice(-190));fs.writeFileSync(path.join(dir,'fail.log'),e.stack+'\n'+String(e.transcript));fail++}
 }
 }
 console.log('END',pass,fail);if(fail)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1})
