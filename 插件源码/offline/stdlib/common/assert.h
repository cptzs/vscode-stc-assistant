/* STC Assistant | MIT | Target compatibility subset for c51 and c251. */
#undef assert
#ifdef NDEBUG
#define assert(test) do { } while (0)
#else
/* No console is assumed. A failed assertion stops here until reset. */
#define assert(test) do { if (!(test)) { for (;;) { } } } while (0)
#endif
