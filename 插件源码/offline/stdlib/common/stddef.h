/* STC Assistant | MIT | Target compatibility subset for c51. */
#ifndef STC_CLASS_STDDEF_H
#define STC_CLASS_STDDEF_H
#ifndef __SIZE_T_51__
#define __SIZE_T_51__
typedef unsigned int size_t;
#endif
typedef int ptrdiff_t;
#ifndef NULL
#define NULL ((void *)0)
#endif
#endif
