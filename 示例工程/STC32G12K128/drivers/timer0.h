#ifndef TIMER0_H
#define TIMER0_H

#include <stdint.h>
#include "board.h"

// 对外只做声明，变量的唯一定义在 timer0.c。
extern volatile uint8_t eventCount;
void Timer0_Init(void);

#endif
