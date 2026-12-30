const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const ex=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(process.env.SITE18,'swd_core.wasm'))),{}).exports;
const memory=new Uint8Array(ex.memory.buffer),d=ex.dataPtr();
function validate(p){
 const op=p[1],a=p.readUInt32BE(2),n=p[6];
 memory.set(p.subarray(7,7+n),d);
 const cmd={
  128:['Connect',d,1],129:['Disconnect'],131:['ReadStatus'],132:['FreeRun'],133:['StepInto'],134:['Halt'],135:['ReadPc'],
  136:['Read',0,a,n],137:['Read',1,a,n],139:['Read',3,a,n],140:['Read',4,a,n],
  143:['Write',1,a,d,n],145:['Write',3,a,d,n],146:['Write',4,a,d,n],147:['EraseSector',a],148:['SetBreak',a,p[7],0]
 }[op];
 assert(cmd,String(op));
 assert.equal(ex['build'+cmd[0]+'Cmd'](...cmd.slice(1)),0);
 const expect=Buffer.from(memory.slice(ex.outPtr(),ex.outPtr()+64));
 assert.equal(p.toString('hex'),expect.toString('hex'),'frame '+op.toString(16));
 return p;
}
module.exports=file=>fs.readFileSync(file,'utf8').trim().split(/\r?\n/).filter(Boolean).map(x=>validate(Buffer.from(x,'hex')));
