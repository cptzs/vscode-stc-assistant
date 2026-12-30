'use strict';
const archive=require('../program-archive'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const layout=require('../layout'),flash=require('../flash'),swd=require('../swd');
async function run(){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'mcu-arch-'));
  for(const part of ['STC32F12K54','STC32G12K128','STC32G144K246']){
    const p=layout.profile(part);
    const {begin:address,end}=layout.bounds(part,p.low?p.step:0);
    const relative=!p.low,target='unit-test',length=end-address;
    let data=Buffer.alloc(length,0xc1),writes=0,reads=0;
    data[0]=0x82;
    const adapter={relative,current:async()=>1,bind:()=>({address,length,identity:'fake',after:['run'],
      read:async()=>{reads++;return Buffer.from(data);},restore:async(image,last)=>{
        assert(last.equals(data));data=Buffer.from(image);writes++;
      }})};
    const request=(cmd,opts)=>archive.execute({info:{part},ext:{storage:root},opts:{cmd:'firmware '+cmd,...opts}},adapter);
    await assert.rejects(request('backup',{target}),{exit:7});assert.equal(reads,0);
    const save=()=>request('backup',{target,approval:'RESET'});
    const backup=(await save()).backupId;
    const out=path.join(root,part+'.hex');
    await request('export',{backup,out,approval:'EXPORT'});
    {
      const hex=await fs.readFile(out,'utf8'),c={...flash.defaults(part),method:'swd'};
      const im=layout.image(hex,c);assert.equal(im.bytes,length);
      assert.equal(im.pages.length,length/layout.unit);
      assert.equal(im.pages[0][0],layout.base);
      const info={id:p.id,uid:p.id.toLowerCase()+'0123456789',khz:c.swdKHz,partition:p.low?0:p.rom/p.partitionUnit,limit:p.rom-(p.low?p.step:0),
        edata:p.edata,timing:1,begin:address,end};
      const open=swd.open;
      let opened=0,put=0;
      swd.open=async()=>{
        opened++;
        return {info,read:async k=>data.subarray(k-address,k-address+layout.unit),put:async()=>{put++;},end:async()=>{}};
      };
      try{
        const baseline=Buffer.from(data);baseline[length-1]^=1;
        const transfer=()=>swd.program(c,hex,()=>{},()=>{},0,{...info,baseline,begin:address});
        if(part==='STC32G12K128'){
          await assert.rejects(transfer(),/G12K128.*暂停/);
          assert.equal(opened,0);
        }else{
          await assert.rejects(transfer(),/基线/);
          assert.equal(opened,1);
        }
        assert.equal(put,0);
      }finally{swd.open=open;}
    }
    data[5]^=1;
    const baseline=(await save()).backupId;
    assert.equal((await request('list',{})).backups.length,2);
    const plan=()=>request('restore-plan',{target,backup,baseline,artifact:'build',after:'run'});
    const apply=async p=>request('restore',{approval:'RESTORE',plan:p.planId});
    const stale=await plan();data[6]^=1;
    await assert.rejects(apply(stale),{code:'STALE'});assert.equal(writes,0);data[6]^=1;
    const fresh=await plan();
    assert.equal((await apply(fresh)).verified,true);assert.equal(writes,1);
    await assert.rejects(apply(fresh),{code:'PLAN'});
    assert((await request('compare',{target,backup,approval:'RESET'})).identical);
    await fs.appendFile(path.join(archive.store(root,part).dir,backup+'.mcurom'),'!');
    await assert.rejects(request('compare',{target,backup,approval:'RESET'}),/改变/);
  }
  console.log('PASS three Link1D program regions, HEX roundtrip, stale baseline before erase, hash guards and simulated restore');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
