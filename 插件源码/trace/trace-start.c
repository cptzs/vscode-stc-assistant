#include "stm32f1xx.h"
#include "EventRecorder.h"

extern int __real_main(void);

int __wrap_main(void) {
    SystemCoreClockUpdate();
    EventRecorderInitialize(EventRecordAll, 1U);
    return __real_main();
}
