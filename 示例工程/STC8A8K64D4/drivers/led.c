#include "led.h"
#include "board.h"

sbit LED = P1^0;
static bit ledLevel;

void Led_Init(void)
{
    ledLevel = 1;
    LED = ledLevel;
    P1M1 &= 0xFE;
    P1M0 |= 0x01;
}

void Led_Toggle(void)
{
    ledLevel = !ledLevel;
    LED = ledLevel;
}
