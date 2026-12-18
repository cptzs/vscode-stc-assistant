#include <stdint.h>  // STC32G144K246: no GPIO, timers or interrupt changes.
volatile uint8_t counter;
volatile uint8_t mirror;

void main(void)
{
    counter = 0x20;
    mirror = 0;
    for (;;) {
        ++counter;
        mirror = counter;
    }
}
