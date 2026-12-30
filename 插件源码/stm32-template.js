'use strict';
// ST's CMSIS startup and system files are copied from a locally installed F1 pack.
const linker=d=>`ENTRY(Reset_Handler)
MEMORY
{
  FLASH (rx) : ORIGIN = 0x08000000, LENGTH = ${d.flashKiB}K
  RAM (xrw)  : ORIGIN = 0x20000000, LENGTH = ${d.ramKiB}K
}
_Min_Stack_Size = 1024;
_estack = ORIGIN(RAM) + LENGTH(RAM);
SECTIONS
{
  .isr_vector : { KEEP(*(.isr_vector)) } >FLASH
  .text : {
    *(.text .text.*) *(.rodata .rodata.*)
    KEEP(*(.init)) KEEP(*(.fini))
  } >FLASH
  .ARM.extab : { *(.ARM.extab*) } >FLASH
  .ARM.exidx : { __exidx_start = .; *(.ARM.exidx*) __exidx_end = .; } >FLASH
  .preinit_array (READONLY) : {
    PROVIDE_HIDDEN(__preinit_array_start = .);
    KEEP(*(.preinit_array*))
    PROVIDE_HIDDEN(__preinit_array_end = .);
  } >FLASH
  .init_array (READONLY) : {
    PROVIDE_HIDDEN(__init_array_start = .);
    KEEP(*(SORT(.init_array.*))) KEEP(*(.init_array))
    PROVIDE_HIDDEN(__init_array_end = .);
  } >FLASH
  .fini_array (READONLY) : {
    PROVIDE_HIDDEN(__fini_array_start = .);
    KEEP(*(SORT(.fini_array.*))) KEEP(*(.fini_array))
    PROVIDE_HIDDEN(__fini_array_end = .);
  } >FLASH
  _sidata = LOADADDR(.data);
  .data : {
    . = ALIGN(4); _sdata = .;
    *(.data .data.* .RamFunc .RamFunc.*)
    . = ALIGN(4); _edata = .;
  } >RAM AT>FLASH
  .bss (NOLOAD) : {
    . = ALIGN(4); _sbss = .; __bss_start__ = .;
    *(.bss .bss.*) *(COMMON)
    . = ALIGN(4); _ebss = .; __bss_end__ = .;
  } >RAM
  .reserved (NOLOAD) : {
    . = ALIGN(8); end = .; _end = .;
    . += 512;
    . += _Min_Stack_Size;
  } >RAM
}
`;
const toolchain=`set(CMAKE_SYSTEM_NAME Generic)
set(CMAKE_SYSTEM_PROCESSOR arm)
set(CMAKE_C_COMPILER arm-none-eabi-gcc)
set(CMAKE_ASM_COMPILER arm-none-eabi-gcc)
set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)
set(CMAKE_EXECUTABLE_SUFFIX_C ".elf")
set(CMAKE_C_FLAGS_INIT "-mcpu=cortex-m3 -mthumb -mfloat-abi=soft")
set(CMAKE_ASM_FLAGS_INIT "-mcpu=cortex-m3 -mthumb -mfloat-abi=soft")
`;
const drivers=['hal','hal_cortex','hal_rcc','hal_rcc_ex','hal_gpio','hal_gpio_ex','hal_dma','hal_flash','hal_flash_ex','hal_pwr','hal_exti'];
function files(hal,d){
  const lib='Drivers/STM32F1xx_HAL_Driver';
  const sources=hal?drivers.map(n=>lib+'/Src/stm32f1xx_'+n+'.c'):[];
  const result={
    [d.linker]:linker(d),
    'Core/Src/runtime.c':'/* CMSIS Reset_Handler calls newlib without the hosted CRT. */\nvoid _init(void) {}\n',
    'cmake/gcc-arm-none-eabi.cmake':toolchain,
    'Core/Inc/main.h':'#pragma once\n#include <stdint.h>\n#include "stm32f1xx.h"\n',
    'Core/Src/main.c':'#include "main.h"\n\nint main(void)\n{\n'+(hal?'    HAL_Init();\n':'')+'    while (1)\n    {\n    }\n}\n',
    'CMakeLists.txt':`cmake_minimum_required(VERSION 3.22)
project(Firmware LANGUAGES C ASM)
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_EXTENSIONS ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
add_executable(Firmware
  Core/Src/main.c
  Core/Src/runtime.c
  Core/Src/system_stm32f1xx.c
  ${d.startup}
  ${hal?['Core/Src/stm32f1xx_it.c',...sources].join('\n  '):''}
)
target_include_directories(Firmware PRIVATE
  Core/Inc
  ${hal?lib+'/Inc '+lib+'/Inc/Legacy':''}
  Drivers/CMSIS/Device/ST/STM32F1xx/Include
  Drivers/CMSIS/Include
)
target_compile_definitions(Firmware PRIVATE ${d.macro} ${hal?'USE_HAL_DRIVER ':''}$<$<CONFIG:Debug>:DEBUG>)
target_compile_options(Firmware PRIVATE -ffunction-sections -fdata-sections -Wall $<$<CONFIG:Debug>:-Og;-g3>)
set(LINK_SCRIPT "\${CMAKE_SOURCE_DIR}/${d.linker}")
set_property(TARGET Firmware APPEND PROPERTY LINK_DEPENDS "\${LINK_SCRIPT}")
target_link_options(Firmware PRIVATE "-T\${LINK_SCRIPT}" -nostartfiles --specs=nano.specs --specs=nosys.specs -Wl,--gc-sections,-Map=Firmware.map)
target_link_libraries(Firmware PRIVATE m)
`
  };
  if(hal)result['Core/Src/stm32f1xx_it.c']='#include "main.h"\n\nvoid SysTick_Handler(void)\n{\n    HAL_IncTick();\n}\n';
  return {result,sources};
}
module.exports={files};
