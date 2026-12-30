# CLI 高级调试 · 3.0.0-dev.22

外部中断断点和 Event Recorder 见 [dev.23 中断和事件跟踪](CLI中断与事件.md)。

从 [CLI 下载与调试](CLI调试.md) 或 [多平台调试](CLI多平台.md) 建立已授权的调试会话。以下命令操作已暂停的目标。它们不会另开连接、下载、复位或自动继续程序。检查前请确认暂停对硬件安全。

| 平台 | `debug registers` | `debug memory` | 条件断点 | 反汇编和故障分析 |
|---|---|---|---|---|
| STM32F103 · [SWD 探针](CLI调试.md#选择探针) | R0–R12、SP、LR、PC、xPSR，按后端能力提供 MSP、PSP 和屏蔽寄存器 | 片内 SRAM、Flash | 源码行、函数、数据观察点 | Thumb、Cortex-M3 异常现场 |
| STC32 · Link1D | PC、SP、DPL、DPH、PSW、ACC、B | EDATA、XDATA | 不支持 | 不支持 |
| STC8 · 串口 ISP | 无在线调试 | — | — | — |

## 读取同一次暂停的现场

以下 PowerShell 示例在工程目录运行。`$sid` 来自 `debug open` 的 `data.session`。每次继续、单步或重新暂停后重新获取 `stopId`。遇到 `STALE_STOP` 时丢弃旧现场，禁止拼接两次暂停的数据。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
function Invoke-McuInspect([string[]]$Arguments) {
    $reply = & $mcu @Arguments --format json | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$reply.ok) { throw $reply.error.message }
    $reply.data
}
$cap = Invoke-McuInspect @('capabilities','--project',(Get-Location).Path)
$cap.inspection
$s = Invoke-McuInspect @('debug','status','--session',$sid)
if ($s.targetState -ne 'halted' -or !$s.stopId) { throw '目标未暂停' }
$at = @('--session',$sid,'--stop',$s.stopId)
$r = Invoke-McuInspect (@('debug','registers','--fields','pc,sp,lr,xpsr') + $at)
Invoke-McuInspect (@('debug','memory','--address','0x20000000','--bytes','32') + $at)
Invoke-McuInspect (@('debug','disassemble','--address',$r.registers.pc,'--count','8') + $at)
Invoke-McuInspect (@('debug','fault') + $at)
```

- `inspection` 列出支持的字段、存储区和可用条件选项。省略 `--fields` 请求所有支持项。返回的寄存器值统一为十六进制，未提供的字段列在 `unavailable`。STC32 的 SP、DPL、DPH 各自是一个 SFR 字节。
- 地址接受 0x 十六进制或十进制。每次读 1–4096 字节，`hex` 按地址递增，保留原始字节序。请求须完整落在单一允许区内。STM32 按子型号容量校验，通用内存命令拒绝外设和系统控制区。
- STC32 的地址为区内偏移，默认 `--space edata`。`--space xdata` 复用 Link1D 变量读取流程，必要时临时打开访问时钟并恢复。EDATA 的可读长度以连接后驱动报告的范围为准。
- 反汇编接受 Flash 中半字对齐的指令起点，默认 12 条，最多 64 条。`instructions` 提供地址、字节、指令和可用的符号信息。翻页用 `nextAddress`。从一条 32 位指令中间或数据表开始可能得到错误解码。

## 有条件地暂停

以下三行是独立示例。请换成工程里真实存在的变量、文件和函数。根据板上硬件断点及 DWT 槽位选择需要的点。

```powershell
Invoke-McuInspect (@('break','add','--location','Core/Src/main.c:42','--condition','ticks >= 100','--once','on') + $at)
Invoke-McuInspect (@('call','add','--function','tick','--condition','state.ready == 1','--hits','2') + $at)
Invoke-McuInspect (@('watch','add','--expr','ticks','--access','change','--condition','ticks >= 3') + $at)
```

左侧为变量、结构体字段或固定数组下标，右侧为整数，比较符支持 `== != < <= > >=`。不接受赋值、函数调用、任意 GDB 指令或复合表达式。优先选择作用域明确、读取无副作用的变量。调试器可能需要逐次停机求值，会影响时序。

`break add` 和 `call add` 支持 `--hits N`（1–1000000，传给 GDB 的忽略计数为 N−1）和 `--once on`（有效命中后自动删除）。本机 Arm GNU Toolchain 15.2.Rel1 的 GDB 模拟测试中，`ticks` 从 1 开始逐次增加，`ticks >= 3` 配合 `--hits 2` 在 4 暂停。更换工具链后请验证计数语义。`watch add` 只支持条件。设置失败时检查错误，禁止改成无条件断点重试。用 `break list` 查看本会话的点。详见 [GDB 断点条件](https://sourceware.org/gdb/current/onlinedocs/gdb.html/Conditions.html)。

## HardFault 定位

1. 在异常处理程序入口暂停，先读 `debug fault`。`active` 来自 ICSR，`hardFault` 仅在当前活动异常为 3 时为真。`causes` 解码 HFSR 和 CFSR，状态位可能来自更早的异常。命令不清除故障标志。
2. 查看 `status`。MMFAR、BFAR 仅在相应有效位置位时返回。若出现 `FORCED`，继续查找具体的总线、存储保护或用法故障。非精确总线错误无法单凭堆栈 PC 确定致错指令。
3. `handler.pc` 是处理程序现场，`frame.registers.pc` 是候选异常返回现场。根据 LR 的 EXC_RETURN 选择 MSP 或 PSP，检查 SRAM 范围和 xPSR 的 Thumb 位。存在栈错误、无法确定原始栈位置或帧校验失败时查看 `notes`。若处理程序已经压栈，可用 `--frame 0x20000100` 指向已独立确认的原始 R0 槽位。寄存器定义见 [ST PM0056](https://www.st.com/resource/en/programming_manual/cd00228163-stm32f10xxx-20xxx-21xxx-l1xxxx-cortex-m3-programming-manual-stmicroelectronics.pdf#page=142)。
4. 核对返回地址、函数序言和反汇编。结束时用当前 `stopId` 执行 `debug close`，明确选择 `--leave halt` 或经授权的 `--leave run`。

## 可复现验证

运行 `.\test.ps1` 检查命令、不同容量边界、模拟 Link1D、异常帧和失败路径。安装 Arm GNU 后可运行 `node .\tools\test-advanced-cli.cjs 'D:\Program Files\GCC\bin'`。追加由 `tools\test-cli.ps1` 生成的隔离配置根目录可测试已打包的 CLI。该脚本编译临时 C 固件，启动真实 Arm GDB，通过本机回环模拟 Cortex-M3。模拟目标只按测试脚本返回状态，不执行固件，也不接触实板。

本版隔离验证覆盖三个 VSIX 的安装和 CLI 注册、打包入口到 GDB 的会话通信，以及 49 个 F103 器件描述的 Flash 和 SRAM 边界。三款 STC32 分别校验 EDATA 与 XDATA 的末字节、越界和默认区选择。实板上的 DWT 槽位、调试器固件差异和真实异常入栈仍需单独验证。
