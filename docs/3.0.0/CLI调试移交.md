# 在 VS Code 和 CLI 之间移交调试 · dev.33

适用于 STM32F103、STC32 Link1D 的共享调试会话。STC8 串口 ISP 没有 CPU 调试。双方需使用同一台电脑、同一用户、同版核心和品牌组件、同一工程目录。以下命令在工程根目录的 PowerShell 7 执行。

## 从 VS Code 交给 Agent

1. 在单片机开发助手工具栏的 **…** 菜单选择 **启动可移交调试**。也可在设置中启用 `mcuAssistant.sharedDebug`，之后用 F5 启动。**启动新会话会按工程设置编译、连接设备，可能复位和覆盖程序。** 已经在普通 C/C++ 或旧 Link1D 调试器中运行的会话无法中途切换后端。
2. 暂停到要交接的位置。用 **共享监视与断点** 添加需要带给 Agent 的变量。VS Code 原生“监视”窗口的临时表达式只在当前编辑器求值。
3. 在调试工具栏点 **移交调试给 CLI**。确认后复制的一次性凭据有效期为 60 秒。只把它交给可信的接收方。等 CLI 接管成功再关窗。不要把凭据、会话标识放入工程、共享日志或聊天记录。
4. 在本机终端运行以下命令。`--ticket -` 从标准输入读取凭据，不把明文放进命令历史。接管后使用新返回的 `session` 和 `stopId`。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$reply = Get-Clipboard -Raw | & $mcu debug accept --ticket - --approval HANDOFF --format json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$reply.ok) { throw $reply.error.message }
$session = $reply.data.session
$stop = $reply.data.stopId
$hostPid = $reply.data.hostPid
$reply.data | Select-Object part,owner,origin,hostPid,targetState,frame,values,artifact
& $mcu debug resources --session $session --format json
```

使用自定义 VS Code 配置时，先从本配置的 CLI 注册信息取得正确的 `$mcu` 路径。接收命令转移控制权并返回当前状态。继续运行、单步或关闭目标前，核实允许的操作。移交授权只代表同意换人控制，不能用来授权下载、恢复或另开调试连接。

## 退出并重新打开 VS Code

1. 建议用独立 PowerShell 窗口或外部 Agent 接收会话。在编辑器集成终端里接收时，关闭编辑器可能同时关闭终端，导致调用者丢失内存中的会话凭据。
2. 确认 `owner` 为 `cli`、`targetState` 为 `halted`，再退出 VS Code。`origin` 是最初的启动方，移交后仍可为 `gui`。不要通过任务管理器结束调试宿主或调试工具。
3. 在同一工程目录使用原会话凭据核对，进程号和暂停标识应与接管时一致。若已经单步或继续运行，请使用最新暂停标识。

```powershell
$state = & $mcu debug status --session $session --format json | ConvertFrom-Json
if (!$state.ok -or $state.data.hostPid -ne $hostPid -or $state.data.owner -ne 'cli') {
    throw '核对宿主状态，不要自动重新连接或写入'
}
$state.data | Select-Object hostPid,targetState,frame,values,idleTimeoutSeconds
& $mcu debug resources --session $session --format json
```

4. 重新用同一 VS Code 配置打开原工程。在 **查看后台任务与调试会话** 中检查宿主 PID。窗口就绪后再由 CLI 生成移交凭据，按下节接收。窗口不会自动抢回控制权。

## 从 CLI 交回 VS Code

可以使用上一步接手的会话，也可以从 [debug open](CLI调试.md) 已建立的会话开始。确认暂停后重新查询当前暂停标识。若有正在运行的测试、调试任务、采样或等待操作，先等它结束。已启动事件或 SWO 采集时先执行 `trace stop`。

```powershell
$state = & $mcu debug status --session $session --format json | ConvertFrom-Json
if (!$state.ok -or $state.data.targetState -ne 'halted') { throw '先核对目标，暂停后再移交' }
$grant = & $mcu debug offer --session $session --stop $state.data.stopId --approval HANDOFF --format json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$grant.ok) { throw $grant.error.message }
$grant.data.ticket | Set-Clipboard
```

回到同一工程的 VS Code，从工具栏 **… → 接收 CLI 调试** 粘贴凭据。也可从 **查看后台任务与调试会话** 选中等待接收的会话。无需再点 F5。VS Code 会打开新的调试窗口，停在接手时的指令位置。

## 移交期间发生了什么

- 始终由最初的会话宿主持有探针。移交本身不复位、不擦写、不继续运行，不启动第二个 GDB。共享调试和 CLI 调试都在独立进程运行。**空闲 10 分钟后会释放会话，目标 CPU 可能仍暂停**，打开任务列表或只读观察不会续期。需要保持时，可由当前控制端定期执行 `debug status`。结束后及时主动关闭调试。宿主退出、系统重启或设备断开后无法复活原现场。
- 移交期间，原控制端可以查状态和撤销。GUI 选择 **撤销调试移交**，CLI 使用 `& $mcu debug revoke --session $session`。到期未领取时控制权留在原端。领取只允许成功一次，旧会话凭据和旧暂停标识同时失效。
- 后台保留源码断点、函数断点、硬件观察点和已注册的共享监视项。接管时按现有会话为准。编辑器里与当前会话不一致的旧断点须手动重新勾选，防止初始化时覆盖 CLI 的断点。通过 **共享监视与断点** 管理继承的调试点。
- 共享模式使用内置调试适配器。STM32 支持当前栈帧的局部变量和单步跳出。STC32 提供当前帧、单个硬件断点和停机变量查看。条件断点、数据断点和跟踪能力以 `capabilities` 为准。普通调试器中的所有高级界面不一定可用。
- GUI 构建的 `artifact` 绑定本次会话，可用于 `workflow run` 和 `test run`。它不会生成 CLI 下载授权或替换已有 CLI 构建记录。新下载仍要正式 `build`、规划和单独确认。
- `debug list` 与 `debug observe --job ID` 只查询公开状态，不返回可接管的凭据。遇到超时或断连时先核对当前控制端和目标状态。不要自动重启、烧录或复位。调试期间修改固件或相关源码可能导致移交被拒绝。

## 验证范围

`测试/CLI调试移交.cjs` 覆盖两类平台、两种起始控制端、并发领取、撤销、过期、旧凭据、错误工程、暂停标识、断点和监视项。`tools/test-handoff.ps1` 将同版 VSIX 解包到隔离目录，以开发扩展方式加载，使用模拟设备测试真实调试窗口与 CLI 进程，核对第一个编辑器进程完全退出后仍可以单步，第二个窗口能找到原宿主并接回暂停现场，最终由关闭调试释放宿主。`测试/CLI独立宿主.cjs` 另测启动取消、受保护写入、源码变动和两类模拟驱动。测试不连接开发板。实板验收需另行逐块核对器件、接线、备份和允许操作。
