'use strict';
// Only the routing prefix is stable. A ticket is never a session credential.
const {randomBytes}=require('node:crypto');
const valid=value=>typeof value==='string'&&/^[0-9a-f]{40}$/.test(value);
const issue=id=>id.slice(0,16)+randomBytes(12).toString('hex');
function reject(code,message,exit=6){throw Object.assign(Error(message),{exit,code});}
function control(initial,owner='cli',now=Date.now){
  let session=initial,pending,previous;
  function current(){
    if(pending&&now()>=pending.deadline)pending=undefined;
    return pending;
  }
  function view(){
    const p=current();
    return {owner,transfer:p?{to:p.to,expires:new Date(p.deadline).toISOString()}:null};
  }
  function check(o){
    if(o.cmd==='debug accept'){
      if(!valid(o.ticket)||o.ticket!==current()?.ticket||o.to!==pending.to)
        reject('TICKET','移交凭据无效、已领取或过期。');
    }else{
      if(previous&&o.session===previous)reject('TRANSFERRED','控制权已移交。');
      if(o.session!==session)reject('SESSION','会话已移交或凭据无效。');
      if(current()&&!['debug status','debug revoke'].includes(o.cmd))reject('PENDING','已冻结调试控制，请等待领取或撤销移交。');
    }
  }
  async function change(o,controller,busy,connected){
    check(o);
    if(o.cmd==='debug revoke'){
      const revoked=!!current();pending=undefined;
      return {revoked,...view()};
    }
    if(o.approval!=='HANDOFF')reject('APPROVAL','移交调试控制需明确授权 HANDOFF。',7);
    if(busy()||!controller.rotate)reject('BUSY','请先结束调试任务、等待或跟踪采集。');
    const status=await controller.status();
    check(o);
    if(!connected()||busy())reject('BUSY','连接已关闭或仍有任务。');
    if(status.targetState!=='halted'||!status.stopId||status.stopId!==(o.cmd==='debug offer'?o.stop:pending.stop))
      reject('STALE_STOP','移交时目标必须保持在同一暂停现场。');
    if(o.cmd==='debug offer'){
      const to=owner==='cli'?'gui':'cli';
      if(o.to!==to)reject('OWNER','只能移交给另一端。');
      pending={ticket:issue(session),deadline:now()+60000,stop:status.stopId,to};
      return {ticket:pending.ticket,...view().transfer};
    }
    const next=issue(session),stopId=controller.rotate(next);
    previous=session;session=next;owner=pending.to;pending=undefined;
    return {...status,session,stopId,...view()};
  }
  return {check,view,change};
}
module.exports={control,valid,reject};
