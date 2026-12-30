'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),{join}=require('node:path');
const crypto=require('node:crypto'),os=require('node:os');
const arm=require('../stm32-cli'),swd=require('../stm32-swd'),plans=require('../operation-plan');
const part='STM32F103RCT6',fw=require('../stm32-firmware').forPart(part);
const recovery=require('../stm32-recovery'),pub=require('../cli-publish');
async function test(){
  const dir=await fs.mkdtemp(join(os.tmpdir(),'mcu-fw-'));
  const ctx={dir,info:{part,platform:'stm32',profile:'Debug'},ext:{storage:dir,tools:{}},log(){},
    fail:(exit,code,message)=>{throw Object.assign(Error(message),{exit,code});}};
  const uid='0123456789ABCDEF01234567',serial='FAKE123',target=serial+'@'+uid;
  const run=(cmd,args={})=>arm.hardware({...ctx,opts:{cmd,...args}});
  const bin=join(dir,'image.bin'),data=Buffer.alloc(128,0);
  data.writeUInt32LE(0x20001000,0);data.writeUInt32LE(0x08000011,4);
  const artifact='sha256:'+crypto.createHash('sha256').update(part).update('bin').update(data).digest('hex');
  await fs.writeFile(bin,data);
  await arm.invalidate(ctx,ctx.info);
  await fs.writeFile(join(pub.root(ctx),'last.json'),JSON.stringify({generation:'round1',part,profile:'Debug',id:artifact,
    files:{bin},inputs:[],digest:fw.sha(''),limit:258048}));
  const board=Buffer.alloc(fw.SIZE,0xff);
  board[23]=42;board[4096]=33;board[fw.SIZE-1]=5;
  let writes=0,captures=0;
  swd.operate=async(kind,c,o)=>{
    assert.equal(c.serial,serial);
    if(kind==='capture'){
      captures++;
      const address=o.address??fw.BASE,start=address-fw.BASE;
      return {snapshot:{part,uid,serial,address,data:Buffer.from(board.subarray(start,start+(o.length??fw.SIZE)))},
        hardware:{kb:256,uid,chipId:0x414}};
    }
    assert.equal(kind,'restore');assert.equal(o.expectedUid,uid);assert(o.snapshot.data.equals(board));
    const backup=await o.archive.save('restore',o.snapshot);
    const diff=fw.diff(board,o.spans);
    assert.deepEqual(diff.pages,[0,4096]);
    assert.equal(o.after,'halt');
    diff.next.copy(board);writes++;
    return {backup};
  };
  const params=await run('params read',{target:serial});
  assert.equal(params.target,target);assert.equal(params.fields.flashKiB.value,256);
  const {backupId:backup}=await run('firmware backup',{target});
  const file=join(dir,'restore.hex');
  await run('firmware export',{backup,out:file,approval:'EXPORT'});
  assert(fw.diff(board,fw.parseHex(await fs.readFile(file,'utf8'))).bytes===0);
  await assert.rejects(run('firmware export',{backup,out:file,approval:'EXPORT'}));
  board[23]=4;board[4096]=6;board[fw.SIZE-1]=7;
  const {backupId:baseline}=await run('firmware backup',{target});
  assert.equal((await run('firmware list')).backups.length,2);
  assert.equal((await run('firmware compare',{target,backup})).bytes,3);
  const args={target,artifact,backup,baseline,after:'halt'},op='firmware restore-plan';
  const count=captures;
  await assert.rejects(run(op,args),{code:'RESTORE_GUARD'});
  const range='0x08000017..0x08001000';
  await assert.rejects(run(op,{...args,range,protect:'0x08000000..0x08000001'}),{code:'RESTORE_GUARD'});
  await assert.rejects(run(op,{...args,range,target:serial+'@'+uid.replace('01','02')}),{code:'RESTORE_GUARD'});
  const preview=()=>run(op,{...args,range});
  const plan=await preview();
  assert.equal(plan.pages.length,2);assert.equal(plan.bytes,2);
  assert.equal(captures,count);
  assert.throws(()=>plans.unpack('params',plan.planId));
  const apply=(p,approval='RESTORE')=>run('firmware restore',{plan:p.planId,approval});
  await assert.rejects(apply(plan,'WRITE'),{code:'APPROVAL'});
  board[32]=0;
  await assert.rejects(apply(plan),{code:'STALE'});
  board[32]=255;
  await assert.rejects(apply(plan),{code:'PLAN'});
  assert.equal(writes,0);
  const fresh=await preview(),r=await apply(fresh);
  assert(r.verified&&r.backupId&&r.targetState==='halted');
  assert.equal(writes,1);assert.equal(board[23],42);assert.equal(board[4096],33);
  assert.equal(board[fw.SIZE-1],7);
  await assert.rejects(apply(fresh),{code:'PLAN'});
  assert.throws(()=>recovery.parseRange(fw,'0x08000000..0x08040000'));
  const script=swd.script(swd.settings({}),{serial,vid:'ABCD',pid:'1234'},'restore',0,0,false,0,0,{uid,part,pages:[0],after:'halt'});
  assert.match(script,/UID_CHANGED[\s\S]*FLASH_CHANGED[\s\S]*flash write_image erase[\s\S]*verify_image expected[\s\S]*dump_image restored.*\nreset halt/);
  assert.doesNotMatch(script,/mass_erase|reset run|unlock/);
  console.log('PASS simulated STM32 backup, compare, restore, dual identity checks, protected pages, drift and replay');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
