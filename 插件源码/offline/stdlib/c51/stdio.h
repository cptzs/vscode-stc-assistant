/* STC Assistant | MIT | Editor declarations only. The STC compiler provides the target implementation. */
#ifndef STC_CLASS_STDIO_H
#define STC_CLASS_STDIO_H
#include <stddef.h>
#define EOF (-1)
/* Implement the character hooks in the application to select a UART or other sink. */
char putchar(char ch);
char getchar(void);
int printf(const char *format, ...);
int sprintf(char *dest, const char *format, ...);
int puts(const char *str);
#endif
