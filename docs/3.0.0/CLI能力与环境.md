# Agent 能力发现与环境管理 · dev.21

[安装与 CLI 入口](CLI使用.md)　[当前命令表](CLI命令表.md)　[工程管理](CLI工程管理.md)　[串口会话](CLI串口.md)

在可信的本地窗口激活公共核心和所需的同版品牌组件。以下示例使用 Windows PowerShell 7 和默认配置。独立配置请用“复制 CLI 命令”取得实际路径。环境管理面向已安装品牌的工具和资源，不负责安装 VSIX。

## 第一次接手工程

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$project = (Get-Location).Path
function Invoke-McuAssistant([string[]]$Arguments) {
    $response = & $mcu --format json @Arguments | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$response.ok) {
        throw "CLI $LASTEXITCODE $($response.error.code) $($response.error.message)"
    }
    $response.data
}
Invoke-McuAssistant @('schema', '--command', 'debug open')
$cap = Invoke-McuAssistant @('capabilities', '--project', $project)
$cap.abilities.'debug open'
$report = Invoke-McuAssistant @('doctor', '--project', $project, '--goal', 'build')
$report | Select-Object ready, missing, next
$guide = Invoke-McuAssistant @('agent', 'guide', '--project', $project, '--goal', 'build')
$guide.steps | Format-Table name, title, usage
```

- `schema` 返回本机版本的命令、参数类型、必填项、可选值、范围、可能的结果字段、副作用和退出码。协议仍为 `mcu/1`。省略 `--command` 可查全表。dev.42 起，跨接口命令用 `effectsByInterface` 描述 `stc.uart`、`stc.usb`、`stc.link1d` 和 `stm32.swd` 的差异。先查具体目标的 `capabilities`，再看对应接口的 `effects`、`approval` 与 `note`。`approval=null` 只表示此路径无需额外传确认参数。
- `capabilities` 的 `supported` 表示型号支持，`available` 是本机条件判断，`null` 表示未核实。读 `reason` 和 `missing` 判断缺什么。工具齐全也不能证明板子在线。
- `doctor` 只读本地文件。命令成功而 `ready=false` 表示诊断已完成且有缺项。检查 `checks` 和 `next`，按需修复后重跑。尚无工程时可用 `--part STM32F103RCT6` 代替 `--project` 了解该型号的依赖。
- `agent guide` 的每一步提供操作说明，需按具体工程补齐参数。`--goal` 可选 `create`、`edit`、[`analyze`](CLI构建历史.md)、`check`、`build`、`flash`、`params`、`backup`、`restore`、`debug`、`serial`、`trace`、`workflow`、`test` 和 [`pipeline`](CLI自动化.md)，默认 `build`。STM32F103 支持事件和可选 SWO 跟踪。STC8 不支持 CPU 调试。
- 以上查询不会下载、启动编译器或连接设备。构建前要信任工程脚本并保存源码。调试前仍需核对目标和固件。串口、连接、复位、备份、写入分别按权限执行，失败后不得自动转为写入。

## 查资源与预览

```powershell
$envInfo = Invoke-McuAssistant @('env', 'list')
$envInfo.items | Format-Table id, ready, cached, catalogVersion, installedVersion, path
$plan = Invoke-McuAssistant @('env', 'plan', '--components', 'ninja,cmake')
$plan | Select-Object ids, source, toolsRoot, mayDownload, requiresConsent, expires
```

`env list --part STM32F103RCT6` 可按型号筛选。`ready` 看本地工具和必要文件，`cached` 看可复用的资源包。手动指定的工具可以直接用，未必有可导出的缓存。`catalogVersion` 为当前版本锁定的资源版本，`installedVersion` 为空表示无法从本地记录确认。

| 资源 ID | 用途 |
| --- | --- |
| `stc` | STC251-CLI 和 STC 芯片头文件库 |
| `gcc`、`cmake`、`ninja` | STM32 编译、链接和构建，Arm GNU 包含 GDB |
| `firmware` | 新建 STM32F1 CMSIS / HAL 工程 |
| `openocd` | STM32 SWD 下载调试 |

`env plan` 默认为 `--source online`，应用时才按需下载。加 `--source cache` 只用已校验缓存。需要更改 STM 工具目录时，在预览时传 `--tools-root` 和本人可写的本机绝对路径，Arm GCC 使用英文路径。不会修改系统 PATH。

## 确认后执行

只在用户授权部署、已核对来源与目标目录时执行。计划有效期 10 分钟，安装前再次校验，过期或本地状态变化时重新预览。保留完整 `planId`，勿从表格中复制截断内容。

```powershell
$result = Invoke-McuAssistant @('env', 'apply', '--plan', $plan.planId, '--approval', 'INSTALL')
$result.items | Format-Table id, ready, path
```

STC 资源还需要本人在交互终端追加 `--consent prompt`，阅读并确认尊重 STC 版权与开源协议，仅用于个人学习或兴趣开发，不用于商用发布。也可在图形化开发环境管理中心完成。Agent 不代签，非交互环境不接受代填。授权缺失时停止。

## 离线转移

仅在有权提供所选资源、`cached` 为真时导出，使用尚不存在的文件名。将包带到已安装同版核心与品牌组件的离线电脑，先校验再决定是否安装。以下两台电脑都要先加载上面的 PowerShell 函数。

```powershell
# 已有缓存的电脑
Invoke-McuAssistant @('env', 'export', '--components', 'cmake,ninja', '--out', 'D:\tools.mcuenv', '--approval', 'EXPORT')
```

```powershell
# 离线电脑，可加 --components cmake 只选一部分
$offline = Invoke-McuAssistant @('env', 'import', '--file', 'D:\tools.mcuenv')
$offline | Select-Object ids, sha256, toolsRoot, expires
# 核对后再执行
Invoke-McuAssistant @('env', 'apply', '--plan', $offline.planId, '--approval', 'INSTALL')
```

`env import` 只校验和生成计划。离线应用不会回退到联网下载。失败时查看 `error.code` 与 `error.message`，退出码 4 需检查过期计划或工程，7 需核对授权，9 需检查缓存、资源包和部署路径。多组件安装失败后用 `env list` 核对实际完成项。
