'use strict';
if(require.main===module&&process.send)require('./debug-runtime').run({
  onMessage:fn=>process.on('message',fn),
  onDisconnect:fn=>process.once('disconnect',fn),
  send:message=>{if(process.connected)process.send(message,()=>{});}
},require('./stc-debug-device'));
