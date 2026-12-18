/* STC Assistant | MIT | Target compatibility subset for c51 and c251. */
#ifndef STC_CLASS_ERRNO_H
#define STC_CLASS_ERRNO_H
#include <stdint.h>
/* Shared program status. The native STC routines do not promise to set it. */
#define EDOM 33
#define ERANGE 34
#define EILSEQ 42
extern int16_t stc_class_errno;
#define errno stc_class_errno
#endif
