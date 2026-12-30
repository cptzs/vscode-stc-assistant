# STC Assistant edition of newisp 1.1.2
Upstream https://github.com/Jihao2048/newisp-cli
Source snapshot 3f7067f440aef138f04b3aa3b11d3430c6420a59. GNU GPL v3, see LICENSE.
2026-12-15 change in src/cli/session.cpp by STC Assistant contributors. The burn command requires STC_ASSISTANT_MCU in the calling environment, matching both the exact model name and the chip identifier. Only the four course models and their designated transports are accepted. List and inspect remain unchanged.

Build on Windows x64 with MSVC, CMake and the Windows SDK. In PowerShell use the following commands from this source root.

    cmake.exe -S . -B build -G "Visual Studio 18 2026" -A x64 -DNEWISP_BUILD_TESTS=ON -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded
    cmake.exe --build build --config Release
    ctest.exe --test-dir build -C Release --output-on-failure

The VS Code extension invokes this executable as a separate process. If rebuilding both, update the executable SHA-256 in flash.js before packaging.

2026-12-15 v1.4. Modified include/newisp/serial_channel.h, src/transport/serial_enum.cpp and src/cli/main.cpp. STC_ASSISTANT_EVENTS=1 enables UTF-8 tab-separated enumeration for list and line-based progress over stderr for burn. STC_ASSISTANT_PORTS=1 is set only while listing to include Bluetooth ports with an explicit flag. No probe is sent by list.

2026-12-16. STC Assistant contributors added STC32F12K54 (0xF874) to the exact device check for serial and USB ISP. See include/newisp/assistant_target.h and tests/test_chip_logic.cpp. The check runs before programming. No Keil driver is included.

STC Assistant 1.7.0 changes, 2026-12-16. The four authorized models have
separate frequency menus, flash sizes and byte encodings derived from 6.97D
CFG comparisons. The environment variable STC_ASSISTANT_RESET accepts keep
(default), reset or io. The option suffix is merged with live status on both
transports. UART must find IRC calibration values within 1% before erase.
USB refuses absent trim entries and the unreliable high range. These are
software guards. Physical option programming is not bench-qualified.
See assistant_options.h, chip_logic.h, protocol_stc8_uart.h,
protocol_stc8_hid.h, session.cpp and test_chip_logic.cpp.

2026-12-16. STC Assistant 2.2 contributors added a pre-erase gate in src/cli/session.cpp and include/newisp/assistant_erase.h. With STC_ASSISTANT_ERASE_GATE set, RunBurn requests STC_CONFIRM_ERASE via stderr. It must receive STC_ERASE_OK followed by a newline via stdin before progress 25 or any Flash erase. EOF, broken pipe or any other answer aborts without erasing. This applies to both UART and USB. See tests/test_erase_gate.cpp. No additional user confirmation is required.

STC Assistant 2.3.0, 2026-12-16. Updated assistant_options, stc_protocol,
protocol_stc8_uart/hid, session and test_chip_logic. The confirmed UART
interface operation is one-shot. A normal ISP burn selects ordinary firmware.
Only supported STC32 parts can receive STC_ASSISTANT_INTERFACE. UART and USB
use G EEPROM count fields, F12 auto timing and the G144 stock layout (no
user system area). Check board options and back up before writing.

STC Assistant 2.5.0, 2026-12-16. Updated assistant_options.h,
test_chip_logic.cpp and test_protocol_framing.cpp. A one-shot serial ISP
transaction accepts exactly one requested mode, uart, usb or swd0 through swd3.
Legacy combined requests are rejected before writing. Ordinary transport
selection and the physical serial bootloader are independent of that request.

STC Assistant 2.13.0, 2026-12-17. Updated IChannel.h, serial_channel.h,
serial_channel_win32.cpp, protocol_stc8_uart.h and test_protocol_framing.cpp.
Guard the initial 2400 baud calibration exchange, report transport errors,
check direction, sample count and checksum, and retry a silent first sweep
at most once before erase. No automatic retry of baud change, erase, writes
or programming options. Timing tests use a virtual clock and synthetic UART.

2026-12-17 follow-up by STC Assistant contributors. In src/cli/session.cpp
allow 100 ms rather than 30 ms for the first RX byte after each serial wake,
extend the quiet interval during a partial status response to 110 ms, check
the wake write and log the pulse count. The 2400 baud calibration/wakeup
rate and the write baud selected by the project are unchanged.

2026-12-30 change by STC Assistant contributors in include/newisp/session.h,
src/cli/session.cpp and tests/test_protocol_framing.cpp. For assistant
STC8A8K64D4 manual UART detect and gated burn operations, poll for a wake
response for 30 ms when no input is available. Keep a minimum of 36 s of
idle listening per port open. The external reset path still waits 180 ms
and limits the number of wakes to 30. Read again at the deadline before a
new wake and retain the existing fragmented frame checks. The first sent
wake in each round now includes wait_ms for the host. Replay tests use a
simulated monotonic clock and a memory channel.
