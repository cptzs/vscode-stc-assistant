# CLI 中断和事件跟踪 · 3.0.0-dev.23

适用于 STM32F103 的 Debug 工程和 CMSIS-DAP。要在处理函数入口暂停，请用 `irq add`。要在程序运行中观察数据变化，请在固件中写入事件，再用 `trace read` 读取。中断断点不需要重新插桩，事件采集不要求 SWO 线。

在工程目录运行 PowerShell。示例中的 `$sid` 来自 [已授权的 debug open](CLI调试.md) 返回的 `data.session`。同一会话由同一工程控制。检查电机等负载的安全状态后，再决定是否允许暂停、运行或写板。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
function Invoke-McuTrace([string[]]$Arguments) {
    $reply = & $mcu @Arguments --format json | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$reply.ok) { throw $reply.error.message }
    $reply.data
}
Invoke-McuTrace @('agent','guide','--project','.','--goal','trace')
```

## 在 TIM2 中断入口暂停

```powershell
$s = Invoke-McuTrace @('debug','status','--session',$sid)
if (!$s.stopId) { throw '目标须已暂停' }
$at = @('--session',$sid,'--stop',$s.stopId)
$nvic = Invoke-McuTrace (@('irq','list') + $at)
$nvic.interrupts | Where-Object enabled | Format-Table irq,handler,pending,active,priority,address,shared
$point = Invoke-McuTrace (@('irq','add','--handler','TIM2_IRQHandler','--once','on') + $at)
```

- `irq list` 读当前 VTOR、外部中断向量、NVIC 使能、挂起、活动状态和 4 位优先级。`active` 顶层字段是当前异常号，行内 `active` 是该中断的活动位。`priority` 是未按优先级组拆分的原始值。多次寄存器读取之间，外设仍可能更新状态。
- `irq add` 会重新核对向量表、Thumb 入口和 ELF 处理函数地址，再申请硬件断点。多个向量指向同一默认处理地址、零地址映射不匹配、保留槽或符号不匹配都会被拒绝。入口必须位于片内 Flash。若程序随后重定位向量表，应重新核对并设置断点。
- 支持 [条件、命中次数和一次性断点](CLI高级调试.md)。通过 `break list` 和 `break remove` 管理。继续与等待使用已有的 `debug continue` 和 `debug wait`。命中 EXTI9_5 等合并向量只能证明执行到了处理函数地址，需结合外设标志确定来源。SysTick、HardFault 等内核异常可用 `call add`，不在外部中断列表中。

向量名称按 STM32CubeF1 的 x6、xB、xE、xG 启动文件区分。寄存器定义见 [ST PM0056](https://www.st.com/resource/en/programming_manual/cd00228163-stm32f10xxx-20xxx-21xxx-l1xxxx-cortex-m3-programming-manual-stmicroelectronics.pdf) 和 [STM32F103xE CMSIS 头文件](https://github.com/STMicroelectronics/cmsis-device-f1/blob/master/Include/stm32f103xe.h)。

## 在固件里记录一项数据

仅在需要跟踪的源文件加入条件编译。示例中的 `ticks` 和 `value` 替换为实际变量。

```c
#ifdef MCU_EVENT_RECORDER
#include "EventRecorder.h"
#endif

