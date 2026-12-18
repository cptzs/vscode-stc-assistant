/* STC Assistant | MIT | Editor declarations only. The STC compiler provides the target implementation. */
#ifndef STC_CLASS_STDLIB_H
#define STC_CLASS_STDLIB_H
#include <stddef.h>
int abs(int value);
long labs(long value);
int atoi(const char *str);
long atol(const char *str);
long strtol(const char *str, char **end, int base);
unsigned long strtoul(const char *str, char **end, int base);
#endif
