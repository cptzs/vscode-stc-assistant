'use strict';

// One list for code generation, the monitor, and port validation.
const rates=Object.freeze([
  4800,9600,19200,38400,57600,115200,230400,460800,921600
]);
function options(selected){
  return rates.map(n=>'<option value="'+n+'"'+(n===selected?' selected':'')+'>'+n+'</option>').join('');
}
module.exports={
  rates,
  generator:options(230400),
  monitor:options(115200)
};
