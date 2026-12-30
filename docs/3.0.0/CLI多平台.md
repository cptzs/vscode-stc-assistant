# STC 命令行下载与调试

> 实板验证按型号和接口记录。G144 USB Writer 写入仍受阻，见[硬件验证范围](../3.1.1/版本说明.md#硬件验证范围)。

使用同版本的 MCU Assistant 和相应品牌扩展。先读 [CLI 入口和返回格式](CLI使用.md)。STM32F103 的备份、调试与数据断点见 [F103 操作说明](CLI调试.md)。

| 目标 | 下载接口 | 独立读回 | 调试与监视 |
| --- | --- | --- | --- |
| STC8A8K64D4 | 串口 ISP | 无 | 无，串口 ISP 不提供 CPU 调试 |
| STC32G12K128 | 仅串口 ISP | 暂停 | SWD 和 USB ISP 暂停，旧备份可在本地列出或导出 |
| STC32F12K54 | 串口 ISP、USB Writer、Link1D SWD | 仅 Link1D | Link1D 源码断点、单步、变量 |
| STC32G144K246 | USB 只读。串口和 SWD 写入待验 | Link1D 仅模拟 | 本轮不启动调试 |

**验证范围**　四款 STC 通过原生 ISP 离线 HEX 检查，三款 STC32 已用模拟 Link1D 检查身份不符拦截、下载和读回。G12 当前只允许串口 ISP。

## 1. 识别工程、枚举设备、生成固件

在可信工程根目录打开 PowerShell。以下示例使用默认 VS Code 配置。函数检查退出码及 JSON 结果，任何一步失败都应停止，查明原因后重新获取当前状态。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$project = (Get-Location).Path
function Invoke-McuCommand([string[]]$Arguments) {
    $raw = & $mcu --project $project --format json @Arguments
    if ($LASTEXITCODE -ne 0) { throw ($raw -join ' ') }
    $reply = $raw | ConvertFrom-Json
    if (!$reply.ok) { throw $reply.error.message }
    $reply.data
}
Invoke-McuCommand @('version')
Invoke-McuCommand @('capabilities')
$devices = Invoke-McuCommand @('probe','list')
$devices | ConvertTo-Json -Depth 5
$build = Invoke-McuCommand @('build')
$build.files
```

`probe list` 仅枚举设备。`check` 不发布固件。新一次 `build` 会使此前的计划失效，即便再次生成了相同内容。使用当前构建返回的 `artifactId`，不得以任意 HEX 或 BIN 路径替代。

## 2. 人工核对设备后指定 $target

- **串口 ISP**　取 `$devices.ports` 里经确认的 `port`，例如 `$target = 'COM3'`。不要自动选择排在第一位的端口。写入时按板卡要求给目标重新上电。JSON 模式只在结束时输出结果，交互操作可直接使用文本模式观察握手提示。
- **USB ISP**　取 `$devices.usb` 中对应 Writer 的完整 `target`。不要拼接设备路径。串口和 USB 均沿用 `stc.download.json` 中的硬件选项。已配置的接口和端口必须相符。普通 ISP 写入可能退出 SWD 仿真。尊重用户级「仅显示系统串口」设置。
- **Link1D**　工程和芯片都应已切换到 SWD。下方识别操作会复位并暂停目标，**先获得允许**。用返回的完整标识绑定芯片身份和实际分区，换板或修改分区后重新识别。

```powershell
# 仅支持 SWD 的 STC32，允许复位后执行
$chip = Invoke-McuCommand @('target','inspect','--target','link1d','--approval','RESET')
$target = $chip.target
```

## 3. 先看计划，单独授权写入

以下 Link1D 示例不适用于 G12 或当前 G144 验收。STC32 的 Link1D 支持[程序区备份与恢复](CLI自动化.md)。串口和 USB ISP 下载前请自行留存原固件。不可把 `flash verify` 当作备份。确认工程、目标、覆盖范围和硬件参数后再写入。以下第一步不会擦写。

```powershell
$plan = Invoke-McuCommand @('flash','plan','--target',$target,'--artifact',$build.artifactId,'--after','run')
$plan | ConvertTo-Json -Depth 6
```

STC 只接受 `run`。计划有效期 10 分钟，只能使用一次。重新构建、修改输入或下载设置后请重新规划。没有得到用户明确的写入授权时，Agent 应停在预览步骤。

```powershell
# 会覆盖程序
Invoke-McuCommand @('flash','apply','--plan',$plan.planId,'--approval','WRITE')
```

STC 串口和 USB 返回下载器结果，验证字段为 null 表示没有独立读回。Link1D 保留扇区中未覆盖的字节，写入后重连校验。以下校验命令只适用于 Link1D，会复位并暂停目标。

```powershell
Invoke-McuCommand @('flash','verify','--target',$target,'--artifact',$build.artifactId,'--approval','RESET')
```

## 4. 断点与变量

`debug open` 会复位并暂停，先比对板上固件，发现不符即退出，不会补烧。以下以 STC32 示例工程中的 `ticks` 和 `main.c:10` 为例，实际使用要根据 `debug symbols` 和当前源码选择。会话 ID 属于当前工程，按临时凭据保管。每次重新暂停后必须使用新的 `stopId`。

```powershell
$d = Invoke-McuCommand @('debug','open','--target',$target,'--artifact',$build.artifactId,'--mode','reset-halt','--approval','DEBUG')
$s = $d.session
Invoke-McuCommand @('debug','symbols','--session',$s)
$monitor = Invoke-McuCommand @('watch','monitor','--session',$s,'--stop',$d.stopId,'--expr','ticks')
$bp = Invoke-McuCommand @('break','add','--session',$s,'--stop',$d.stopId,'--location','main.c:10')
Invoke-McuCommand @('debug','continue','--session',$s,'--stop',$d.stopId)
$d = Invoke-McuCommand @('debug','wait','--session',$s,'--timeout-ms','5000')
$d.frame
$d.values
```

若等待超时，目标可能仍在运行。用 `debug status` 查询，或用 `$d = Invoke-McuCommand @('debug','pause','--session',$s)` 主动暂停。重新取得暂停标识后再操作。

```powershell
Invoke-McuCommand @('break','remove','--session',$s,'--stop',$d.stopId,'--point',$bp.pointId)
$d = Invoke-McuCommand @('debug','step','--session',$s,'--stop',$d.stopId,'--kind','over')
Invoke-McuCommand @('debug','eval','--session',$s,'--stop',$d.stopId,'--expr','ticks')
$d = Invoke-McuCommand @('watch','until','--session',$s,'--stop',$d.stopId,'--expr','ticks','--steps','64')
$d | Select-Object reason,changed,before,after,steps
Invoke-McuCommand @('debug','close','--session',$s,'--stop',$d.stopId,'--leave','halt')
```

- 每个会话提供一个硬件断点位，继续运行时生效。源码行必须存在实际机器指令。`debug stack` 仅提供当前帧。
- `debug step` 支持 `instruction`、`into`、`over`。`watch monitor` 最多保留 16 项，在暂停时取值。`watch until` 用单步检查数值变化，每次 1 至 512 步，约 5 秒预算。它会影响时序，无法捕获同值写入或两次读取之间的短暂变化。`step-limit` 表示本次预算已用完。
- STC32 使用本次编译得到的固定地址符号、数组元素、PC、edata 和 xdata。请使用调试映射中列出的变量。
- 明确调用 `debug close`，按授权选择 `--leave halt` 或 `--leave run`。会话空闲 10 分钟后释放资源，释放探针不保证 CPU 自动运行。超时或断开后应重新确认目标状态。
