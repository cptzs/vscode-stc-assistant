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
 const a={target,hz:36000000,ea:false,file:'c'};
 const p1=g.plan(target),sets={};
 for(const unit of g.pwmOptions(p1).units){
   const fasts=p1.a8?[false]:[false,true];
   for(const fast of fasts){
     const rows=g.pwmOptions(p1,unit,fast).rows;
     const make=(mode,extra)=>{const outputs=rows.map(({pins,n},i)=>({pin:pins.at(mode==='last'?-1:0),n,low:i%2===1,permille:[0,1000,250,333,111,789,1,999][i]}));
     sets[unit+'-'+mode]={unit,tab:'pwm',irq:false,fast,center:false,outputs,highHz:144000000,freq:14400,div:10,start:true,kind:'poll',...extra};};
     if(fast)make('fast',{format:'module'});
     else {
       make('sync',{kind:'irq',irq:true,ea:true,format:'module'});
       make('last',{center:!p1.a8,div:0,freq:11500,format:'example',start:false});
       make('snippet',{div:1,freq:25000,format:'snippet'});
     }
   }
 }
 for(const [title,param] of Object.entries(sets)){
 const c={...a,...param},dir=path.join(root,target+'-'+title),main=path.join(dir,'src','main.c');
 fs.mkdirSync(dir);await mod('templates').create(dir,target);
 const x=g.generate(c),id=target+' '+title;
 const calls=c.unit+'_Start(); '+c.unit+'_SetDuty('+c.outputs[0].n+', 250); '+c.unit+'_SetCompare('+c.outputs.at(-1).n+', 0); '+c.unit+'_Stop();';
 const exercise=s=>s.replace('while (1) {}\n}',calls+'\n    while (1) {}\n}');
 x.code=exercise(x.code);x.main=exercise(x.main);x.files['main.c']=exercise(x.files['main.c']);
 const vectors=c.irq?[x.vec]:[];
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