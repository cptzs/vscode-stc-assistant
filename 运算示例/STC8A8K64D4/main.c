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
    // 每个 volatile 除数只读取一次，保证判零和运算使用同一个值。
    uint32_t divisor32 = b;
    uint16_t divisor16 = y;
    if (divisor32 != 0UL) {
        value = a * divisor32 + a / divisor32 + a % divisor32;
    }
    product = (uint32_t)x * divisor16;   // 18000000
    if (divisor16 != 0u) {
        quotient = a / divisor16;        // 411
        remainder = x % divisor16;       // 0
    }
    rootResult = stc_isqrt32(256UL);   // 16
    sineQ15 = stc_sin_q15(30u);       // 约 16384
    for (;;) {}
}
