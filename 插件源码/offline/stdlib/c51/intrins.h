/* STC Assistant | MIT | Editor declarations only. The STC compiler provides the target implementation. */
#ifndef STC_CLASS_INTRINS_H
#define STC_CLASS_INTRINS_H
void _nop_(void);
unsigned char _crol_(unsigned char value, unsigned char count);
unsigned char _cror_(unsigned char value, unsigned char count);
unsigned char _testbit_(unsigned char flag);
#endif
