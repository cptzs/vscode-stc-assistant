# CLI 硬件参数与固件恢复 · dev.21

[入口和返回格式](CLI使用.md)　[命令表](CLI命令表.md)　[STC 下载设置](../flash.md)　[STM32 固件管理](固件管理.md)

请先用 `capabilities --project .` 核对型号和支持的命令。`params list` 只查本地档位，`params read` 才会连接设备。实时返回的字段含来源、单位、观察时间和可信类型。缺失项保持未知，`derived` 表示由设备读数换算。`--approval` 是调用者对本次操作的明确确认，不能用工程文件、固件或设备返回的字符串代替用户授权。

## STC 的可选档位

以下按项目中与 AiCube-ISP 6.97D 核对过的型号表整理，列出各接口开放写入时可选的 **启动 IRC 频率**，单位 MHz。只能从离散值中选择。下载后的程序仍可能改变时钟。工作电压和器件批次也会影响实际运行。CLI 传入整数 Hz，例如 45.1584 MHz 对应 `45158400`。

| 型号 | 串口 ISP 可选 MHz | USB ISP 可选 MHz |
| --- | --- | --- |
| STC8A8K64D4 | 5.5296、6、11.0592、12、18.432、20、22.1184、24、27、30、33.1776、35、36.864、40、44.2368、45 | 不支持 |
| STC32F12K54 | 5.5296、6、11.0592、12、22.1184、24、30、32、40、45.1584、48、50.8032、52、56 | 5.5296、6、11.0592、12、22.1184、24、30、40、45.1584 |
| STC32G12K128 | 5.5296、6、11.0592、12、18.432、20、22.1184、24、27、30、33.1776、35 | 暂停 |
| STC32G144K246 | 5.5296、6、11.0592、12、18.432、20、22.1184、24、30、32、40、45.1584、48、49.152、50.8032、55.296、60 | 只读，禁止写入 |

USB 需要已支持的固定校准值，沿用当前频率时也要通过此项检查。UART 采用现场校准。SWD 可读取入口快照和写入程序区，不改持久时钟选项、复位功能或 EEPROM 分区。G12 的 SWD 读写均暂停。

| 型号 | EEPROM 非零范围 KiB | 步进 KiB | 档数 |
| --- | ---: | ---: | ---: |
| STC8A8K64D4 | 0.5 ～ 63.5 | 0.5 | 127 |
| STC32F12K54 | 0.5 ～ 53.5 | 0.5 | 107 |
| STC32G12K128 | 1 ～ 127 | 1 | 127 |
| STC32G144K246 | 2 ～ 244 | 2 | 122 |

`ircHz: 0`、`eepromKiB: 0` 和 `resetPin: "keep"` 都表示沿用芯片值。0 不会关闭 EEPROM。分区与固件共享 Flash，以上最大值只留最小程序区。固件必须实际放得下，串口和 USB 下载后端还限制 HEX 最高地址为低 64 KiB。两款 G 的 ISP 选项按分区档位编码，不能将配置文件的程序区边界字节直接发给芯片。复位脚可选 `reset` 或 `io`。重分区可能丢失数据，应事先备份。

## 查询和预览

