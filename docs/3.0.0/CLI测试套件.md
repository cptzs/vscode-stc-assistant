# 串口和固件批量测试 · 3.0.0-dev.25

用 JSON 描述用例，先预览再执行。核心组件单独支持串口测试、报告转换。运行固件还需要同版 STC 或 STM 组件及已暂停的调试会话。测试不会自行下载、复位、改硬件配置或关闭会话。

[回环示例](cli/test-serial.example.json) · [固件联测模板](cli/test-firmware.example.json) · [模拟目标联测报告](cli/test-report.example.html) · [故意设置错误预期的报告](cli/test-failure.example.html) · [命令表](CLI命令表.md)

## 不接开发板，先跑通四条用例

在仓库根目录打开 PowerShell 7。下面只使用本机 `LOOP` 回显，两个中文行尾用例、一个 HEX 帧和一个 GBK 回显。输出使用新文件名，避免覆盖以前的报告。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$file = (Resolve-Path -LiteralPath '.\docs\3.0.0\cli\test-serial.example.json').Path
$prefix = Join-Path $env:TEMP ('MCU-' + [guid]::NewGuid().ToString('N'))
$check = & $mcu test check --file $file --format json | ConvertFrom-Json
if ($LASTEXITCODE -or !$check.ok) { throw $check.error.message }
$plan = $check.data
if ($plan.serial.port -ne 'LOOP' -or $plan.approval -ne 'TX') { throw '仅允许回环示例' }
$opened = & $mcu serial open --port LOOP --baud 230400 --approval TX --format json | ConvertFrom-Json
if ($LASTEXITCODE -or !$opened.ok) { throw $opened.error.message }
$serial = $opened.data.session
try {
    $reply = & $mcu test run --file $file --plan $plan.planId --serial $serial --approval TX --out "$prefix.json" --html "$prefix.html" --format json | ConvertFrom-Json
    if ($LASTEXITCODE -or !$reply.ok) { throw $reply.error.message }
    $reply.data.totals
    $reply.data.htmlFile
} finally {
    & $mcu serial close --session $serial --format json
}
```

## 接入固件

1. 按实际协议改模板。示例假定串口为 `COM3`、230400 bps、8N1，变量 `ticks` 在运行中改变，收到 `PING\r\n` 后回复 `PONG\r\n`，并有可设置断点的 `tick` 函数。没有对应协议时删掉串口用例及顶层 `serial`。请先确认指令的实际作用。
2. 在工程目录执行 `test check`，核对 `target`、`cases`、`transmissions`、`waitMs` 和 `approval`。预览不访问硬件。工程路径、芯片或用例内容改变后须重新预览。预览不会判定变量是否被优化掉或设备是否在线。
3. 通过[调试流程](CLI调试.md)确认构建产物与板上固件匹配。使用现有的已授权会话，记录 `$session`、当前 `$stopId` 和构建的 `$artifactId`。有串口时先按[串口助手](CLI串口.md)打开对应会话，`$serial` 是会话 ID。请先处理未读数据。不要把端口名或探针序列号当成会话 ID。
4. 仅在取得运行和串口发送许可后执行下面的联测。`$file` 换成已核对的联测 JSON 绝对路径，`$prefix` 使用新的报告路径前缀。

```powershell
$check = & $mcu test check --file $file --format json | ConvertFrom-Json
if ($LASTEXITCODE -or !$check.ok) { throw $check.error.message }
$check.data | ConvertTo-Json -Depth 12
```

```powershell
& $mcu test run --file $file --plan $check.data.planId --session $session --stop $stopId --artifact $artifactId --serial $serial --approval RUN_TX --out "$prefix.json" --html "$prefix.html" --format json
```

| 场景 | test run 的会话参数 | 授权值 |
|---|---|---|
| 纯串口只接收 | `--serial` | `READ` |
| 纯串口收发 | `--serial`，串口会话须允许发送 | `TX` |
| 断点或定时运行 | `--session --stop --artifact`，如需接收再加 `--serial` | `RUN` |
| 运行中收发 | 上述四个参数，串口会话须允许发送 | `RUN_TX` |

STM32F103、支持在线调试的 STC32 使用各自后端的能力。STC8 可使用纯串口套件。查看 `capabilities --part 型号 --format json` 返回的 `testing` 和 `workflow`。`agent guide --goal test --format json` 提供调用顺序。预览的授权值只说明需要哪些许可。

## 用例规则

- UTF-8 JSON 文件最多 24 KiB，根对象包含 `version: 1` 和 `cases`。`name` 为套件名称。每条用例须有名称，可用 `repeat` 重复。按顺序执行，默认 `failFast` 为真。关闭后仅在普通断言失败、现场与清理结果明确时继续。重复展开上限 32 条、64 个检查点、计划等待总计 30 秒。用例共享同一设备状态，重复不会恢复初值。
- 串口套件指定顶层 `serial.port` 和 `serial.baud`，可指定 `framing`，默认 `8N1`。用例内 `serial.send` 省略表示只收。`encoding` 和 `replyEncoding` 支持 `utf8`、`gbk`、`hex`，接收默认同发送。文本 `eol` 支持 `none/cr/lf/crlf`。HEX 按完整字节匹配，行尾也要直接写成字节。
- `timeoutMs` 必填，范围 1～10000 ms。指定 `until` 时读取到首次匹配结束，包含结束标记，超时失败。省略时采集整个窗口。`expect` 至少一项，`equals`、`contains`、`prefix`、`suffix` 和 `bytes` 必须全部满足。`bytes` 计原始字节。单次响应上限 4095 字节。丢包、截断或解码失败均停止。用例不会自动清空历史缓冲，不会自动重发。
- `runMs` 为 20～10000 ms 的主机计时窗口。先读取 `changed` 的整数变量，继续运行，在窗口结束后请求暂停，再比较前后值并执行 `capture` 和 `assert`。`changed` 只能证明两次采样值不同。若需在写入瞬间停下，请使用观察点。运行期间的串口超时必须短于运行窗口，须给传输、暂停和进程通信留余量。实际耗时见 `observedMs`，不适合测量硬实时精度。
- 断点用例使用 [dev.24 的 steps 语法](CLI调试任务.md)，可和定时运行用例交替。调试套件内所有串口用例都需 `runMs`。每个用例结束后检查暂停状态。成功执行会产生新的 `stopId`，需要调试时使用最新值。

## 查询、取消和报告

第二个终端可执行 `test status --session ID --format json`，按结果中的 `job` 调用 `test cancel --session ID --job JOB`。纯串口任务将 `--session` 换成 `--serial`。取消是请求，必须查询最终结果。失联后先查状态，勿自动重跑。目标为 `unknown` 时请人工确认停机和断点情况。测试结束后由调用方关闭已打开的串口和调试会话。

`--out` 与 `--html` 可单独或同时指定，只写新文件。执行阶段失败也保留已完成、失败和跳过的用例。成功看 `data`，失败看 `error.details.suite`。断言失败或非预期停机返回 11，等待超时或取消返回 9。预览或授权校验失败不会启动用例。若只需重做报告，使用保存的套件 JSON 或 dev.24 的 `workflow run --out` 文件，无需工程和设备。

```powershell
& $mcu test report --file "$prefix.json" --out "$prefix-copy.html" --format json
```

HTML 可离线打开，不执行脚本。报告中的 `\r`、`\n`、`\t` 表示控制字符。分享前检查串口回复、变量值和错误文本，JSON 还可能包含本地源码路径和暂停标识。
