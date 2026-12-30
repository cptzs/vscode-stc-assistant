'use strict';
const {randomBytes}=require('node:crypto');
const view=require('node:fs').readFileSync(require('node:path').join(__dirname,'generator-view.html'),'utf8');
const blocks={
  '#BASIC#':require('./peripheral-base').toString(),
  '#COMPONENTS#':require('./peripherals').toString(),
  '#FONT#':JSON.stringify(require('./oled-font.json')),
  '#COMPAT#':JSON.stringify(require('./stc-compat')).replace(/</g,'\\u003c'),
  '#GENERATOR#':require('./generator').factory.toString()
};
function html(){
  const nonce=randomBytes(18).toString('hex');
  return view.replace(/#(?:BASIC|COMPONENTS|FONT|COMPAT|GENERATOR|NONCE)#/g,key=>key==='#NONCE#'?nonce:blocks[key]);
}
module.exports={html};
