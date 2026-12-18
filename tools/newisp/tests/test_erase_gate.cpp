// STC Assistant 2026-12-16. GPL-3.0.
#include "newisp/assistant_erase.h"
#include <sstream>
int main() {
    for (const std::string str : {"", "STC_ERASE_OK", "NO\n", "OK\n", "STC_ERASE_OK\n"}) {
        std::istringstream input(str); std::ostringstream events;
        if (newisp::AssistantEraseGrant(input,events) != (str=="STC_ERASE_OK\n")) return 1;
        if (events.str() != "STC_CONFIRM_ERASE\n") return 2;
    }
    return 0;
}