以下 PowerShell 7 示例在可信的 STC 工程目录执行。查询档位无需打开串口，预览使用已保存的 CLI 正式构建结果。把示例 COM 口替换为已核实的本次连接。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
function Invoke-McuDevice([string[]]$Arguments) {
    $r = & $mcu --format json @Arguments | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$r.ok) { throw $r.error.message }
    $r.data
}
$choices = Invoke-McuDevice @('params','list','--part','STC32F12K54')
$choices.interfaces.uart.ircHz
$choices.interfaces.usb.eepromKiB.values
$build = Invoke-McuDevice @('artifact','info')
if (!$build.current) { throw '请先核对工程并重新 build' }
$options = @{ ircHz = 24000000; eepromKiB = 8; resetPin = 'reset' } | ConvertTo-Json -Compress
$plan = Invoke-McuDevice @('params','plan','--target','COM3','--artifact',$build.artifactId,'--input',$options)
$plan | Select-Object part, target, changes, coldStart, warning, expires
```

- `params read --target COM3 --approval RESET` 需要串口冷启动握手，结束时请求复位运行。USB 用 `probe list` 给出的 `usb:…`，检测后可能仍在 ISP。连接 Link1D 使用 `--target link1d --approval RESET`，返回寄存器和分区快照。SWD 速度不代表 CPU 主频。
- 自 dev.35 起，STC32G144K246 的 USB ISP 仅开放读取。dev.42 禁止经串口初始化切入 USB，USB 目录不再提供可写频率、分区及复位选项。BSL 7.5U 曾在擦除成功后拒绝首块写入。查询 `params list` 时检查 `interfaces.usb.readOnly` 和 `reason`。此版本不能通过 USB 恢复该型号的应用。
- Link1D 的 `target inspect --target link1d --approval RESET` 可能复位或暂停核心。结果中 `partition` 是原始分区字节，`limit` 是程序分区字节数，`eepromBytes` 为推算值。实际可访问区间为 `[begin, endExclusive)`，G 系列还保护最后 512 B。不得把整个分区长度视为可擦写长度。
- G12 只开放串口 ISP。历史备份仍可在本地列出和导出。不能经串口初始化为 USB 或 SWD。
- 对 F12K54 切换启动模式时，使用本次配置串口和独立的 JSON，例如 `{"mode":"swd","pins":0}`、`{"mode":"usb"}` 或 `{"mode":"uart"}`。SWD 引脚组 0 至 3 依次为 P3.0/P3.1、P3.6/P3.7、P1.6/P1.7、P4.3/P4.4。切换时不可同时提交其他硬件参数。成功后同步工程下载模式，按 `route.next` 重新接线、上电并复核。
- 普通选项仅作用于本次 ISP 写入，未指定的参数沿用芯片值。工程中的默认下载项保持原样，后续 GUI 下载前应核对。普通 ISP 写入可能退出仿真。
- **执行会覆盖程序。** 只有获得本次授权并核对完整预览后才调用 `params apply --plan <planId> --approval OPTIONS`。ISP 应答成功会返回 `programmed=true` 和 `verified=null`，没有独立读回证明。串口只能绑定链路并在握手时核对型号，不能区分同型号的两块板。

## STM32F103 固件与保护页

`params read --target 探针序列号` 使用 SWD 读取 ID、UID、容量和探针报告，不请求复位。STC32 的[程序区备份与恢复](CLI自动化.md)另有接口与授权限制。

1. `firmware list` 查当前型号的本地备份。`firmware backup --target 序列号` 双读主 Flash，一致后生成与编辑器共用的备份。可指定 `--range 0x起始..0x结束`，包含两端。恢复前另做一次不带范围的整片备份，保留其 `target` 和 `backupId` 作为基线。
2. `firmware compare --target 序列号@UID --backup 旧备份ID` 比较芯片与备份覆盖区。`firmware export --backup 旧备份ID --out D:\backup.hex --approval EXPORT` 校验并导出新文件，支持 HEX 和 BIN。BIN 的起始地址请看返回的 `address`。
3. `firmware restore-plan` 离线计算差异页。`--backup` 指要恢复的备份，`--baseline` 指刚才的整片备份，`--artifact` 取当前有效构建的 artifactId，用于核对工程链接边界。写入数据来自备份。`--after` 可选 `halt` 或 `run`。可用 `--range` 限定恢复字节，用 `--protect` 追加禁止擦写的区间。必须按物理整页检查，哪怕只改一个字节。
4. 经单独授权后使用 `firmware restore --plan <planId> --approval RESTORE`。执行前复核 UID 和整片内容，恢复前再次备份，合并页内其余数据，只写差异页并整片验证。遇到读保护、身份不符、基线变化或保护区冲突会停止。不会解锁或回退到全擦。

两种写入计划的有效期均为 10 分钟，执行时一次性消费。中途失败后先核对状态，不能自动重放。计划令牌包括目标和请求参数，不应公开分享。

dev.21 当时仅做了编译、隔离安装和协议模拟。后续实板记录包括 STC8 读参和改频、G12 读取分区与时钟寄存器、STM32F103 单页恢复和全片比对。STC32 的恢复写入仍需验证，详见[当前支持范围](../3.1.1/版本说明.md)。
