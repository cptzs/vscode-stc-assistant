# CLI 自动化调试任务 · 3.0.0-dev.24

把一组停点和变量预期写成 [JSON 文件](cli/debug-workflow.example.json)，让 Agent 在已打开的调试会话中重复验证。任务可以运行、暂停目标和临时设置断点。它不连接新设备、不写入固件、不复位、不发送串口命令，也不能执行脚本。

## 先离线预览

在助手工程根目录使用 PowerShell。把示例保存到工程目录并改为工程中的符号。下例假定 `tick` 进入时计数器为零，后续调用会递增。若实际代码不满足这个约定，请先修改断言。第二步同时放置两个断点，命中故障处理入口就立即失败。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$file = (Resolve-Path -LiteralPath '.\debug-workflow.example.json').Path
& $mcu agent guide --project . --goal workflow --format json
$preview = & $mcu workflow check --file $file --format json | ConvertFrom-Json
if (!$preview.ok) { throw $preview.error.message }
$preview.data.steps | ConvertTo-Json -Depth 10
```

`workflow check` 检查目标平台、任务格式、变量表达式、断点类型及等待上限。该步骤不访问设备、不执行编译脚本、不保存计划。符号是否存在、代码是否优化掉、硬件断点资源是否足够，要到调试时才能确认。`planId` 绑定工程路径、平台、型号和解析后的任务内容。修改后重新预览。

| 项目 | 行为 |
|---|---|
| STM32F103 | 每步最多四个点，可用 `location`、`function`、`handler` 或 `watch`。实际可用数量受探针和硬件限制 |
| STC32 Link1D | 每步一个 `location` 源码断点 |
| STC8 | 串口 ISP 无在线调试会话，不开放工作流 |

## 文件格式

UTF-8 JSON，上限 24 KiB。根字段 `version` 为 1，`steps` 为 1～16 个顺序执行的检查点。不支持嵌套、循环和任意命令。可用 `capabilities --project . --format json` 查看 `data.workflow` 中的上限、断点类型和最小示例。

```json
{
  "version": 1,
  "steps": [
    {
      "name": "核对按键状态",
      "points": [{"id":"scan","location":"main.c:42"}],
      "timeoutMs": 3000,
      "capture": ["ticks"],
      "assert": [{"expr":"keyState","op":"==","value":1}]
    }
  ]
}
```

- `name` 可省略。`points` 为空或省略时只在当前暂停位置采集，不继续运行。每个点要有唯一的 `id`，入口四选一。源码位置使用工程相对路径和行号，例如 `Core/Src/main.c:42`。外部中断使用 `"handler":"TIM2_IRQHandler"`，数据观察点使用 `"watch":"ticks","access":"change"`。观察方式还支持 `read` 或 `access`。
- 有断点的步骤只继续一次。多点时须用 `expect` 指定预期 id，其他点都是异常分支。每步必须提供正整数 `timeoutMs`，累计等待预算不超过 30000 ms。任务另有 60 秒执行预算，在操作边界检查，驱动等待和清理可能延长返回时间。
- STM32 断点支持 `condition`，源码、函数和中断断点还支持 `hits`。详见 [条件断点](CLI高级调试.md) 和 [中断入口](CLI中断与事件.md)。每步结束会移除本步创建的点。若已有断点抢先命中，任务停止并保留原来的点。
- `capture` 记录变量原始值，`assert` 中的变量自动加入采集，同一步同一表达式只读取一次。每步最多 16 个不同变量、16 条断言。STM32 支持字段和固定数组下标，STC32 支持简单变量和固定下标。请选择不会引起外设读副作用的变量。
- 断言支持 `== != < <= > >=`。预期值为安全整数或整数字符串，大整数及十六进制请写成字符串。浮点值、结构体整体或无法识别的显示值不会按整数通过。报告保留原始值供核对。

## 运行与查看报告

先完成该工程的构建和板上程序核对，按 [STM32 调试](CLI调试.md) 或 [多平台调试](CLI多平台.md) 打开授权会话。下面的 `$opened` 指 `debug open --format json` 成功返回的 `data`。只有在设备可以安全继续运行及暂停时才传入 `--approval RUN`。不要把授权写进任务文件。

```powershell
$sid = $opened.session
$s = (& $mcu debug status --session $sid --format json | ConvertFrom-Json).data
if (!$s.stopId -or $s.targetState -ne 'halted') { throw '请先核对暂停现场' }
$out = Join-Path (Get-Location).Path ('debug-' + [guid]::NewGuid().ToString('N') + '.json')
$arguments = @('workflow','run','--session',$sid,'--stop',$s.stopId,
    '--artifact',$opened.artifact,'--file',$file,'--plan',$preview.data.planId,
    '--approval','RUN','--out',$out,'--format','json')
$r = & $mcu @arguments | ConvertFrom-Json
if ($r.ok) { $r.data } else { $r.error.details.workflow; throw $r.error.message }
```

使用 `--out` 时只写新 JSON 文件。检查失败且任务未开始时没有执行报告。已执行任务的失败报告在 `error.details.workflow`，包括步骤、实际命中、原始值、断言、断点清理和最后确认的目标状态。若导出失败，保留响应中的报告，不要重跑。报告可能含程序变量和源码位置，分享前请核对。

退出码 11 表示断言失败或意外停止，9 表示等待超时或取消。其他错误见 [命令表](CLI命令表.md)。任务失败即停止后续步骤。若暂停请求失败，`targetState` 为 `unknown`，`cleanup` 和点的 `removed` 字段显示未完成的操作。请先核实实际硬件状态。

## 并发查询与取消

`workflow run` 同步等待。可在同工程的另一终端使用相同的 CLI 路径和会话号查询进度。只在确定要中止当前任务时执行取消命令。

```powershell
$job = (& $mcu workflow status --session $sid --format json | ConvertFrom-Json).data
if ($job.state -eq 'running') {
    & $mcu workflow cancel --session $sid --job $job.job --format json
}
```

取消请求需核对当前任务号，返回 `cancelling` 仅表示已收到请求。任务在操作边界检查取消并尝试暂停、清理。请求连接中断也会触发取消，无法保证断电或探针丢失后仍可控。会话只保留当前或最近一次报告，关闭后不保存任务历史。若响应丢失，请先查询状态，避免重复运行。完成后按需要显式执行 `debug close`。
