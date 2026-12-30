'use strict';
// The shell owns one view. Each backend owns its workspace state and timers.
function create(ctx,post,visible,owner){
  const entries=new Map();
  let selected,active;
  const byDir=base=>owner?entries.get(owner(base)?.id)?.model:[...entries.values()].find(x=>x.provider.dirs().includes(base))?.model;
  function select(dir,reload){
    const next=byDir(dir);
    if(selected!==next){
      const prev=selected;selected=next;prev?.select(undefined);
    }
    if(selected)selected.select(dir,reload);
    else if(visible())post({type:'overview',project:'',config:null});
  }
  function attach(provider){
    const entry={provider};
    entry.model=provider.overview(data=>{if(selected===entry.model)post(data);},()=>selected===entry.model&&visible());
    entries.set(provider.id,entry);
    if(active)entry.model.operation(active);
    return {dispose(){
      if(!entries.delete(provider.id))return;
      if(selected===entry.model)selected=undefined;
      entry.model.dispose();
    }};
  }
  return {select,attach,
    visibility:()=>selected?selected.visibility():select(),
    operation:op=>{active=op;for(const {model} of entries.values())model.operation(op);},
    record:(dir,...rest)=>byDir(dir)?.record(dir,...rest),
    diagnosis:(dir,...rest)=>byDir(dir)?.diagnosis(dir,...rest),
    action:(...args)=>selected?.action(...args),
    clearFault:()=>selected?.clearFault?.(),
    modelFor:id=>entries.get(id)?.model,
    dispose(){for(const {model} of entries.values())model.dispose();entries.clear();selected=undefined;}
  };
}
module.exports={create};
