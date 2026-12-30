// Serial transport for Windows.
//
// Read back the line format after every driver configuration change.

#include "newisp/serial_channel.h"
#include "newisp/text.h"

#include "serial_channel_impl.h"

#include <windows.h>

#include <algorithm>
#include <cstdio>
#include <cstdlib>

namespace stcisp {

    namespace {
        bool clearQueues(HANDLE h) {
            COMSTAT stat{}; DWORD errors=0;
            const bool ok=ClearCommError(h,&errors,&stat)!=FALSE;
            if(std::getenv("STC_ASSISTANT_EVENTS"))
                std::fprintf(stderr,"STC_UART t=%llu purge_rx=%lu purge_tx=%lu errors=%lu queried=%u round=%u\n",
                    newisp::NowMs(),stat.cbInQue,stat.cbOutQue,errors,unsigned(ok),newisp::uartRound);
            return PurgeComm(h,PURGE_RXCLEAR|PURGE_TXCLEAR)!=FALSE;
        }
        void parityFailure(const char* stage,DWORD error) {
            if(std::getenv("STC_ASSISTANT_EVENTS"))
                std::fprintf(stderr,"STC_UART t=%llu parity_change stage=%s error=%lu round=%u\n",
                    newisp::NowMs(),stage,(unsigned long)error,newisp::uartRound);
        }

        bool verifyLine(HANDLE h, uint32_t baud, bool even, const char* stage,
                        bool requireRxCheck = false) {
            DCB actual{}; actual.DCBlength = sizeof(actual);
            if (!GetCommState(h, &actual)) {
                parityFailure(stage, GetLastError());
                return false;
            }
            const auto state = CheckLine(baud, even, actual.BaudRate, actual.ByteSize,
                                         actual.StopBits, actual.Parity, actual.fParity != 0);
            // Preserve the single reopen on drivers that clear fParity. On a
            // fresh handle require the actual 8E1 framing, not a cached flag.
            const bool ok = state == LineState::Verified ||
                            (!requireRxCheck && state == LineState::FramedOnly);
            if (std::getenv("STC_ASSISTANT_EVENTS"))
                std::fprintf(stderr, "STC_UART t=%llu line_check stage=%s parity=%u fParity=%u baud=%lu expectedBaud=%u bits=%u stop=%u result=%s round=%u\n",
                    newisp::NowMs(),stage,unsigned(actual.Parity),unsigned(actual.fParity),
                    (unsigned long)actual.BaudRate,baud,unsigned(actual.ByteSize),unsigned(actual.StopBits),
                    !ok ? "error" : state == LineState::FramedOnly ? "framing_only" : "ok",newisp::uartRound);
            return ok;
        }

