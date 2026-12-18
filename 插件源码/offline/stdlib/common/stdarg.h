/* STC Assistant | MIT | Editor declarations only. The STC compiler provides the target implementation. */
#ifndef STC_CLASS_STDARG_H
#define STC_CLASS_STDARG_H
/* Only the compiler supplies the target's variadic calling convention. */
typedef char *va_list;
#define va_start(ap, last) ((ap) = (char *)&(last))
#define va_arg(ap, type) (*(type *)(ap))
#define va_end(ap) ((void)(ap))
#endif
