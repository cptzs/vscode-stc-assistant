/* STC Assistant | MIT | Editor declarations only. The STC compiler provides the target implementation. */
#ifndef STC_CLASS_STDLIB_H
#define STC_CLASS_STDLIB_H
#include <stddef.h>
int abs(int value);
long labs(long value);
int atoi(const char *str);
long atol(const char *str);
long strtol(const char *str, int base);
unsigned long strtoul(const char *str, int base);
float atof(const char *str);
void *malloc(size_t size);
void *calloc(size_t count, size_t size);
void *realloc(void *ptr, size_t size);
void free(void *ptr);
#endif
