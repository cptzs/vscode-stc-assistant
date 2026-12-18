#include <stdint.h>
#include "led.h"
#include "timer0.h"

void main(void)
{
    uint8_t last = 0;

    Led_Init();
    Timer0_Init();
    for (;;) {
        if (last != eventCount) {
            last = eventCount;
            Led_Toggle();
        }
    }
}
