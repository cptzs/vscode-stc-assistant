# CLI 构建历史与内存分析 · dev.20

从 [CLI 使用](CLI使用.md) 确认入口，在可信工程根目录执行。要让 Agent 了解当前可用步骤，运行 `agent guide --goal analyze`。还没有历史时先核对工程再 `build`。查询和对比只读本地数据，不启动编译器，不连接开发板。

## 对比两次构建

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
function Invoke-McuBuildTool([string[]]$Arguments) {
    $r = & $mcu --project . --format json @Arguments | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$r.ok) { throw $r.error.message }
    $r.data
}
$history = Invoke-McuBuildTool @('artifact','list','--limit','5')
$history.items | Format-Table createdAt, part, profile, bytes, buildId
$report = Invoke-McuBuildTool @('memory','report')
$report.regions | Format-Table key, prefix, used, limit, free, percent
$report.stack
if ($history.total -ge 2) {
    $change = Invoke-McuBuildTool @('artifact','compare','--artifact','previous','--other','latest')
    $change.regions | Format-Table key, delta, limitDelta, freeDelta
    $change.stack
}
```

`--artifact` 选基线，`--other` 选新记录。差值为新记录减基线，单位 B。正的 `delta` 表示占用增加。换芯片后不跨型号比较。切换 Debug / Release 会标明 `profileChanged`，配置差异也可能改变占用。`bytes` 使用原编译后端的程序占用口径。`files.hex.bytes` 是编码后的文件长度，不能当作 ROM 占用。

| 命令 | 结果 |
| --- | --- |
| `artifact list` | 最近的构建在前。`--limit` 为 1 至 20 |
| `artifact info` | 构建时间、目标、配置、输入摘要、输出文件名和 SHA-256、内存信息、当前有效性 |
| `artifact compare` | 两次构建的程序字节差、各分区占用和余量差、栈差、文件变化。`firmwareChanged` 优先比较 BIN，否则比较 HEX 文件内容 |
| `artifact export` | 显式指定记录、文件和 `--approval EXPORT`，校验后导出一份新文件。已有文件不会覆盖 |
| `memory report` | 分区占用、容量、余量、栈和 Flash 信息。`null` 表示没有可靠数据 |
| `stack get` | 读取指定构建的栈信息。当前工程尚未构建的设置请查 `project config` |
| `stack set` | 仅 STM32。复用工程设置预览、链接验证与回滚 |

查询默认取 `latest`，对比与导出必须显式指定记录。`previous` 是上一条。`buildId` 唯一标识一次构建，最适合复现实验。`artifactId` 仍按目标与产物内容计算，多条记录相同时查询最近的一条。硬件命令只接受原有的有效产物标识。历史选择器不用于下载和调试。

## 读懂各平台的数字

- STC8 / STC32 沿用编译器和概览的 ROM、DATA、IDATA、XDATA、EDATA 和 STACK 数据。部分存储区共享地址空间，不能相加。`upper-bound` 为静态上界，`lower-bound` 仅为下界。界限方向不同就不计算栈差值。ROM 上限未扣除实板 EEPROM 分区。
- STM32F103 的 Flash 使用 ELF 加载段计数。`reservedPages` 由器件容量和识别到的整页链接范围计算，不能说明实板写保护。RAM 已含链接器预留的堆与栈。栈预留要与 ELF 的 `_Min_Stack_Size` 符号一致，不一致或自定义脚本无法识别时查看 `stack.note`。
- 当前平台的栈峰值字段均为空，未测量运行时峰值。

## 调整 STM32 栈预留

```powershell
$preview = Invoke-McuBuildTool @('stack','set','--bytes','2048')
$preview.stack
# 核对工程、脚本和修改量后执行
Invoke-McuBuildTool @('stack','set','--bytes','2048','--apply',$preview.planId)
$built = Invoke-McuBuildTool @('build')
if (!$built.buildId) { throw $built.historyIssue }
Invoke-McuBuildTool @('stack','get','--artifact',$built.buildId)
```

预览不会写入。提交要通过 8 字节对齐、SRAM 容量与原脚本版本检查，再重新链接并核实符号。失败回滚脚本。执行过修改后重新 `build`，用新记录确认最终结果。链接验证本身不会另存一次历史。

## 历史和导出边界

从 dev.20 开始，仅 CLI 正式 `build` 归档。编辑器 F7、`check` 和失败的构建不会插入记录。按品牌扩展存储目录和工程绝对路径隔离，换目录不会自动带入历史。每个工程保留最近 20 条以内，未压缩记录合计不超过 24 MiB，先达到上限时移出最旧记录。历史位于对应品牌的 `cli-builds\<工程路径摘要>\history-v1.gz`。本地存储包含固件，请按项目保密要求保管。HEX / BIN 保存内容，ELF 和调试映射只保存摘要和大小。归档异常会返回 `historyIssue`，不覆盖损坏的记录。

```powershell
$record = Invoke-McuBuildTool @('artifact','info','--artifact','previous')
$record.formats
# 仅导出有权保存的映像，目标文件必须尚不存在
Invoke-McuBuildTool @('artifact','export','--artifact',$record.buildId,'--out','.\previous.hex','--approval','EXPORT')
```

`current` 为真仅表示最新记录通过了该平台现有的工程输入与产物校验。它不证明实板内容相同。新构建失败、文件变动或生成批次变化时，旧记录仍可分析和导出，不能替代当前下载校验。
