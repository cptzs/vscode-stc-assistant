// STC Assistant 2026-12-16. GPL-3.0. One-shot grant before the first erase.
#pragma once
#include <istream>
#include <ostream>
#include <string>
#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <atomic>
#include <cstdio>
#include <cstring>
#include "newisp/text.h"
#endif
namespace newisp {
inline bool AssistantEraseGrant(std::istream& input, std::ostream& events) {
    events << "STC_CONFIRM_ERASE\n" << std::flush;
    std::string line;
    return events.good() && std::getline(input,line) && !input.eof() && line=="STC_ERASE_OK";
}
#if defined(_WIN32)
// Never mix std::cin buffering with the direct pipe reader in synced mode.
// One exact LF-terminated reply, only after its corresponding invitation.
enum class AssistantGate { Reset, Erase };
inline const char* AssistantPipeGrant(AssistantGate gate, const std::atomic<bool>& stop,
                                      uint32_t timeoutMs=4000) {
    if (stop.load()) return "cancelled";
    HANDLE input=GetStdHandle(STD_INPUT_HANDLE), events=GetStdHandle(STD_ERROR_HANDLE);
    DWORD available=0, sent=0;
    if (GetFileType(input)!=FILE_TYPE_PIPE || GetFileType(events)!=FILE_TYPE_PIPE ||
        !PeekNamedPipe(input,nullptr,0,nullptr,&available,nullptr)) return "reset_pipe";
    if (available) return "reset_ack";
    const bool reset=gate==AssistantGate::Reset;
    const char* request=reset?"STC_RESET_REQUEST\n":"STC_CONFIRM_ERASE\n";
    const char* expected=reset?"STC_RESET_RELEASED\n":"STC_ERASE_OK\n";
    const DWORD len=static_cast<DWORD>(std::strlen(request));
    const DWORD size=static_cast<DWORD>(std::strlen(expected));
    // Write directly so the Windows CRT cannot turn LF into CRLF.
    if (std::fflush(stderr)!=0 || stop.load()) return "cancelled";
    if (!WriteFile(events,request,len,&sent,nullptr) || sent!=len) return "reset_pipe";
    const uint64_t start=NowMs();
    char buffer[32];
    DWORD have=0;
    while (!stop.load()) {
        if (NowMs()-start>=timeoutMs) return "reset_timeout";
        if (!PeekNamedPipe(input,nullptr,0,nullptr,&available,nullptr)) return "reset_pipe";
        if (!available) { SleepMs(1); continue; }
        if (available>size-have) return "reset_ack";
        DWORD got=0;
        if (!ReadFile(input,buffer,available,&got,nullptr) || !got) return "reset_pipe";
        if (std::memcmp(buffer,expected+have,got)!=0) return "reset_ack";
        have+=got;
        if (have==size) return stop.load()?"cancelled":nullptr;
    }
    return "cancelled";
}
#endif
}
