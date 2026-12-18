/* STC Assistant | MIT | Target compatibility subset for c51 and c251. */
#ifndef STC_CLASS_STDINT_H
#define STC_CLASS_STDINT_H
typedef unsigned char uint8_t;
typedef signed char int8_t;
typedef unsigned int uint16_t;
typedef signed int int16_t;
typedef unsigned long uint32_t;
typedef signed long int32_t;
#define INT8_MIN (-127-1)
#define INT8_MAX 127
#define UINT8_MAX 255U
#define INT16_MIN (-32767-1)
#define INT16_MAX 32767
#define UINT16_MAX 65535U
#define INT32_MIN (-2147483647L-1L)
#define INT32_MAX 2147483647L
#define UINT32_MAX 4294967295UL
#endif
