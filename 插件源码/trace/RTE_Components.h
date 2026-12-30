#pragma once
#define CMSIS_device_header "stm32f1xx.h"
#include CMSIS_device_header
/* A new debug run starts empty. Keep all storage in the project's zeroed RAM. */
#undef __NO_INIT
#define __NO_INIT __attribute__((section(".bss.mcu_evr")))