        // COM port names and device paths are ASCII in practice; convert to
        // UTF-16 at the API boundary.
        std::wstring ToWide(const std::string& s)
        {
            if (s.empty()) return std::wstring();
            int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(),
                nullptr, 0);
            std::wstring w((size_t)n, L'\0');
            MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &w[0], n);
            return w;
        }

    } // namespace

    bool SerialChannel::Open(const std::string& portName, uint32_t baudRate,
        bool evenParity)
    {
        Close();

        // "\\\\.\\COM10" is required for ports above COM9, and harmless below.
        std::wstring fullPath = L"\\\\.\\" + ToWide(portName);
        HANDLE h = CreateFileW(fullPath.c_str(),
            GENERIC_READ | GENERIC_WRITE,
            0, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (h == INVALID_HANDLE_VALUE) { parityFailure("open", GetLastError()); return false; }

        if(!newisp::AssistantSyncRequested()){
            EscapeCommFunction(h, CLRDTR);
            EscapeCommFunction(h, CLRRTS);
        }

        DCB dcb = {};
        dcb.DCBlength = sizeof(DCB);
        if (!GetCommState(h, &dcb)) { parityFailure("open-get",GetLastError()); CloseHandle(h); return false; }

        dcb.BaudRate = baudRate;
        dcb.ByteSize = 8;
        dcb.Parity = evenParity ? EVENPARITY : NOPARITY;
        dcb.fParity = evenParity ? TRUE : FALSE;
        dcb.StopBits = ONESTOPBIT;
        dcb.fBinary = TRUE;
        dcb.fOutxCtsFlow = FALSE;
        dcb.fOutxDsrFlow = FALSE;

        // DTR_CONTROL_ENABLE is what makes EscapeCommFunction(SETDTR/CLRDTR)
        // take effect; the reset pulse silently does nothing otherwise.
        dcb.fDtrControl = newisp::AssistantSyncRequested()?DTR_CONTROL_DISABLE:DTR_CONTROL_ENABLE;
        dcb.fRtsControl = newisp::AssistantSyncRequested()?RTS_CONTROL_DISABLE:RTS_CONTROL_ENABLE;

        dcb.fDsrSensitivity = FALSE;
        dcb.fOutX = FALSE;
        dcb.fInX = FALSE;
        dcb.fAbortOnError = FALSE;

        if (!SetCommState(h, &dcb)) {
            parityFailure("open-set", GetLastError());
            CloseHandle(h);
            return false;
        }
        if (!verifyLine(h, baudRate, evenParity, "open-verify")) {
            CloseHandle(h);
            return false;
        }

        // Polled reads: return whatever has arrived, immediately.
        COMMTIMEOUTS timeouts = {};
        timeouts.ReadIntervalTimeout = MAXDWORD;
        timeouts.ReadTotalTimeoutMultiplier = 0;
        timeouts.ReadTotalTimeoutConstant = 0;
        timeouts.WriteTotalTimeoutMultiplier = 0;
        timeouts.WriteTotalTimeoutConstant = 2000;
        if (!SetCommTimeouts(h,&timeouts)) { parityFailure("timeouts",GetLastError()); CloseHandle(h); return false; }
        if (!clearQueues(h)) { parityFailure("open-purge",GetLastError()); CloseHandle(h); return false; }

        m_impl->handle = h;
        m_failedRead = false;
        m_currentBaud = baudRate;
        // Record what the port is actually doing, not what was requested.
        m_evenParity = evenParity;
        m_portName = portName;
        return true;
    }

    void SerialChannel::Close()
    {
        if (m_impl && m_impl->handle != INVALID_HANDLE_VALUE) {
            CloseHandle(m_impl->handle);
            m_impl->handle = INVALID_HANDLE_VALUE;
        }
        m_currentBaud = 0;
    }

    bool SerialChannel::IsOpen() const
    {
        return m_impl && m_impl->handle != INVALID_HANDLE_VALUE;
    }

    bool SerialChannel::SetBaudRate(uint32_t baudRate)
    {
        if (!IsOpen()) return false;
        if (baudRate == m_currentBaud) return true;

        HANDLE h = m_impl->handle;
        DCB dcb = {};
        dcb.DCBlength = sizeof(DCB);
        if (!GetCommState(h, &dcb)) {
            parityFailure("get", GetLastError());
            return false;
        }

        dcb.BaudRate = baudRate;
        dcb.ByteSize = 8;
        dcb.Parity = m_evenParity ? EVENPARITY : NOPARITY;
        dcb.fParity = m_evenParity ? TRUE : FALSE;
        dcb.StopBits = ONESTOPBIT;
        dcb.fBinary = TRUE;
        dcb.fDtrControl = newisp::AssistantSyncRequested()?DTR_CONTROL_DISABLE:DTR_CONTROL_ENABLE;
        dcb.fRtsControl = newisp::AssistantSyncRequested()?RTS_CONTROL_DISABLE:RTS_CONTROL_ENABLE;

        if (!SetCommState(h, &dcb)) { parityFailure("baud-set",GetLastError()); return false; }
        if (!verifyLine(h,baudRate,m_evenParity,"baud-verify")) return false;
        if (!clearQueues(h)) { parityFailure("baud-purge",GetLastError()); return false; }
        m_currentBaud = baudRate;
        return true;
    }

    bool SerialChannel::SetParity(bool evenParity)
    {
        if (!IsOpen()) return false;
        if (evenParity == m_evenParity) return true;

        HANDLE h = m_impl->handle;
        DCB dcb = {};
        dcb.DCBlength = sizeof(DCB);
        if (!GetCommState(h, &dcb)) { parityFailure("parity-get",GetLastError()); return false; }

        dcb.Parity = evenParity ? EVENPARITY : NOPARITY;
        dcb.fParity = evenParity ? TRUE : FALSE;
        dcb.ByteSize = 8;
        dcb.StopBits = ONESTOPBIT;
        dcb.fBinary = TRUE;
        dcb.fDtrControl = newisp::AssistantSyncRequested()?DTR_CONTROL_DISABLE:DTR_CONTROL_ENABLE;
        dcb.fRtsControl = newisp::AssistantSyncRequested()?RTS_CONTROL_DISABLE:RTS_CONTROL_ENABLE;

        if (!SetCommState(h, &dcb)) { parityFailure("parity-set",GetLastError()); return false; }
        if (!verifyLine(h,m_currentBaud,evenParity,"parity-verify",true)) return false;
        if(!clearQueues(h)) { parityFailure("purge",GetLastError()); return false; }
        m_evenParity = evenParity;
        return true;
    }

    bool SerialChannel::SetDtr(bool asserted)
    {
        if (!IsOpen()) return false;
        return EscapeCommFunction(m_impl->handle,
            asserted ? SETDTR : CLRDTR) != FALSE;
    }

    bool SerialChannel::SetRts(bool asserted)
    {
        if (!IsOpen()) return false;
        return EscapeCommFunction(m_impl->handle,
            asserted ? SETRTS : CLRRTS) != FALSE;
    }

    bool SerialChannel::Write(const std::vector<uint8_t>& data)
    {
        if (!IsOpen() || data.empty()) return false;
        DWORD written = 0;
        BOOL ok = WriteFile(m_impl->handle,
            data.data(), (DWORD)data.size(), &written, nullptr);
        if (ok && written == data.size()) {
            return FlushFileBuffers(m_impl->handle)!=FALSE;
        }
        return false;
    }

    std::vector<uint8_t> SerialChannel::Read(size_t maxBytes, uint32_t /*timeoutMs*/)
    {
        std::vector<uint8_t> buffer(maxBytes);
        if (!IsOpen()) return {};
        DWORD read = 0;
        if (!ReadFile(m_impl->handle, buffer.data(), (DWORD)maxBytes, &read, nullptr)) {
            parityFailure("read",GetLastError());
            m_failedRead=true; return {};
        }
        buffer.resize(read);
        return buffer;
    }

    void SerialChannel::Flush()
    {
        if (IsOpen()) {
            if(!clearQueues(m_impl->handle))m_failedRead=true;
        }
    }

} // namespace stcisp
