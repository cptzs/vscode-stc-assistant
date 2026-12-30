# MCU Assistant 自动化开发与回归 · 3.1.1

> **dev.44**　STC32G12K128 暂停 SWD 和 USB ISP，仅保留串口 ISP。旧工程请在「下载模式」中明确选择串口并保存。 以 `capabilities` 和 `params list` 的型号结果为准。

先在可信工程运行 `version`、`project info`、`capabilities`。根据 `schema --command "命令名"` 核对当前安装版本的参数。124 条命令分属不同平台。本机安装方法见 [CLI 使用说明](CLI使用.md)，全部命令见[命令表](CLI命令表.md)。

## 第一次跑通离线回归

在 STM32F103RCT6 的工程根目录打开 PowerShell 7。把 [pipeline.example.json](cli/pipeline.example.json) 放到当前目录。其他型号将顶层 `part` 改成 `project info` 返回的实际型号。示例仅在进程内使用 LOOP，不打开真实串口、不连接调试器。它会编译当前工程，因此只在可信目录运行。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$file = (Resolve-Path -LiteralPath '.\pipeline.example.json').Path
$plan = & $mcu pipeline check --file $file --format json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$plan.ok) { throw $plan.error.message }
$plan.data | Select-Object part,steps,approval,expires
```

核对目标、步骤和授权。仅对上面的 LOOP 示例执行以下代码。计划 10 分钟内有效，使用一次后需重新预览。

```powershell
$id = [guid]::NewGuid().ToString('N')
& $mcu pipeline run --file $file --plan $plan.data.planId --serial-access TX --approval TX --format jsonl --out ".\$id.json" --html ".\$id.html"
if ($LASTEXITCODE -ne 0) { throw '查看最后一条 result 的 error 和已生成的报告' }
& $mcu report export --file ".\$id.json" --out ".\$id-copy.html"
```

[阅读示例报告](cli/pipeline.example.html)。报告文件须为新路径，HTML 可离线打开。示例中 4 次测试包含重复 2 次的 UTF-8 回显、HEX 帧、GBK 回显。不要把回环结果当成固件通讯结果。`report export` 也可以转换已有的测试套件、调试任务报告。

## 查看和修改代码

- `source symbols --query main`、`source references --symbol tick` 用于查找声明、定义、引用和调用候选。词法索引过滤字符串与注释，不能区分所有宏展开、条件编译和同名局部变量。
- `source read --file main.c --line 1 --count 30` 返回磁盘文本、散列、编码和占用状态。坐标从 1 开始，列按 UTF-16 码元计数，终点不包含。`source diff` 和 `source edit` 接收 UTF-8 JSON 文件或标准输入 `-`。示例变更在第 2 行开头插入一行注释。
- `source edit` 只允许修改工程内登记的 C 文件与头文件。保留 UTF-8 BOM 和换行方式，存在 CubeMX USER CODE 区时限定在区内。在已激活的开发助手窗口中，编辑器对未保存文件发出占用信号。其他编辑器的未保存内容不可见，磁盘变更仍会导致原预览失效。源码应用后应重新编译，失败不会自动撤销用户确认的编辑。

```powershell
$src = 'main.c'
$s = & $mcu source read --file $src --format json | ConvertFrom-Json
if (!$s.ok -or $s.data.dirty) { throw '先核对路径和编辑器状态' }
'{"edits":[{"start":{"line":2,"column":1},"end":{"line":2,"column":1},"text":"// TODO\n"}]}' |
    Out-File -LiteralPath '.\change.json' -Encoding utf8 -NoClobber -ErrorAction Stop
$change = @('--file',$src,'--base',$s.data.hash,'--input','.\change.json')
$preview = & $mcu source diff @change --format json | ConvertFrom-Json
if (!$preview.ok) { throw $preview.error.message }
$preview.data
# 核对通过再执行下一行
& $mcu source edit @change --apply $preview.data.planId --format json
```

`check --file main.c --input -` 接收**完整 UTF-8 源文件**。STM32 使用 Arm GCC 和 CMake 编译数据库，`configure` 可单独刷新。STC 在整工程快照替换选中的文件后运行官方编译器。`validation` 分别为 `translation-unit` 和 `project-overlay`。两类平台都不覆盖原文件。需要链接验证时运行整工程 `check`。

STC 的 `source generate` 复用界面生成器，返回片段、示例或模块内容，写入工程仍需独立操作。以下为延时模块示例。

```powershell
'{"hz":24000000,"delay":{"value":1,"unit":"ms","factor":1}}' |
    & $mcu source generate --peripheral delay --style module --input - --format json
