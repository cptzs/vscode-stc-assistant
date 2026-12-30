// STC Assistant, 2026-12-16. GPL-3.0, as part of this newisp build.
#pragma once
#include <string>
#include <cstdint>
namespace newisp {
// G12 transport suspension applies to discovery and reads as well as writes.
inline bool AssistantSerialOnly(const char* expected) {
    return expected && std::string(expected)=="STC32G12K128";
}
// dev.34: F8D1 USB BSL 7.5U acknowledged erase, then refused block zero.
inline bool AssistantCanProgram(std::uint16_t magic, bool hid) {
    return !hid || (magic != 0xF8D1 && magic != 0xF7E3);
}
inline bool AssistantTargetMatches(std::uint16_t magic, const std::string& chip,
                                    const char* expected, bool hid) {
    if (!expected || chip != expected) return false;
    return (magic == 0xF7F4 && chip == "STC8A8K64D4" && !hid)
        || (magic == 0xF874 && chip == "STC32F12K54")
        || (magic == 0xF7E3 && chip == "STC32G12K128" && !hid)
        || (magic == 0xF8D1 && chip == "STC32G144K246");
}
}
