'use strict';
const v=require('vscode'),path=require('node:path');
const p=require('./stm32-project'),arm=require('./stm32'),tree=require('./stm-tree');
const titles={stm32Stack:"调整主栈并编译",stm32Target:'更新目标器件',debug:'STM32 源码调试',stm32Probe:'检测 SWD 目标',stm32Reset:'复位运行',stm32Firmware:'固件管理'};
function create(ctx,core){
  const ui=core.ui.scope({titles,debugEnd:"调试结束，已释放 SWD 探针"});
  const {output}=core,backend=arm.attach(ctx,output),hw=backend.hardware;
  const provider={id:'stm32',metadata:p.read,hardware:hw,
    dirs:backend.dirs,root:dir=>tree.root(dir,p.metadata),children:node=>node.stmFolder?tree.children(node):[],
    scan:backend.scan,
    isEditor:uri=>/\.(c|h|cpp|hpp|s)$/i.test(uri.fsPath),canDebug:async()=>true,
    describe:async dir=>({name:path.basename(dir),target:await p.metadata(dir).then(m=>m.part,()=>'配置异常'),port:'SWD'}),
    toolbar:(_,dir)=>({actions:dir?['check','build','downloadMode','flash','manage','debug']:[],downloadLabel:'下载调试',
      status:'STM 开发组件',tips:{resources:'设置 STM32 编译工具与固件包路径',manage:'设置主栈与 STM32 目标器件',
        downloadMode:'配置 CMSIS-DAP 或 ST-LINK/V2、检测 SWD 目标、复位与烧录',debug:'Arm GDB 源码调试 · F5'}}),
    port:dir=>({label:'SWD '+hw.get(dir).khz+' kHz',tip:'配置下载与调试'}),
    run(name,dir){
      if(name==='newProject'||name==='import')return arm.wizard(name==='import',output,ui,ctx);
      if(name==='manage')return backend.manage(dir,ui);
      if(name==='downloadMode')return require('./stm32-panel').open(ctx,dir,hw,ui);
      const kind={flash:'flash',debug:'debug',stm32Probe:'probe',stm32Reset:'reset'}[name];
      if(kind)return ui.run(name,dir,step=>hw.run(dir,step,kind));
      if(name==='build'||name==='check')return ui.run(name,dir,step=>backend.build(dir,step,name==='check'));
      throw Error('不支持此 STM32 操作。');
    }
  };
  return provider;
}
module.exports={create};
