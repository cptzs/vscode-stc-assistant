# MCU Assistant for VS Code

**3.1.1 本机正式版** · Windows x64 · VS Code 1.106+

公共核心提供工程树、工具栏、开发环境管理、串口助手和 CLI。只使用串口助手时可以单独安装核心。

1. 在 VS Code 的扩展面板选择 **… → 从 VSIX 安装**，先安装 MCU-Assistant。
2. 打开左侧 **单片机开发助手 → 开发环境管理中心 → 安装本地 VSIX**，按需安装同一版本的 STC-Assistant、STM-Assistant，可以同时安装。
3. 重新加载窗口，点击工具栏底部，选择 STC 或 STM32F1，按需勾选后点击 **在线安装并缓存**。打开工程源文件，按 **F7** 编译。

离线使用时，先在联网电脑上勾选已缓存组件，确认有权提供所选资源，点击 **导出离线包**。在目标电脑安装同版核心和所需品牌 VSIX 后，在管理中心点击 **打开离线包 → 导入并安装**。Microsoft C/C++ 扩展另行安装。

工具栏的“…”菜单提供 **启动可移交调试** 和 **接收 CLI 调试**。普通 F5 会话无法中途切换。需要交接时先以共享模式启动，暂停后移交断点、共享监视和当前现场。接管成功后可以关闭原窗口。退出调试请核对程序运行状态。

**Ctrl+F7** 编译下载，**F5** 调试。两者都可能写入芯片，请先核对工具栏的工程与目标。

自动化测试可在 CLI 运行 `agent guide --goal test --format json` 查看流程。核心支持串口收发断言、批量用例和离线 HTML 报告，固件运行和断点测试还需要同版品牌组件与已授权的调试会话。

从三组件开发版升级时，请同步更新所有已安装组件并重新加载窗口。2.x 单包不能与本版混装。请保留旧工程和备份，旧版专用配置不会自动导入。

## 命令行与 Agent

随附 CLI 使用 `mcu/1` 协议，提供 124 条命令。用 `schema --format json` 查看完整定义，具体可用范围以工程的 `capabilities` 为准。Windows x64 版在本地可信窗口激活时自动注册 CLI。默认 VS Code 配置使用下方路径，其他配置可在命令面板运行「单片机开发助手：复制 CLI 命令」。不修改系统 PATH。保留 VS Code 安装即可在关闭编辑器后运行。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
& $mcu version --format json
& $mcu agent guide --goal build --format json
& $mcu doctor --goal build --format json
& $mcu project info --format json
& $mcu project files --format json
& $mcu check --format json
& $mcu build --format json
```

构建历史与内存分析 可用 `agent guide --goal analyze` 查看步骤。CLI 正式构建会在本机按工程保留最近的固件映像和占用记录。

环境管理 支持离线诊断、按需安装与导入导出。使用 `schema --format json` 查询本版本实际命令。

工程管理支持新建、导入、文件分组与编译配置。修改前先预览，核对后用 `--apply <planId>` 应用。请按上方完整路径调用，避免运行系统同名的 `mcu` 工具。

在可信工程根目录或源码子目录运行，也可加 `--project 'D:\Projects\Demo'`。检查和编译会执行工程构建规则。使用已保存文件和当前工程配置，不弹窗、不自动安装依赖。STM32 单文件快检用 `check --file Src/main.c`，路径相对工程根目录。加 `--input -` 可从标准输入传完整 UTF-8 C 源码，无需修改原文件。用 `capabilities --project .` 查看支持项。退出码为 0 才表示成功，正式产物以 `build` 返回的路径为准。

串口 CLI 可单独使用。`serial list` 查看端口，`serial open` 打开会话，`serial exchange` 发送并等待指定回应。仅接收时选择 `--approval READ`。可先用模拟端口 `LOOP` 验证脚本。

CLI 提供 JSON 调试任务。`workflow check` 离线预览，`workflow run` 在已授权的暂停会话内设置断点、采集变量并生成断言报告。可用 `workflow status` 查看进度，`workflow cancel` 请求停止。

STM32F103 的 DAPLink 已有实板记录。ST-LINK/V2 和 ST-LINK/V2-1 的 SWD 下载与调试仍待实板验收。多探针时请使用 `probe list` 返回的完整目标标识。CLI 写入前先备份并绑定芯片，`flash plan` 仅预览，`flash apply` 会覆盖固件。

**STC8A8K64D4 和 STC32G12K128 仅用串口 ISP**。G12 的 SWD 和 USB 已暂停。STC32F12K54 使用兼容编译配置，Link1D 有早期实测记录。**STC32G144K246 的 USB 只读**，暂不建议对该型号执行写入、切换模式或调试。

用 `schema --command "params read" --format json` 核对命令影响与接口要求。Link1D 读取可能复位或暂停，调试继续会运行固件。核实身份与授权后再操作。

工具路径使用环境中心配置的用户级设置及本机工具发现，窗口内的临时配置独立。STM32 Debug 可通过 `build --events on` 显式加入 Event Recorder，再用 `irq list`、`irq add` 和 `trace` 系列命令查看中断与事件。
