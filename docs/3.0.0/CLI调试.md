# CLI 下载、断点与变量监控 · 3.1.1

> 新增功能见 [dev.22 高级调试](CLI高级调试.md)。下文的实板记录仅覆盖 dev.12 功能。

STM32F103 可选 CMSIS-DAP、ST-LINK/V2（0483:3748）和 ST-LINK/V2-1（0483:374B）。三者共用 OpenOCD、Arm GDB、固件校验和[调试移交](CLI调试移交.md)。两种 ST-LINK 均需实板验收。

## 选择探针

- GUI 在 **下载调试 → 调试器 · SWD** 刷新探针，按类型和序列号选择，保存后再检测目标。仅连接一支时可用自动选择。两支都可插在电脑上，同一块目标板每次只接一支探针。更换前先结束原会话，断电后换线，重新检测。
- CLI 用 `probe list` 查看 `type`、`usbSerial` 和 `target`。后续命令原样传入所选条目的 `target`。CMSIS-DAP 沿用原序列号，ST-LINK/V2 的标识带 `STLINK-3748-` 前缀，V2-1 的标识带 `STLINK-374B-` 前缀。只选择父设备，忽略虚拟串口和存储接口。序列号缺失或重号的条目带 `problem`，禁止自动选用。探针断开不会切换到另一支。
- ST-LINK/V2 使用 [OpenOCD 原生 ST-Link 驱动](https://github.com/openocd-org/openocd/blob/master/tcl/interface/stlink.cfg)，需要 V2J24 或更新固件。使用开发环境管理中心提供的 OpenOCD。检测时显示实际报告的版本、时钟及目标信息。检查失败时先核对驱动、序列号、供电与占用，插件不会更改驱动或升级探针固件。
- Event Recorder 和 DWT 可直接通过 SWD 使用。SWO 还需目标和[探针固件支持](https://github.com/openocd-org/openocd/blob/master/src/jtag/drivers/stlink_usb.c)、实际引出的 SWO 输入和独立连线。显示可尝试并不代表已有数据，未收到时核对时钟和 ITM 端口 0 输出。

## 先确认硬件状态

- 提前在开发环境管理中心安装 Arm GNU、CMake、Ninja、OpenOCD。使用 Arm GCC 同目录的 GDB 和 OpenOCD 配套脚本。CLI 使用本地用户级配置和工具发现，不借用 GUI 窗口中的临时设置。关闭占用同一探针的其他程序。
- 以下片段要按需逐段执行。`firmware backup` 会接入板子读取主 Flash，`flash apply` 会复位并写入，`debug open` 会停止 CPU。接有电机等执行器时需先确认可安全暂停、复位和运行。没有操作者授权时不要传写入或调试确认参数。`--approval` 是显式操作确认，不提供身份认证。
- 把工程路径改为自己的测试工程。以下示例以 `Core/Src/main.c` 内有 `next_count` 和 `ticks` 的测试程序为例。请检查实际的源码行号。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$project = (Get-Location).Path
function Invoke-McuCommand {
    param([string[]]$Parameters)
    $raw = & $mcu --format json --project $project @Parameters
    if ($LASTEXITCODE -ne 0) { throw $raw }
    ($raw | ConvertFrom-Json).data
}
Invoke-McuCommand @('capabilities')
$build = Invoke-McuCommand @('build','--profile','Debug')
if (!$build.downloadable) { throw $build.downloadIssue }
Invoke-McuCommand @('probe','list')
```

## 从备份到下载

先核对探针，再读取两遍整片主 Flash 并比较。经校验的备份与图形界面共用历史记录。请保存返回的 `backupId`、`file` 和 `sha256`。返回的 `target` 是探针标识和 UID 的组合。不要凭设备列表顺序选板，不要把完整 UID 或调试会话标识公开。

```powershell
$backup = Invoke-McuCommand @('firmware','backup','--target','替换为 probe list 中对应的 target')
$target = $backup.target
$plan = Invoke-McuCommand @('flash','plan','--target',$target,'--artifact',$build.artifactId,'--after','halt')
$plan.range
```

预览只读取本地数据。核实应用区和擦除页，包括最后一个不满页的范围。可在计划中追加 `--protect 0x0803F000..0x0803FFFF`，地址为闭区间。对 F103 示例工程，链接脚本把应用区限制在前 252 KiB。这个额外范围不能放宽链接脚本的限制。CLI 仅做按页下载，目标频率请求为 1 MHz，不提供整片擦除和解除读保护。

**写入步骤**。仅在拿到授权并核对上面的计划后执行。`halt` 下载后复位暂停，`run` 会启动程序。计划有效期 10 分钟，执行前消费一次。重新构建、输入文件或映像变化后需重新规划。执行时再次自动备份，核验 UID 和板内内容，写入后逐字节读回。失败后先查状态和备份，不能直接重复写入。

```powershell
$written = Invoke-McuCommand @('flash','apply','--plan',$plan.planId,'--approval','WRITE')
$written.verified
Invoke-McuCommand @('flash','verify','--target',$target,'--artifact',$build.artifactId)
```

`flash verify` 可单独核验映像范围，仅读取。恢复原程序使用 [固件管理](固件管理.md) 的备份历史，核对 UID、文件散列和变更页。备份不含选项字节、外置存储或 RAM。

## 调试会话

`debug open` 不烧录。`halt` 请求暂停当前程序，`reset-halt` 请求复位暂停。两者都先核对芯片身份并检查板上的固件与本次构建是否一致。校验出错时目标可能已经暂停。会话独占探针，关闭前无法同时写板。`--live on` 只在需要运行中采样时添加，会额外启用本机回环地址上的 OpenOCD Tcl 端口。仅在受信任的本机使用。

```powershell
$s = Invoke-McuCommand @('debug','open','--target',$target,'--artifact',$build.artifactId,'--mode','reset-halt','--approval','DEBUG','--live','on')
$sid = $s.session
$bp = Invoke-McuCommand @('call','add','--session',$sid,'--stop',$s.stopId,'--function','next_count')
Invoke-McuCommand @('debug','continue','--session',$sid,'--stop',$s.stopId)
$s = Invoke-McuCommand @('debug','wait','--session',$sid,'--timeout-ms','5000')
$s.frame
Invoke-McuCommand @('debug','stack','--session',$sid,'--stop',$s.stopId)
Invoke-McuCommand @('debug','locals','--session',$sid,'--stop',$s.stopId)
Invoke-McuCommand @('break','remove','--session',$sid,'--stop',$s.stopId,'--point',$bp.pointId)
```

- 每次暂停产生新的 `stopId`，继续后旧值立即失效。`debug status --session ID` 查看当前状态。等待接受 1–60000 ms，超时不暂停也不继续目标。`debug pause --session ID` 主动暂停。
- 源码断点用 `break add --session ID --stop STOP --location Core/Src/main.c:17`，检查 `resolved` 确认实际位置。函数断点用 `call add`。`break list` 显示该会话的点。`debug step --session ID --stop STOP --kind into` 支持 `into`、`over`、`out`、`instruction`。单步后用新返回的暂停标识。
- 一次只允许一个控制者操作。每次命令结束后独立工作进程继续持有调试状态。10 分钟无请求会释放会话，不主动复位或恢复执行。意外断开时不要假定目标状态。

## 变量值、变化中断与运行中采样

```powershell
Invoke-McuCommand @('debug','eval','--session',$sid,'--stop',$s.stopId,'--expr','ticks')
$monitor = Invoke-McuCommand @('watch','monitor','--session',$sid,'--stop',$s.stopId,'--expr','ticks')
$point = Invoke-McuCommand @('watch','add','--session',$sid,'--stop',$s.stopId,'--expr','ticks','--access','change')
Invoke-McuCommand @('debug','continue','--session',$sid,'--stop',$s.stopId)
$s = Invoke-McuCommand @('debug','wait','--session',$sid,'--timeout-ms','5000')
$s.values
$s.gdbReported
Invoke-McuCommand @('watch','remove','--session',$sid,'--stop',$s.stopId,'--point',$point.pointId)
```

`watch monitor` 在每次停下后刷新，最多 16 项。支持变量、结构体字段、常量数组下标，拒绝赋值和函数调用。`watch add` 使用硬件观察点，`change` 表示值变化，`read` 表示读取，`access` 表示读写访问。相同值写入不保证触发变化断点。观察地址只支持 SRAM 中自然对齐的 1、2、4 字节对象。硬件点和实时采样都固定在设置时的地址，应使用生命周期稳定的静态或全局对象。不能据此判断 DMA 是否写入。

命中时 `values` 是本次暂停后读取的值，`gdbReported` 是调试器报告。源码和数据断点相邻时，调试器的旧值可能是上一次报告的值。访问后的 PC 也可能落在下一条语句。排查写入者时，单独启用数据观察点，结合调用栈验证。

```powershell
Invoke-McuCommand @('debug','continue','--session',$sid,'--stop',$s.stopId)
try {
    $series = Invoke-McuCommand @('watch','stream','--session',$sid,'--expr','ticks','--period-ms','80','--duration-ms','800')
    $series.samples
} finally {
    $s = Invoke-McuCommand @('debug','pause','--session',$sid)
}
Invoke-McuCommand @('debug','close','--session',$sid,'--stop',$s.stopId,'--leave','halt')
```

`watch stream` 在目标运行中对已登记对象做限时采样，返回相对毫秒和原始无符号整数。周期至少 20 ms，时长最多 30 秒。可能漏过两个样本之间的变化。`debug close` 需要在暂停状态执行，`--leave halt` 请求保持暂停，`--leave run` 明确请求运行。返回值是请求的退出状态，断开后需要另行确认实际行为。

## RCT6 实测记录

- 独立 STM32F103RCT6、Horco CMSIS-DAP v2。测试程序只更新 RAM 变量。写入 696 字节，仅覆盖第 0 页。下载后自动读回与独立校验均通过。
- 函数入口 `next_count(value=21)`，调用者为 `main` 第 15 行。源码断点第 17 行。验证了进入、跳出、逐语句单步、继续、手动暂停、栈、参数和变量读取。
- 独立观察 `ticks` 从 21 到 28，分别命中变化、读和读写观察点。运行中以 80 ms 周期请求 800 ms 采样，得到 10 个样本。探针占用与过期暂停标识均被拒绝。
- 使用原有固件管理后端按差异恢复 1 页。复位运行后再读取 262144 字节，与测试前整片备份完全一致。F103 示例工程 只做编译与离线预览，没有写入测试板。
