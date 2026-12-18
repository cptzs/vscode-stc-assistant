'use strict';
const path=require('node:path');
const {execFile}=require('node:child_process');
const key='HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM';

// The Windows serial map contains names, not verified device identities.
// Never use this list to authorize ISP programming, handshake, target detection or USB enumeration.
function parseSerialMap(text){
  const map=new Map();
  for(const row of text.split(/\r?\n/)){
    const m=/^\s*(.+?)\s+REG_SZ\s+(COM[1-9]\d{0,3})\s*$/i.exec(row);
    if(!m)continue;
    const port=m[2].toUpperCase(),bluetooth=/\\BthModem\d*$/i.test(m[1]);
    const type=bluetooth?'蓝牙串口':'系统串口';
    map.set(port,{port,name:'Windows',type,bluetooth,usb:'',systemOnly:true});
  }
  return [...map.values()].sort((a,b)=>Number(a.bluetooth)-Number(b.bluetooth)||+a.port.slice(3)-Number(b.port.slice(3)));
}
function list(){
  return new Promise((resolve,reject)=>{
    const exe=path.win32.join(process.env.SystemRoot||'C:\\Windows','System32','reg.exe');
    execFile(exe,['query',key],{windowsHide:true,shell:false,timeout:3500,maxBuffer:262144,encoding:'latin1'},(e,text)=>{
      if(e)return reject(e);
      resolve(parseSerialMap(text));
    });
  });
}
module.exports={list,parseSerialMap};
