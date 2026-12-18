#include <stdint.h>
#include "timer0.h"

volatile uint8_t eventCount = 0;
static uint8_t ticks = 0;

void Timer0_Isr(void) interrupt 1
{
    if (++ticks == TICKS_PER_EVENT) {
        ticks = 0;
        ++eventCount;
    }
}

void Timer0_Init(void)
{
    TR0 = 0;
    AUXR &= 0x7F;   // 12 分频
    TMOD &= 0xF0;   // 16 位自动重装
    TL0 = 0x18;     // 65536 - 1000
    TH0 = 0xFC;
    TF0 = 0;
    ET0 = 1;
    EA = 1;
    TR0 = 1;
}
