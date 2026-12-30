'use strict';
// The token binds a read-only preview to its inputs. The caller must still authorize the operation.
const crypto=require('node:crypto'),fs=require('node:fs/promises'),path=require('node:path');
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function fail(){throw Object.assign(Error('计划过期、已使用或输入已变化，请重新预览。'),{code:'PLAN',exit:7});}
function preview(kind,request,detail,prior){
  const expires=prior?.expires??Date.now()+600000;
  const nonce=prior?.nonce??crypto.randomUUID();
  const body=Buffer.from(JSON.stringify({kind,request,expires,nonce})).toString('base64url');
  const planId='op1.'+body+'.'+hash([body,detail]);
  if(planId.length>8192)throw Error('计划参数过长。');
  return {...detail,expires:new Date(expires).toISOString(),planId};
}
function unpack(kind,token){
  if(typeof token!=='string'||token.length>8192||!/^op1\.[\w-]+\.[0-9a-f]{64}$/.test(token))fail();
  let obj;
  try{obj=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());}catch{fail();}
  if(obj?.kind!==kind||!Number.isSafeInteger(obj.expires)||obj.expires<Date.now()||obj.expires>Date.now()+600000||
     !/^[0-9a-f-]{36}$/.test(obj.nonce)||!obj.request||typeof obj.request.target!=='string')fail();
  return obj;
}
async function consume(folder,kind,token,request,detail){
  const prior=unpack(kind,token);
  if(preview(kind,request,detail,prior).planId!==token)fail();
  const file=path.join(folder,hash(token)+'.used');
  try{await fs.writeFile(file,kind,{flag:'wx'});}catch(e){if(e.code==='EEXIST')fail();throw e;}
}
function fields(source,items){
  const observedAt=new Date().toISOString();
  return Object.fromEntries(Object.entries(items).filter(([,r])=>r[0]!=null).map(([key,[value,unit,confidence='reported']])=>
    [key,{value,unit,observedAt,confidence,source}]));
}
module.exports={preview,unpack,consume,fields};