```

## 跟踪任务和调试会话

对支持进度的命令使用 `--format jsonl`。按 `seq` 递增读取 `progress`，根据最后的 `result.ok` 和退出码判断成功。`job list`、`job status --job ID --since 0` 可以从另一个终端查记录。`job cancel --job ID` 只向可取消任务请求停止。构建可中止，流水线在安全边界检查停止请求，正在擦写的设备需等待操作返回。测试和调试任务另有 `test cancel`、`workflow cancel`。

VS Code 的 **单片机开发助手：查看后台任务与调试会话** 使用同一配置下的任务记录。`debug list`、`debug observe --job ID` 只读最近一次快照，不对探针发命令。持有会话的客户端可用 `debug resources --session ID` 查断点和观察资源。暂停后可用一次性凭据[双向移交控制权](CLI调试移交.md)。

## 流水线、备份和授权

配置只接受固定字段和预定义阶段，不能嵌入脚本或授权字符串。`pipeline check` 只预览，运行时会复核输入。任何授权都要与本次预览一致。

| 场景 | 配置和行为 |
| --- | --- |
| 本地检查和构建 | 必填 `version: 1` 和 `part`，可选 `name`、`edit: {file,base,edits}` 以及 [suite](CLI测试套件.md)。有修改时 `--edit` 使用预览返回的变更标识。 |
| 连接设备 | 先单独构建，绑定 `artifact` 和 `target`，设备流程不接受源码修改。STM32 使用探针序列号和 UID，STC32 调试使用 Link1D。 |
| 下载 | `flash.after` 可按平台选 run 或 halt，单独授予 `--write WRITE`。STM32 可配置保护区 `flash.protect` 和成功后的恢复状态 `flash.restore`。恢复另需 `--restore RESTORE`。 |
| 调试和测试 | 调试套件需要 `mode` 和 `--debug DEBUG`。串口打开用 `--serial-access READ` 或 `TX`。套件使用 `--approval`，按预览单独确认读取、发送、运行等动作。 |
| 失败处置 | 失败时不自动重试、不追加恢复写入。查看 `error.details.pipeline` 和可用的 `error.details.recovery`，核实设备状态后再决定是否恢复。会话凭据不写入共享报告。 |

STM32 的自动恢复只在前面步骤成功后执行，使用写入前备份和恢复前新基线。STC32 需要单独执行备份和恢复。STC32 的 `firmware backup` 与 `firmware compare` 通过 Link1D 复位读取，需要 `--approval RESET`。STM32 的对应命令使用 SWD 双读，默认不请求复位。两者都需先确认可以接入设备。`firmware restore-plan` 需要 `--target`、原始 `--backup`、当前 `--baseline`、`--artifact` 和 `--after`。核对后才可 `firmware restore --plan ID --approval RESTORE`。

- STC32 只支持 Link1D SWD 可访问程序区，排除 EEPROM、保留区和受保护尾页。STC8 串口 ISP 不提供独立读回和 CPU 调试。
- STC32 不备份硬件选项或 EEPROM。`target reset` 仅用于 STM32，需明确目标、复位后状态和 RESET 授权。
- STM32F103 的可选 SWO 与 ITM 端口 0 见[事件跟踪](CLI中断与事件.md)。[硬件参数和恢复](CLI硬件参数与恢复.md)及[多平台说明](CLI多平台.md)列出了接口差异。

## 联合实测清单（dev.33 离线基线）

> 下表保留 dev.33 当时的离线和待实测状态。之后 STM32F103 DAPLink 的双端下载与调试移交、STC8 的串口 ISP/串口、STC32G12K128 的受限 SWD 闭环等已取得实板证据，另有 G144 等仍未闭环；当前结果统一见[硬件验证范围](../3.1.1/版本说明.md#硬件验证范围)。

| 对象 | 已做的离线检查 | 待实板确认 |
| --- | --- | --- |
| STM32F103RCT6 | GCC 构建、语法错误、调试流程模拟、ITM 本机数据流 | 分别用 DAPLink 和 ST-LINK/V2 核对身份、保护页、备份、下载、断点、DWT、故障现场、可选 SWO、恢复后逐页比对 |
| STC8A8K64D4 | 官方编译器、串口 LOOP | 冷启动、ISP 下载、串口释放及 230400 实际固件回显 |
| STC32F12K54、G12K128 | 官方编译器、程序区与 HEX 模拟 | Link1D 身份与分区、下载、变量和断点、恢复读回 |
| STC32G144K246 | 官方编译器、程序区与 HEX 模拟 | 仅核对参数。后续发生 USB 擦除后首块失败，暂停写入与恢复 |

实板测试前逐块核对型号、接口、允许操作和备份恢复范围。模拟结果不代表量产可用。
