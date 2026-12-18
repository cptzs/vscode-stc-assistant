'use strict';
// MIT, STC Assistant contributors. Original 5 x 7 printable ASCII, one spacer column.
// Each pair of hex digits is one row. The high bit of each 5-bit row is on the left.
const fs = require('node:fs');
const path = require('node:path');
const rows = [
  // Space through slash
  '00000000000000','04040404040004','0a0a0a00000000','0a0a1f0a1f0a0a',
  '040f140e051e04','19190204081313','0c12140c15120d','04040800000000',
  '02040808080402','08040202020408','00040e1f0e0400','0004041f040400',
  '00000000040408','0000001f000000','00000000000c0c','01010204081010',
  // Digits and punctuation
  '0e11131519110e','040c040404040e','0e11010204081f','1e01010601110e',
  '02060a121f0202','1f101e0101110e','0608101e11110e','1f010204080808',
  '0e11110e11110e','0e11110f01020c','000c0c000c0c00','000c0c00040408',
  '01020408040201','00001f001f0000','10080402040810','0e110102040004',
  // @ A through O
  '0e11171517100e','040a11111f1111','1e11111e11111e','0e11101010110e',
  '1c12111111121c','1f10101e10101f','1f10101e101010','0e11101711110f',
  '1111111f111111','0e04040404040e','0702020202120c','11121418141211',
  '1010101010101f','111b1515111111','11191915131311','0e11111111110e',
  // P through underscore
  '1e11111e101010','0e11111115120d','1e11111e141211','0f10100e01011e',
  '1f040404040404','1111111111110e','111111110a0a04','1111111515150a',
  '11110a040a1111','11110a04040404','1f01020408101f','0e08080808080e',
  '10100804020101','0e02020202020e','040a1100000000','0000000000001f',
  // Grave accent, a through o
  '08040200000000','00000e010f110f','1010161911111e','00000e1110110e',
  '01010d1311110f','00000e111f100e','0608091c080808','000f11110f010e',
  '10101619111111','04000c0404040e','0200060202120c','10101214181412',
  '0c04040404040e','00001a15151515','00001619111111','00000e1111110e',
  // p through tilde
  '001e11111e1010','000f11110f0101','00001619101010','00000f100e011e',
  '08081e08080906','0000111111130d','00001111110a04','0000111115150a',
  '0000110a040a11','001111110f010e','00001f0204081f','02040408040402',
  '04040404040404','08040402040408','00000915020000'
];
if (rows.length !== 95 || rows.some(row => !/^(?:[01][0-9a-f]){7}$/.test(row))) {
  throw new Error('Expected 95 printable ASCII glyphs, 7 rows each');
}
const bytes = rows.flatMap(row => {
  const pixels = Buffer.from(row,'hex');
  return [...[4,3,2,1,0].map(x => pixels.reduce((v,p,y) => v | ((p >> x) & 1) << y,0)),0];
});
const out = path.resolve(__dirname,'../插件源码/oled-font.json');
const expected = JSON.stringify(bytes)+'\n';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(out,'utf8') !== expected) throw new Error('Run node tools/make-font.cjs');
} else {
  fs.writeFileSync(out,expected,'utf8');
}
