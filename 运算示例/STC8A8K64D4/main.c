#include <STC8A8K64D4.H>
#include <stdint.h>
#include "stc_fixed.h"

volatile uint32_t a = 123456UL;
volatile uint32_t b = 123UL;
volatile uint32_t value, product, quotient;
volatile uint16_t x = 60000u, y = 300u, remainder;
volatile uint16_t rootResult;
volatile int16_t sineQ15;

void main(void)
{
    value = a * b + a / b + a % b;
    product = (uint32_t)x * y;   // 18000000
    quotient = a / y;            // 411
    remainder = x % y;           // 0
    rootResult = stc_isqrt32(256UL);   // 16
    sineQ15 = stc_sin_q15(30u);       // 约 16384
    for (;;) {}
}
