'use strict';
// Run in an x86 MSVC developer PowerShell using Node 24. No external modules.
// Only the temporary, simulated executable is reachable from this test.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..','..'),read=n=>fs.readFileSync(path.join(root,n),'utf8').replace(/\r\n/g,'\n');
const dist=require(path.join(root,'distribution'));
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'stc-hid-lab-'));
process.chdir(scratch);
fs.mkdirSync('sim');fs.mkdirSync('output');
const raw=read('Link1D.cpp');
const selected=(a,b)=>{
 const i=raw.indexOf(a),j=raw.indexOf(b,i);
 if(i<0||j<0)throw Error('Source changed, review test harness before building');
 return raw.slice(i,j);
};
const core=selected('struct Profile {',' void transfer(')+fs.readFileSync(path.join(__dirname,'transport.inc'),'utf8')+selected(' std::vector<BYTE> tx(','int wmain(');
const main=selected('int wmain(','        auto path=findLink();');
const end=raw.slice(raw.lastIndexOf('    }catch(const std::runtime_error &e)'));
const sim=raw.slice(0,raw.indexOf('struct File {'))+
 '#include <fstream>\nvoid require(bool ok,const char* why){ if(!ok) throw std::runtime_error(why); }\n'+core+main+
 '        require(prog||debug,"sim-only");\n'+
 '        puts("{\\"event\\":\\"link\\",\\"id\\":\\"34BF:1005\\",\\"input\\":65,\\"output\\":65}");\n'+
 '        constexpr int speeds[]={1000,600,300,100};\n'+
 '        Link tool(nullptr);tool.session(speeds[index],static_cast<BYTE>(index),prog,*selected);\n        return 0;\n'+end;
assert(!/findLink|CreateFileW|ReadFile\(|WriteFile\(|HidD_|SetupDi/.test(sim));
fs.writeFileSync('fixture.cpp',sim.replace('Sleep(80);','Sleep(1);').replace('Sleep(25);','Sleep(1);'));
execFileSync('cl.exe',['/nologo','/W4','/WX','/MT','/utf-8','/O2','/std:c++17','/EHsc','/Fe:sim\\Link1D.exe','fixture.cpp','/link','/INCREMENTAL:NO'],{stdio:'inherit'});
const hash=dist.sha(fs.readFileSync('sim/Link1D.exe'));
assert.notEqual(hash,require(path.join(root,'link')).expected);
for(const f of ['compiler.js','source-map.js','distribution.js','flash.js','hardware.js','chips.json','layout.js','project.js','swd.js','link.js']){
 const content=read(f);
 fs.writeFileSync(path.join('sim',f),f==='link.js'?content.replace(/const expected='[0-9a-f]{64}'/,"const expected='"+hash+"'"):content);
}
for(const f of ['oracle.cjs','simulate.cjs'])fs.copyFileSync(path.join(__dirname,f),f);
process.env.PLUGIN_UNDER_TEST=root;
process.env.SITE18=path.join(root,'offline','site');
(async()=>{
 const bytes=fs.readFileSync(path.join(root,'offline',dist.nameFor(dist.pinned.version)));
 const entry=await dist.deploy(scratch,dist.readArchive(bytes,dist.pinned.version));
 for(const t of ['STC32G12K128','STC32G144K246']){
   const src=path.join(root,'..','Link1D调试',t,'main.c');
   fs.copyFileSync(src,t+'.c');
   const at=t==='STC32G12K128'?'0xfe4000':'0xfc8000';
   fs.writeFileSync('bank.c','const unsigned char table[4] _at_ '+at+' = {7,8,9,10}; volatile unsigned char i; void main(void){for(;;){ i=table[i&3]; }}\n');
   for(const [source,hex] of [[t+'.c',t+'.hex'],['bank.c',t+'.bank.hex']]){
     await dist.execute(entry,scratch,scratch,[source,'output/'+hex,'--target',t,'--verbose']);
     fs.copyFileSync('output/'+hex,hex);
   }
 }
 console.log('Fixture in '+scratch);
 require(path.join(scratch,'simulate.cjs'));
})().catch(e=>{console.error(e.message,e.transcript||'');process.exitCode=1;});