/* 以下放在函数体或中断处理程序内 */
#ifdef MCU_EVENT_RECORDER
EventRecord2(EventID(EventLevelOp, 1, 1), ticks, value);
#endif
```

```powershell
$preview = Invoke-McuTrace @('check','--events','on')
$preview.memory
$build = Invoke-McuTrace @('build','--events','on')
$build.artifactId
```

`--events on` 使用与编辑器相同的 CMake 接入方式，在进入 main 前初始化 Event Recorder 和 DWT。默认 64 槽，槽区本身占 1024 字节，另有状态和代码开销。若程序在 main 内修改系统时钟，更新 SystemCoreClock 后调用 `EventRecorderClockUpdate()`。普通 `build` 会关闭本次 CLI 自动接入。若已有自定义记录器，请避免重复初始化。

检查和构建都不会自动烧录。确认新产物与目标，按 [备份及下载流程](CLI调试.md) 单独授权。以该产物的标识打开调试，追加 `--live on`。新会话需要重新取得 `$sid` 与暂停标识。

## 读取与导出

```powershell
$s = Invoke-McuTrace @('debug','status','--session',$sid)
$t = Invoke-McuTrace @('trace','start','--session',$sid,'--stop',$s.stopId,'--source','events')
$streamArgs = @('--session',$sid,'--stream',$t.streamId)
```

`trace start` 只创建读取游标，不会自动继续运行。若目标停在复位入口，需在授权后运行到记录器初始化完成。下例适用于已完成初始化的目标。

```powershell
$file = Join-Path (Get-Location).Path ('events-' + [guid]::NewGuid().ToString('N') + '.json')
try {
    $result = Invoke-McuTrace (@('trace','read','--duration-ms','1000','--out',$file) + $streamArgs)
    if (!$result.exported) { throw $result.exportError }
    Invoke-McuTrace @('trace','report','--file',$file)
} finally {
    Invoke-McuTrace (@('trace','stop') + $streamArgs)
}
```

- `--duration-ms 0` 读取一次，正数最多 30000 ms。省略 `--out` 直接返回 `rows`，含原始参数、时间戳、相邻记录的周期差、时钟和中断上下文标志。首读可能包含开始采集前仍在环形缓冲区内的记录。两次读取之间没有后台轮询。
- `trace read` 和 `watch stream` 共用采样通道，不能同时进行。单次最多保留 4096 条，达到容量保护阈值会提前返回。`trace stop` 可从另一个终端结束采集，它不会暂停 CPU 或关闭固件记录器。调试结束后另行暂停并执行 `debug close`。
- `trace report` 可在没有工程和探针的电脑上读取导出的新 JSON 文件。`records` 是本次原始记录数，`irqRecords` 为中断上下文中的记录数，`events` 仅按单槽事件 ID 统计，分片记录单列为 `fragments`。`loss` 为本读取游标自最近一次同步后的覆盖损失，`dropped` 为固件报告的丢弃计数。两个累计量不可跨窗口直接相加。留意 `resets`、`capped` 和 `interrupted`。
- DWT 的 32 位周期计数会回绕。采集会占用调试链路，插桩会改变时序。数据不足以还原未记录的函数调用或测量中断响应延迟。SWO 可选，见下文。

在本机 STM32F103RCT6 CMSIS Debug 示例中，TIM2 处理函数递增计数并用上面的方式记录。普通构建使用 656 B Flash、1544 B RAM，开启后为 1896 B Flash、2804 B RAM。该结果来自链接产物，其他工程需自行比较，不能据此推算每次记录的耗时。

本版验证使用真实 Arm GCC、GDB、隔离 VSIX 和本机模拟的 Cortex-M3、NVIC、OpenOCD 数据通道。未对实板进行复位、下载或调试。

## 可选 SWO 与 ITM 端口 0

仅用于 STM32F103 的实时会话。核对探针能力、SWO 引脚接线和实际跟踪时钟，固件必须产生端口 0 数据。用 `debug open --live on` 连接。下面以 72 MHz 和 1 Mbit/s 为例，时钟不匹配时不要照抄参数。

```powershell
& $mcu trace start --source swo --session $session --stop $stop --trace-mhz 72 --swo-khz 1000 --approval TRACE --format json
# 记录 data.streamId，按调试需要继续运行，再读取
& $mcu trace read --session $session --stream $stream --duration-ms 5000 --format json
& $mcu trace stop --session $session --stream $stream --format json
```

每次读取最多保留 64 KiB，检查 dropped、reason 和 status。4 秒无数据时会提示未检测到 SWO 连接，也可能是程序未运行、没有输出或频率不匹配。停止会关闭该采集配置。跟踪会改变目标调试寄存器和工作状态，需单独授权。
