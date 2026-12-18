// STC Assistant 2026-12-16. GPL-3.0. One-shot grant before the first erase.
#pragma once
#include <istream>
#include <ostream>
#include <string>
namespace newisp {
inline bool AssistantEraseGrant(std::istream& input, std::ostream& events) {
    events << "STC_CONFIRM_ERASE\n" << std::flush;
    std::string line;
    return events.good() && std::getline(input,line) && !input.eof() && line=="STC_ERASE_OK";
}
}
