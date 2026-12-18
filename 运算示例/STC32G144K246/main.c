#include <STC32G144K246.H>
#include <stdint.h>
#include "stc_fixed.h"
#include <math.h>
volatile float angle = 0.5;    // 弧度
volatile float radicand = 4.0;
volatile float sineResult, cosineResult, tangentResult, atanResult, sqrtResult;

volatile uint32_t a = 123456UL;
volatile uint32_t b = 123UL;
volatile uint32_t value;
volatile uint16_t rootResult;
volatile int16_t sineQ15;

void main(void)
{
    value = a * b + a / b + a % b;
    rootResult = stc_isqrt32(256UL);   // 16
    sineQ15 = stc_sin_q15(30u);       // 约 16384
    sineResult = sin(angle);
    cosineResult = cos(angle);
    tangentResult = tan(angle);
    atanResult = atan(tangentResult);
    sqrtResult = sqrt(radicand);
    for (;;) {}
}
