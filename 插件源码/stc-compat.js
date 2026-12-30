'use strict';
// Shared by project creation, code generation and the opt-in conversion planner.
// This file is written into the project so a real build never depends on editor settings.
const file='stc_compat.h';
// Keep the older wrappers available for modules outside the conversion plan.
const header = `#ifndef MCU_STC_COMPAT_H
#define MCU_STC_COMPAT_H

/* STC C 兼容声明。中断向量和寄存器组由 STC 编译器处理。 */
#ifdef __INTELLISENSE__
#include <stdint.h>
#define INTERRUPT(vector)
#define USING(bank)
#define SBIT(pin, port, pos)            extern volatile uint8_t pin
#define SBIT_ADDR(pin, addr)            extern volatile uint8_t pin
#define AT(addr)
#define STC_ISR(fn, vector)             void fn(void)
#define STC_ISR_USING(fn, vector, bank) void fn(void)
#define STC_SBIT(pin, port, pos)        extern volatile uint8_t pin
#define STC_SBIT_ADDR(pin, addr)        extern volatile uint8_t pin
#define STC_USING(bank)
#define STC_AT(addr)
#else
#define INTERRUPT(vector)               interrupt vector
#define USING(bank)                     using bank
#define SBIT(pin, port, pos)            sbit pin = port ^ pos
#define SBIT_ADDR(pin, addr)            sbit pin = addr
#define AT(addr)                        _at_ addr
#define STC_ISR(fn, vector)             void fn(void) interrupt vector
#define STC_ISR_USING(fn, vector, bank) void fn(void) interrupt vector using bank
#define STC_SBIT(pin, port, pos)        sbit pin = port ^ pos
#define STC_SBIT_ADDR(pin, addr)        sbit pin = addr
#define STC_USING(bank)                 using bank
#define STC_AT(addr)                    _at_ addr
#endif

#endif
`;

// Match old generated headers exactly (apart from BOM and newline convention).
// Only lines added in the respective release are removed for comparison.
const header48=header.replace(/^#define (?:SBIT(?:_ADDR)?|AT)\(.*\n/gm,'');
const header47=header48.replace(/^#define USING\(bank\).*\n/gm,'');
const previousHeader=header47.replace(/^#define INTERRUPT\(vector\).*\n/gm,'');
function headerVersion(text){
  const body=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
  return body===header?49:body===header48?48:body===header47?47:body===previousHeader?46:null;
}

// Shared only with the language service. Never pass emulated types or
// storage classes to the real compiler or define __INTELLISENSE__ for it.
const keywords=['bit=unsigned char','sbit=volatile unsigned char',
  'sfr=volatile unsigned char','sfr16=volatile unsigned short','sfr32=volatile unsigned long',
  'data=','bdata=','idata=','pdata=','xdata=','edata=','code=const','near=','far=',
  'hdata=','huge=','small=','compact=','large=','reentrant='];
function editorDefines(chip){
  const isa=chip.edata?'C251':'C51';
  return ['__'+isa+'__=1','__VSCODE_'+isa+'__=1',...keywords,...keywords.map(s=>'__'+s)];
}
module.exports={file,header,previousHeader,header47,header48,headerVersion,editorDefines};
