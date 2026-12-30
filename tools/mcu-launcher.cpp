// Native console shim. Use the registering VS Code's embedded runtime, never PATH or the working directory.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <filesystem>
#include <fstream>
#include <string>
#include <cstdio>
namespace fs = std::filesystem;
using std::wstring;
static wstring quote(const wstring& s) {
    wstring out = L"\"";
    size_t n = 0;
    for (auto c : s) {
        if (c == L'\\') { ++n; continue; }
        out.append(c == L'"' ? 2*n+1 : n, L'\\');
        out += c;
        n = 0;
    }
    return out.append(2*n, L'\\') + L'"';
}
static int fail(DWORD code) {
    fprintf(stderr, "MCU Assistant CLI: cannot start host (%lu). Reload VS Code to register CLI.\n", code);
    return 3;
}
int wmain(int argc, wchar_t** argv) {
    wchar_t path[32768];
    const auto n = GetModuleFileNameW(nullptr, path, 32768);
    if (!n || n >= 32768) return fail(GetLastError());
    const auto bin = fs::path(path).parent_path();
    std::ifstream file(bin / L"mcu.host", std::ios::binary | std::ios::ate);
    const auto len = file.tellg();
    if (len <= 0 || len > 131072 || len % 2) return fail(ERROR_BAD_FORMAT);
    wstring host(size_t(len)/2, L'\0');
    if (!file.seekg(0).read(reinterpret_cast<char*>(host.data()), len)) return fail(ERROR_READ_FAULT);
    file.close();
    auto pos = host.find(L'\n');
    if (pos == wstring::npos || host.find(L'\0') != wstring::npos) return fail(ERROR_BAD_FORMAT);
    fs::path runtime(host.substr(0,pos)), entry(host.substr(pos+1));
    if (!runtime.is_absolute() || !entry.is_absolute()) return fail(ERROR_BAD_PATHNAME);
    wstring command = quote(runtime) + L" " + quote(entry) + L" " + quote(bin.parent_path() / L"cli.json");
    for (int i=1; i<argc; ++i) command += L" " + quote(argv[i]);
    SetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", L"1");
    SetEnvironmentVariableW(L"NODE_OPTIONS", nullptr);
    SetEnvironmentVariableW(L"NODE_PATH", nullptr);
    STARTUPINFOW si{sizeof(si)};
    PROCESS_INFORMATION pi{};
    if (!CreateProcessW(runtime.c_str(),command.data(),nullptr,nullptr,TRUE,0,nullptr,nullptr,&si,&pi)) return fail(GetLastError());
    CloseHandle(pi.hThread);
    WaitForSingleObject(pi.hProcess,INFINITE);
    DWORD exitCode = 3;
    GetExitCodeProcess(pi.hProcess,&exitCode);
    CloseHandle(pi.hProcess);
    return int(exitCode);
}
