// STC Assistant, 2026-12-16. GPL-3.0, as part of this newisp build.
#pragma once
#include <string>
#include <cstdint>
namespace newisp {
inline bool AssistantTargetMatches(std::uint16_t magic, const std::string& chip,
                                    const char* expected, bool hid) {
    if (!expected || chip != expected) return false;
    return (magic == 0xF7F4 && chip == "STC8A8K64D4" && !hid)
        || (magic == 0xF874 && chip == "STC32F12K54")
        || (magic == 0xF7E3 && chip == "STC32G12K128")
        || (magic == 0xF8D1 && chip == "STC32G144K246");
}
}
