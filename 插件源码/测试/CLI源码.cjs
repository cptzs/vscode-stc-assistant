'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),{join}=require('node:path');
const cli=require('../mcu-cli'),edit=require('../source-cli'),router=require('../project-cli'),source=require('../source-service');
const fail=(exit,code,message)=>{throw Object.assign(Error(message),{exit,code});};
async function test(){
  const root=await fs.realpath(await fs.mkdtemp(join(os.tmpdir(),'mcu-code-')));
  const ext={storage:join(root,'store'),tools:{}},input=join(root,'changes.json');
  for(const [part,file] of [['STC8A8K64D4','main.c'],['STC32G12K128','main.c'],['STM32F103RCT6','Core/Src/main.c']]){
    const service=part.startsWith('STC')?require('../stc-cli'):require('../stm-cli'),dir=join(root,part);
    const argsPack=part.startsWith('STM32')?['--pack',await require('./STM32固件样本.cjs')(root)]:[];
    const opts=cli.parse(['project','init','--project',dir,'--part',part,...argsPack]);
    const ctx={dir,opts,ext,fail};
    opts.apply=(await router.execute(ctx,service,true)).planId;
    await router.execute(ctx,service,true);
    const full=join(dir,file),text='\ufeff/* USER CODE BEGIN 0 */\r\nvoid tick(void){}\r\nvoid main(void){tick();} // tick\r\n/* USER CODE END 0 */\r\n';
    await fs.writeFile(full,text);
    const exec=async(...args)=>edit.execute({...ctx,info:await service.info(dir),opts:cli.parse(['source',...args])},service);
    const r=await exec('read','--file',file,'--line','2','--count','1');
    assert.equal(r.encoding,'utf8-bom');assert.equal(r.text,'void tick(void){}\r\n');
    const refs=await exec('references','--symbol','tick','--file',file);
    assert.equal(refs.matches.length,2);assert.equal(refs.matches[1].owner,'main');
    assert.equal((await exec('symbols','--query','tick','--file',file)).matches[0].role,'definition');
    const args=['--file',file,'--base',r.hash,'--input',input];
    const change=(line,column=17)=>({start:{line,column},end:{line,column},text:'/* OK */\n'});
    const write=(...edits)=>fs.writeFile(input,JSON.stringify({edits}));
    await write(change(1,1));await assert.rejects(exec('diff',...args),{code:'GENERATED'});
    await write(change(2),change(2));await assert.rejects(exec('edit',...args),/重叠/);
    await write(change(2));
    const plan=await exec('diff',...args);
    assert.equal(await fs.readFile(full,'utf8'),text);
    const doc={fileName:full,isDirty:true,uri:{scheme:'file'}},context={subscriptions:[]};
    let onSave;
    require('../document-observer').attach(context,{textDocuments:[doc],onDidSaveTextDocument(fn){onSave=fn;}});
    try{
      assert((await exec('read','--file',file)).dirty);
      onSave(doc);
      assert(!(await exec('read','--file',file)).dirty);
    }finally{context.subscriptions.forEach(x=>x.dispose());}
    const release=await require('../document-guard').claim(full);
    try{assert((await exec('read','--file',file)).dirty);await assert.rejects(exec('edit',...args),{code:'DIRTY'});}
    finally{release();}
    await assert.rejects(exec('edit',...args,'--apply','bad'),{code:'STALE'});
    const applied=await exec('edit',...args,'--apply',plan.planId);
    assert(applied.applied);
    assert.equal(await fs.readFile(full,'utf8'),text.replace('{}','{/* OK */\r\n}'));
    await assert.rejects(exec('edit',...args,'--apply',plan.planId),{code:'STALE'});
    await assert.rejects(exec('read','--file','../main.c'));
    if(part.startsWith('STC')){
      const config={hz:24000000,delay:{value:1,unit:'ms',factor:1}};
      await fs.writeFile(input,JSON.stringify(config));
      const out=await exec('generate','--peripheral','delay','--style','module','--input',input);
      const gui=require('../peripherals')(require('../peripheral-base'),require('../oled-font.json'),require('../generator'));
      assert.equal(out.code,gui.generate({...config,target:part,tab:'delay',format:'module',file:'c'}).code);
      assert.equal(Object.keys(out.files).length,2);
      const timer={id:0,mode:'auto16',clock:0,ps:0,unit:'ms',value:1,irq:true,start:true,split:true,out:false};
      for(const style of ['snippet','module','example'])for(const legacy of [false,true]){
        const params={hz:24000000,timer,...(legacy?{compat:false}:{})};
        await fs.writeFile(input,JSON.stringify(params));
        const generated=await exec('generate','--peripheral','timer','--style',style,'--input',input);
        const preview=gui.generate({...params,target:part,tab:'timer',format:style,file:'c'});
        assert.equal(generated.code,preview.code);
        assert.deepEqual(generated.headers,preview.headers);
        assert.equal(generated.headers.includes('stc_compat.h'),!legacy);
        assert.match(generated.code,legacy?/^void Timer0_Isr\(void\) interrupt 1$/m:/^void Timer0_Isr\(void\) INTERRUPT\(1\)$/m);
        assert.equal(generated.code.includes('#include "stc_compat.h"'),!legacy&&style!=='snippet');
        assert.equal(generated.files?.['stc_compat.h'],!legacy&&style==='module'?require('../stc-compat').header:undefined);
      }
      await fs.writeFile(input,JSON.stringify({hz:24000000,timer,compat:'no'}));
      await assert.rejects(exec('generate','--peripheral','timer','--style','snippet','--input',input),/兼容宏/);
    }
  }
  assert.throws(()=>source.fileName({files:[]},'bad.h'));
  console.log('PASS source index, UTF-8 BOM, CRLF, managed zones, stale/dirty/overlap, GUI generation parity, three targets');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
