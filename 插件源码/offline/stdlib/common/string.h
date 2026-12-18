/* STC Assistant | MIT | Editor declarations only. The STC compiler provides the target implementation. */
#ifndef STC_CLASS_STRING_H
#define STC_CLASS_STRING_H
#include <stddef.h>
size_t strlen(const char *str);
char *strcpy(char *dest, const char *src);
char *strncpy(char *dest, const char *src, size_t count);
char *strcat(char *dest, const char *src);
char *strncat(char *dest, const char *src, size_t count);
int strcmp(const char *a, const char *b);
int strncmp(const char *a, const char *b, size_t count);
char *strchr(const char *str, int ch);
char *strrchr(const char *str, int ch);
char *strstr(const char *str, const char *needle);
void *memcpy(void *dest, const void *src, size_t count);
void *memmove(void *dest, const void *src, size_t count);
void *memset(void *dest, int value, size_t count);
int memcmp(const void *a, const void *b, size_t count);
#endif
