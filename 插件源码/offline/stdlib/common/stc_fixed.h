/* STC Assistant | MIT | Target compatibility subset for c51 and c251. */
#ifndef STC_CLASS_STC_FIXED_H
#define STC_CLASS_STC_FIXED_H
#ifndef STC_ASSISTANT_FIXED
#define STC_ASSISTANT_FIXED
#include <stdint.h>
uint16_t stc_isqrt32(uint32_t n);
int16_t stc_sin_q15(uint16_t degree);
int16_t stc_cos_q15(uint16_t degree);
#endif
#endif
