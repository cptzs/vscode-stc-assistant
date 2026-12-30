# MCU Assistant CLI · 3.1.1

> **dev.44**　STC32G12K128 暂停 SWD 和 USB ISP，仅保留串口 ISP。旧工程请在「下载模式」中明确选择串口并保存。 以 `capabilities` 和 `params list` 的型号结果为准。

STM32F103 的 GUI 和 CLI 可以[选择 CMSIS-DAP、ST-LINK/V2 或 V2-1](CLI调试.md#选择探针)。

[双向调试移交](CLI调试移交.md)　[源码、后台任务和流水线](CLI自动化.md)　[串口与固件测试套件](CLI测试套件.md)　[自动化调试任务](CLI调试任务.md)　[中断和事件跟踪](CLI中断与事件.md)　[寄存器、内存、反汇编、条件断点与故障分析](CLI高级调试.md)　[硬件参数与固件恢复](CLI硬件参数与恢复.md)　[构建历史与内存分析](CLI构建历史.md)　[Agent 指南与环境管理](CLI能力与环境.md)　[命令表](CLI命令表.md)　[串口助手 CLI](CLI串口.md)　[工程管理与预览写入](CLI工程管理.md)　[STM32F103 下载与调试](CLI调试.md)　[STC 操作说明](CLI多平台.md)　[接口初稿](Agent-CLI.md)　[验证范围](../3.1.1/版本说明.md#硬件验证范围)

> **设备操作前**　dev.42 的 `effects` 汇总可能的影响，`effectsByInterface` 逐项列出适用接口、行为和所需参数。`params read` 在 Link1D 上会请求复位，STM32 SWD 双读不请求复位。`debug continue` 会恢复执行。请核实目标和授权后再操作。G144 USB 仅读取。

串口 `params read`、`flash apply`、`params apply` 成功后可以读取 `data.uart`，包括复位等待与释放、唤醒次数、分帧及 BSL。见 [dev.43 时序说明](dev.43-握手同步.md)。

## 安装与发现

Windows x64 安装公共核心 VSIX 及同版品牌组件，在本地可信 VS Code 窗口激活后自动注册。默认 VS Code 配置使用 `%LOCALAPPDATA%\MCU-Assistant\cli.json`，其中 `exe` 指向入口。独立配置将入口放在该配置的核心扩展存储目录下，避免互相覆盖。用命令面板的 **单片机开发助手：复制 CLI 命令** 获取准确路径或重新注册。

保留安装的 VS Code 和对应组件。启动器借用注册时的 VS Code 运行时，不要求启动窗口、另装 Node、Python 或修改 PATH。移动或更新 VS Code 后请先让扩展重新激活。若系统策略阻止启动，核对 `mcu-assistant.exe` 与 VS Code 的拦截记录。程序未启动时可能只有系统错误，没有 JSON。

## 交给 Agent 的调用示例

使用 PowerShell，在工程根目录或任一工程子目录执行。也可将 `$project` 改为绝对路径。请只对可信的项目运行检查和编译，CMake 构建脚本会执行工程定义的命令。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$project = (Get-Location).Path
& $mcu version --format json
& $mcu --project $project capabilities --format json
& $mcu --project $project project info --format json
if ($LASTEXITCODE -ne 0) { throw '请检查工程目录与组件版本' }
& $mcu --project $project check --format json
if ($LASTEXITCODE -ne 0) { throw '检查失败，请读取诊断后再构建' }
$reply = & $mcu --project $project build --format json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$reply.ok) { throw $reply.error.message }
$reply.data.files
$reply.data.memory
```

| 命令 | 行为 |
| --- | --- |
| `help`、`version` | 参数用法、核心版本和实际运行时版本 |
| `capabilities` | 不传工程时列出已注册的品牌与版本，指定 `--project` 时列出该工程支持的操作。支持项不代表工具链已部署 |
| `project info` | 自传入目录向上寻找最近的工程。相同目录同时存在两种描述文件时拒绝猜测。返回磁盘上的实际型号、平台和工程元数据 |
| `check` | 整工程检查，含编译及链接。不会把检查产物当成正式下载映像 |
| `check --file Src/control.c` | STM32 的单个 C 编译单元。使用当前 CMake 配置的编译数据库和 Arm GCC 语法检查，路径相对工程根。头文件通过引用它的 C 文件或整工程检查 |
| `build` | 在独立目录生成产物并返回路径、占用与内容指纹。`--profile Debug` 等参数用来断言工程当前配置，不自动切换配置 |

STC 使用官方编译器检查包含所选 C 文件的整工程快照，可能同时返回其他文件的诊断。以上两类工程均可用 `--input -` 从管道接收一份完整 UTF-8 源码，代替这一次的磁盘输入。使用文件自身的头文件搜索路径。不要将变更片段或 JSON 补丁作为完整源文件传入。后续整工程 `check` 与 `build` 仍读取已保存文件。

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new()
$source = Get-Content -LiteralPath '.\Src\control.c' -Encoding UTF8 -Raw
$source | & $mcu --format json check --file Src/control.c --input -
```

## 返回值与限制

- `--format json` 标准输出为一个 `mcu/1` 对象。成功读取 `data` 和 `data.diagnostics`，失败读取 `error.code`、`error.message`、`error.details.diagnostics` 和末段日志。行列从 1 开始，未知位置为空。参数错误退出 2，组件或工具缺失 3，工程问题 4，构建错误 5，工程忙 6，缺少授权 7，通信失败 8，环境部署失败 9。启动器或系统启动失败另行处理。
- STM32 的 `CLI-Check`、`CLI-Build` 目录位于 `build\<型号>\` 下，按工程配置再分目录。STC 使用已部署并校验的官方 0.93 工具，正式产物在 `build\CLI-Build`。同一个工程不允许并发 CLI 构建。请按 `data.files` 取本次产物，失败时不可使用旧文件。`artifactId` 是当前输出内容的指纹，`buildId` 标识单次构建。历史查询、比较与本地 HEX / BIN 导出见[构建历史说明](CLI构建历史.md)。
- 工具来自品牌组件的用户级路径设置和本机工具发现。CLI 不读取未保存编辑、临时窗口设置或 F5 的事件记录开关。已有工程若使用自定义 CMake 缓存变量，需核对实际变体。本页的工程识别、检查和编译命令不会操作串口、探针或开发板。
- 开发者可用 `.\test.ps1` 运行回归测试。`.\tools\test-cli.ps1 -Packages '.\dist\3.1.1' -Project 'D:\Projects\F103Demo'` 会在临时 VS Code 配置中安装三个 VSIX，结束测试窗口后调用注册的 CLI，核对工程识别、正常和错误源码、完整检查、编译产物与源文件散列。
