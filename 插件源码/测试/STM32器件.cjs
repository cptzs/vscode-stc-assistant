'use strict';
// No hardware I/O. --compile also needs STM32CubeF1, Arm GCC, CMake and Ninja.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os');
const {join}=require('node:path'),p=require('../stm32-project'),b=require('../stm32-build');
const devices=p.devices,swd=require('../stm32-swd'),firmware=require('../stm32-firmware');
const probe={serial:'LAB',vid:'0D28',pid:'0204'};
const dev=s=>devices.get('STM32F103'+s);
const trials=['C4T6','C6T6','C8T6','CBT6','RCT6','RDT6','RET6','RFT6','RGT6'];
(async()=>{
  const root=await fs.mkdtemp(join(os.tmpdir(),'STM32 器件 '));
  assert.equal(new Set(devices.list.map(x=>x.ref)).size,49);
  const c8=dev('C8T6'),cb=dev('CBT6');
  assert.equal(c8.macro,cb.macro);assert.equal(c8.flashSize*2,cb.flashSize);
  assert.equal(dev('C6T6').id,0x412);assert.equal(c8.id,0x410);
  assert.equal(dev('RCT6').id,0x414);assert.deepEqual(dev('RFT6').banks,[512,256]);
  for(const name of ['CET6','C8Hx','RCT','CBT1','C8T6/..',''])assert.throws(()=>dev(name));
  const resolve=(fields,d)=>devices.resolveIoc(new Map(Object.entries(fields)),d);
  const group={'Mcu.Name':'STM32F103C(8-B)Tx'};
  assert.deepEqual(resolve(group).choices.map(d=>d.ref),[c8.ref,cb.ref]);
  assert.equal(resolve(group,cb.part).device.part,cb.part);
  assert.throws(()=>resolve(group,dev('RCT6').part));
  assert.throws(()=>resolve({...group,'Mcu.Package':'LQFP64'}));
  assert.throws(()=>resolve({'Mcu.CPN':c8.part,'Mcu.UserName':cb.ref}));
  assert.equal(resolve({'Mcu.UserName':c8.ref}).device.part,c8.ref);
  for(const d of devices.list){
    const fw=firmware.forPart(d.part),cfg=swd.settings({serial:probe.serial,erase:'full'});
    const {result}=require('../stm32-template').files(false,d);
    assert(result[d.linker].includes('LENGTH = '+d.flashKiB+'K'));
    assert(result[d.linker].includes('LENGTH = '+d.ramKiB+'K'));
    assert(result['CMakeLists.txt'].includes(d.macro)&&result['CMakeLists.txt'].includes(d.startup));
    const image=Buffer.alloc(64);image.writeUInt32LE(d.ramEnd);image.writeUInt32LE(d.flashBase+17,4);
    swd.validate(image,d.part);
    image.writeUInt32LE(d.ramEnd+4);assert.throws(()=>swd.validate(image,d.part));
    const script=(kind,job={},size=64)=>swd.script(cfg,probe,kind,size,0,true,0,0,{part:d.part,...job});
    const flash=script('flash');
    assert(flash.includes('$kb != '+d.flashKiB)&&flash.includes('!= 0x'+d.id.toString(16)));
    assert.equal(flash.includes('mass_erase 1'),d.banks.length===2);
    assert(flash.indexOf('TARGET_MISMATCH')<flash.indexOf('mass_erase'));
    assert.throws(()=>script('flash',{},fw.SIZE+1));
    assert.equal(fw.range().length,d.flashSize);assert.throws(()=>fw.range(d.flashEnd,1));
    const spans=fw.parseHex(fw.intel(d.flashEnd-1,Buffer.of(42)));
    const delta=fw.diff(Buffer.alloc(fw.SIZE),spans);
    assert.deepEqual(delta.pages,[fw.SIZE-fw.PAGE]);
    const restore=script('restore',{uid:'1'.repeat(24),pages:delta.pages});
    assert(restore.includes('dump_image restored.bin 0x08000000 '+fw.SIZE));
    assert.throws(()=>script('restore',{uid:'1'.repeat(24),pages:[fw.SIZE]}));
  }
  const archive=firmware.forPart(c8.part).store(root);
  const saved=await archive.save('manual',{uid:'1'.repeat(24),address:c8.flashBase,data:Buffer.of(7)});
  assert.equal((await archive.load(saved.id)).meta.part,c8.part);
  await assert.rejects(firmware.forPart(cb.part).store(root).load(saved.id));
  console.log('PASS F103 49 devices, grouped IOC, vectors, page limits, XL banks, UID backups');
  const stack=require('../stm32-stack'),templates=require('../stm32-template');
  const rc=dev('RCT6'),ldText=templates.files(false,rc).result[rc.linker];
  assert.equal(stack.read(ldText,rc).size,1024);
  const legacy=ldText.replace('_Min_Stack_Size = 1024;\n','').replace('    . += 512;\n    . += _Min_Stack_Size;','    . += 512 + 1024;');
  assert.equal(stack.read(legacy,rc).size,1024);
  assert.equal(stack.templateValue(stack.read(legacy,rc).replace(2048),ldText),2048);
  assert.equal(stack.read(legacy.replace('512 + 1024','512 + 2048'),rc),undefined);
  const cube='/* _Min_Stack_Size = 3; */\r\n_Min_Stack_Size = 0x400; /* stack */\r\n. += _Min_Stack_Size;';
  assert.equal(stack.parse(cube).replace(4096),cube.replace('0x400','0x1000'));
  assert.equal(stack.parse(cube+ '\n'+cube),undefined);
  for(const size of [0,1,-8,7,1023,8192,NaN,'4096'])assert.throws(()=>stack.valid(size,8192));
  console.log('PASS adjustable main stack, legacy template, CubeMX, alignment, ambiguous scripts');
  if(!process.argv.includes('--compile'))return;
  console.log(root);
  for(const suffix of trials){
    const d=dev(suffix),dir=join(root,suffix);
    await fs.mkdir(dir);await p.create(dir,'hal',undefined,d.part);
    const result=await b.build(dir,{events:true,onConfigured:require('../stm-editor-config').intelligence});
    assert.equal(result.flashLimit,d.flashSize,'linker layout '+suffix);
    assert.equal(result.target,d.part);assert.deepEqual(result.memory.rows.map(x=>x.limit),[d.flashSize,d.ramSize]);
    const database=await p.text(result.database);
    assert(database.includes(d.macro));
    assert(database.includes('EventRecorder.c')&&database.includes('MCU_EVENT_RECORDER=1'),'Event Recorder sources missing');
    assert((await fs.readFile(result.elf)).includes(Buffer.from('EventRecorderInfo')),'EventRecorderInfo missing in ELF');
    assert((await p.text(join(dir,'.vscode','c_cpp_properties.json'))).includes(d.macro));
    const bin=await fs.readFile(result.bin);
    swd.validate(bin,d.part);assert.equal(bin.readUInt32LE(),d.ramEnd);
    assert.equal(firmware.forPart(d.part).parseHex(await p.text(result.hex))[0].address,d.flashBase);
    if(suffix==='C8T6'){
      const ld=join(dir,d.linker),good=await p.text(ld);
      await fs.writeFile(ld,good.replace('64K','128K'));
      await assert.rejects(b.configure(dir),/超出/);await fs.writeFile(ld,good);
    }
    if(suffix==='RCT6'){
      const config=await b.configure(dir);
      const apply=async bytes=>stack.apply(dir,await stack.snapshot(dir,config.script,d),config,bytes,
        verifyLink=>b.build(dir,{verifyLink}));
      const initialRam=(await b.build(dir,{onConfigured:require('../stm-editor-config').intelligence})).memory.rows[1].used;
      assert.equal((await apply(4096)).memory.rows[1].used,initialRam+3072);
      const prior=await fs.readFile(config.script);
      await assert.rejects(apply(d.ramSize-8));
      assert.deepEqual(await fs.readFile(config.script),prior);
      assert.equal((await apply(1024)).memory.rows[1].used,initialRam);
      console.log('PASS stack size, ARM ELF, overflow rollback');
      const switchTo=async from=>{const current=await p.read(dir);await p.retarget(dir,current.part,from.part,undefined,()=>b.configure(dir));};
      const main=join(dir,'Core/Src/main.c');
      await fs.appendFile(main,'\n/* user content */\n');
      const keep=await p.text(main),old=await p.text(join(dir,'CMakeLists.txt'));
      await assert.rejects(p.retarget(dir,d.part,c8.part,undefined,()=>{throw Error('rollback');}),/rollback/);
      assert.equal((await p.read(dir)).part,d.part);assert.equal(await p.text(join(dir,'CMakeLists.txt')),old);
      for(const dest of [c8,cb,dev('C6T6'),d]){
        await switchTo(dest);
        const built=await b.build(dir,{onConfigured:require('../stm-editor-config').intelligence});
        assert.equal(built.target,dest.part);assert.equal(built.flashLimit,dest.flashSize);
        assert.equal(await p.text(main),keep);
        assert.equal((await fs.readFile(built.bin)).readUInt32LE(),dest.ramEnd);
      }
      assert.equal(await p.text(join(dir,'CMakeLists.txt')),old);
      console.log('PASS RCT6 > C8 > CB > C6 > RCT6, source preservation, rollback');
    }
    console.log('PASS HAL + Event Recorder',d.part,bin.length,'B',d.macro);
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
