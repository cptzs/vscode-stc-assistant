# CLI 命令表 · 3.1.1

由 `node .\tools\cli-reference.cjs` 根据运行时定义生成。共 124 条命令。协议 `mcu/1`。用 `schema --command "命令名"` 查询参数类型与可选值。通用参数为 `--format json` 和 `--project 工程目录`。

见 [Agent 使用和环境管理](CLI能力与环境.md)。返回字段是可能出现的关键字段，具体可用性以工程、设备和会话为准。

用 `capabilities` 核对型号和接口。按 `effectsByInterface` 选择影响与确认参数。未要求确认参数的命令仍须事前获得相应的设备操作许可。

## core

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant version` | 版本与运行时 | local | version、runtime |
| `mcu-assistant help` | 可用命令帮助 | local | commands、usage、hardware、management、serial |
| `mcu-assistant schema [--command VALUE]` | 机器可读命令契约 | local | version、commands、global、errors |
| `mcu-assistant capabilities [--part VALUE]` | 已安装组件与平台能力 | local | commands、components、features、abilities、inspection、workflow、testing |
| `mcu-assistant doctor [--goal VALUE] [--part VALUE]` | 本地环境与工程诊断 | local | ready、goal、checks、missing、next |
| `mcu-assistant agent guide [--goal VALUE] [--part VALUE]` | 按目标生成操作指南 | local | steps、goal、commands、next |

## env

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant env list [--part VALUE]` | 资源和缓存状态 | local | items、components |
| `mcu-assistant env plan --components VALUE [--source VALUE] [--tools-root VALUE]` | 预览在线或缓存部署 | local | planId、items、expires |
| `mcu-assistant env import --file VALUE [--components VALUE] [--tools-root VALUE]` | 校验并预览离线包 | local | planId、items、expires |
| `mcu-assistant env apply --plan VALUE --approval INSTALL [--consent prompt]` | 复核计划并部署 | install, may-download, execute-verified-tools | installed、items |
| `mcu-assistant env export --components VALUE --out VALUE --approval EXPORT [--consent prompt]` | 导出已缓存资源 | file | file、bytes、sha256 |

## build

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant project info` | 识别工程 | local | dir、part、platform、name |
| `mcu-assistant check [--scope VALUE] [--file VALUE] [--input VALUE] [--profile VALUE] [--events VALUE]` | 检查工程或指定 C 文件 | build, project-scripts | diagnostics、scope、validation、bytes、memory、events |
| `mcu-assistant build [--profile VALUE] [--events VALUE]` | 构建正式产物 | build, project-scripts | artifactId、buildId、files、diagnostics、bytes、memory、historyIssue、events |

## analysis

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant artifact list [--limit VALUE]` | 列出本工程的 CLI 构建历史 | local | items、total、retention |
| `mcu-assistant artifact info [--artifact VALUE]` | 查询构建快照和当前有效性 | local | buildId、artifactId、createdAt、files、current、reason |
| `mcu-assistant artifact compare --artifact VALUE --other VALUE` | 比较两次构建，后者减前者 | local | before、after、bytes、regions、stack、files、firmwareChanged |
| `mcu-assistant artifact export --artifact VALUE --out VALUE --approval EXPORT` | 导出历史 HEX 或 BIN 到新文件 | file | buildId、artifactId、file、bytes、sha256 |
| `mcu-assistant memory report [--artifact VALUE]` | 查看本次构建各存储区和栈分析 | local | buildId、artifactId、current、regions、stack、flash |
| `mcu-assistant stack get [--artifact VALUE]` | 查询构建时栈预留或静态估算 | local | buildId、artifactId、current、stack |
| `mcu-assistant stack set --bytes VALUE [--apply VALUE]` | 预览或提交 STM32 栈预留调整并重新链接 | preview, file-on-apply, build-on-apply, project-scripts | planId、stack、applied、rebuildRequired |

## project

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant project init --project DIR --part VALUE [--layout VALUE] [--pack VALUE] [--apply VALUE]` | 新建工程 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant project import --source VALUE [--kind VALUE] [--part VALUE] [--apply VALUE]` | 识别或复制导入工程 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant project files` | 工程清单 | local | files、folders、groups |
| `mcu-assistant project rescan` | 重新扫描 | local | files、folders、groups |
| `mcu-assistant project config` | 配置与可调项 | local | settings、config、stack |
| `mcu-assistant project compat [--apply VALUE]` | 预览或应用 STC 兼容宏转换 | preview, file-on-apply | planId、changes、count、preview、issues、applied、rebuildRequired |
| `mcu-assistant project set --key VALUE --value VALUE [--apply VALUE]` | 设置单个参数 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant folder new --name VALUE [--folder VALUE] [--apply VALUE]` | 新建文件夹 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant module new --name VALUE [--folder VALUE] [--group VALUE] [--apply VALUE]` | 新建模块 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant file new --name VALUE [--folder VALUE] [--group VALUE] [--apply VALUE]` | 新建源码文件 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant file add --source VALUE [--folder VALUE] [--group VALUE] [--apply VALUE]` | 加入现有文件 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant file remove --file VALUE [--apply VALUE]` | 移出工程并保留文件 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant file rename --file VALUE --name VALUE [--apply VALUE]` | 改名并更新引用 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant group add --name VALUE [--apply VALUE]` | 创建分组 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant group rename --group VALUE --name VALUE [--apply VALUE]` | 分组改名 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant group remove --group VALUE [--apply VALUE]` | 解除分组 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant group assign --file VALUE --group VALUE [--apply VALUE]` | 分配分组 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant group unassign --file VALUE [--apply VALUE]` | 移出分组 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant include add --folder VALUE [--apply VALUE]` | 添加头文件目录 | preview, file-on-apply | planId、changes、applied、rebuildRequired |
| `mcu-assistant include remove --folder VALUE [--apply VALUE]` | 移除头文件目录 | preview, file-on-apply | planId、changes、applied、rebuildRequired |

## serial

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant serial list` | 只读枚举 | enumerate | ports、rates、simulation |
| `mcu-assistant serial open --port VALUE --baud VALUE --approval VALUE [--framing VALUE]` | 打开会话 | serial | session、phase、writable、simulated、idleTimeoutSeconds |
| `mcu-assistant serial status --session VALUE` | 查询统计 | serial | phase、rx、tx、unread、dropped |
| `mcu-assistant serial send --session VALUE --encoding VALUE --input VALUE [--eol VALUE] [--count VALUE] [--interval-ms VALUE]` | 发送 | serial, transmit | bytes、count、tx |
| `mcu-assistant serial read --session VALUE --duration-ms VALUE [--encoding VALUE] [--until VALUE] [--max-bytes VALUE] [--out VALUE]` | 限时接收 | serial | bytes、data、base64、matched、reason、dropped |
| `mcu-assistant serial exchange --session VALUE --encoding VALUE --input VALUE --duration-ms VALUE [--eol VALUE] [--reply-encoding VALUE] [--until VALUE] [--max-bytes VALUE] [--out VALUE]` | 发送并等待回复 | serial, transmit | sentBytes、data、base64、matched、reason、dropped |
| `mcu-assistant serial clear --session VALUE` | 清空缓冲和统计 | serial | discarded、rx、tx |
| `mcu-assistant serial close --session VALUE` | 释放端口 | serial | phase、rx、tx |

## hardware

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant probe list` | 枚举探针 | enumerate | probes、ports、usb、link |
| `mcu-assistant params list [--part VALUE]` | 按型号列出接口和硬件参数档位 | local | part、interfaces |
| `mcu-assistant params read --target VALUE [--approval RESET]` | 读取设备参数和来源 | stc.uart 按提示复位或冷启动握手，结束时请求复位运行（--approval RESET）。stc.usb USB Writer 检测，目标可能停留在 ISP（--approval RESET）。stc.link1d 复位并暂停读取，结束后核对运行状态（--approval RESET）。stm32.swd SWD 双读，不请求复位 | part、target、fields、unsupported、uart |
| `mcu-assistant params plan --target VALUE --artifact VALUE --input VALUE` | 预览 STC ISP 选项或串口初始化 | preview | planId、expires、changes、config |
| `mcu-assistant params apply --plan VALUE --approval OPTIONS` | 授权写程序与 STC 选项 | stc.uart 覆盖程序并改选项，切模式时同步工程设置（--approval OPTIONS）。stc.usb 仅限可写型号，覆盖程序并改选项（--approval OPTIONS） | target、programmed、verified、settingsSaved、uart |
| `mcu-assistant firmware list` | 列出当前型号的本地备份 | local | part、backups |
| `mcu-assistant firmware export --backup VALUE --out VALUE --approval EXPORT` | 校验并导出备份到新 HEX 或 BIN 文件 | file | file、bytes、sha256 |
| `mcu-assistant firmware compare --target VALUE --backup VALUE [--approval RESET]` | 比对目标 Flash 和指定备份 | stc.link1d 复位并暂停读取，结束后核对运行状态（--approval RESET）。stm32.swd SWD 双读，不请求复位 | target、backup、identical、bytes、pages |
| `mcu-assistant firmware restore-plan --target VALUE --backup VALUE --baseline VALUE --artifact VALUE --after VALUE [--protect VALUE] [--range VALUE]` | 按两份备份和链接范围预览差异页恢复 | preview | planId、expires、pages、bytes、after |
| `mcu-assistant firmware restore --plan VALUE --approval RESTORE` | 复核设备、备份并恢复差异页 | stc.link1d 恢复程序区，完成后请求运行（--approval RESTORE）。stm32.swd 按页恢复，按计划运行或暂停（--approval RESTORE） | backupId、verified、targetState、pages |
| `mcu-assistant firmware backup --target VALUE [--range VALUE] [--approval RESET]` | 备份固件 | stc.link1d 复位并暂停读取，结束后核对运行状态（--approval RESET）。stm32.swd SWD 双读，不请求复位 | target、backupId、address、bytes、file、sha256 |
| `mcu-assistant flash plan --target VALUE --artifact VALUE --after VALUE [--protect VALUE]` | 预览下载 | local-plan | planId、expires |
| `mcu-assistant flash apply --plan VALUE --approval WRITE` | 执行下载 | stc.uart 覆盖程序，按计划处理选项，可能退出仿真，无独立读回（--approval WRITE）。stc.usb 覆盖程序，按计划处理选项，可能退出仿真，无独立读回（--approval WRITE）。stc.link1d 写入程序区并重连校验，完成后请求运行（--approval WRITE）。stm32.swd 自动备份后写入，按计划运行或暂停（--approval WRITE） | verified、targetState、uart |
| `mcu-assistant flash verify --target VALUE --artifact VALUE [--approval RESET]` | 核验固件 | stc.link1d 复位并暂停读取，结束后核对运行状态（--approval RESET）。stm32.swd SWD 双读，不请求复位 | verified |

## source

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant source read --file VALUE [--line VALUE] [--count VALUE]` | 读取工程源码及原始散列 | local | file、hash、encoding、newline、lines、line、text、dirty |
| `mcu-assistant source diff --file VALUE --base VALUE --input VALUE` | 预览 UTF-16 坐标变更和差异 | local | file、hash、planId、diff、changes、applied |
| `mcu-assistant source edit --file VALUE --base VALUE --input VALUE [--apply VALUE]` | 预览或应用已复核的源码修改 | preview, file-on-apply | file、hash、planId、diff、changes、applied、rebuildRequired |
| `mcu-assistant source symbols [--query VALUE] [--file VALUE]` | 索引 C 声明与函数定义候选 | local | matches、files、truncated、evidence |
| `mcu-assistant source references --symbol VALUE [--file VALUE]` | 定位标识符及调用位置候选 | local | matches、files、truncated、evidence |
| `mcu-assistant source generate --peripheral VALUE --input VALUE [--style VALUE]` | 按工程型号生成代码预览 | local | part、peripheral、style、code、files、warn、call |

## jobs

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant job list [--limit VALUE]` | 查询当前配置的任务 | local | jobs |
| `mcu-assistant job status --job VALUE [--since VALUE]` | 查看任务状态与进度增量 | local | job、state、events、seq、dropped、summary |
| `mcu-assistant job cancel --job VALUE` | 请求取消可中止任务 | session, cancel | job、state |

## build

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant configure [--profile VALUE]` | 配置 STM32 CMake 并核对编译数据库 | project-scripts, file | part、profile、database、target、defines、includePath |

## pipeline

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant pipeline check --file VALUE` | 离线预览构建、下载、测试与恢复步骤 | local, preview | planId、part、steps、expires、approval、flash、suite |
| `mcu-assistant pipeline run --file VALUE --plan VALUE [--edit VALUE] [--write WRITE] [--debug DEBUG] [--restore RESTORE] [--serial-access VALUE] [--approval VALUE] [--out VALUE] [--html VALUE]` | 按复核过的一次性计划执行并报告 | project-scripts, file, may-transmit, may-halt, may-run, may-program, may-reset | state、passed、stages、artifactId、suite、summary |

## jobs

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant report export --file VALUE --out VALUE` | 导出流水线、测试或调试记录为 HTML | file | file、bytes |

## test

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant test check --file VALUE` | 离线预览串口、固件和批量测试 | local, preview | planId、name、approval、target、serial、cases、waitMs、transmissions |
| `mcu-assistant test run --file VALUE --plan VALUE --approval VALUE [--serial VALUE] [--session VALUE] [--stop VALUE] [--artifact VALUE] [--out VALUE] [--html VALUE]` | 执行有界测试套件并导出结果 | session, may-transmit, may-resume, may-halt, file-on-out | job、state、passed、cases、totals、targetState、stopId、reportFile、htmlFile |
| `mcu-assistant test status [--serial VALUE] [--session VALUE]` | 查看本会话当前或上次测试 | session | job、state、cases、totals、targetState、stopId |
| `mcu-assistant test cancel --job VALUE [--serial VALUE] [--session VALUE]` | 取消测试并请求清理 | session, may-halt | job、cancelling |
| `mcu-assistant test report --file VALUE --out VALUE` | 将已有测试或调试任务 JSON 转为离线 HTML | local, file | file、bytes |

## hardware

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant workflow check --file VALUE` | 离线校验调试任务并生成预览标识 | local, preview | planId、part、platform、limits、steps、waitMs、resumes |
| `mcu-assistant workflow run --session VALUE --stop VALUE --artifact VALUE --file VALUE --plan VALUE --approval RUN [--out VALUE]` | 在已暂停的会话运行调试任务 | device, resume, may-halt, file-on-out | job、state、passed、steps、targetState、stopId、reportFile |
| `mcu-assistant workflow status --session VALUE` | 查询本会话当前或最近的调试任务 | session | job、state、steps、targetState、stopId |
| `mcu-assistant workflow cancel --session VALUE --job VALUE` | 请求停止指定调试任务 | session, may-halt | job、cancelling |

## jobs

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant debug list` | 列出当前配置的 CLI 调试会话 | local | sessions |
| `mcu-assistant debug observe --job VALUE` | 只读查询最近一次会话快照 | local | job、state、view |

## hardware

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant debug offer --session VALUE --stop VALUE --approval HANDOFF` | 暂停时生成交给 VS Code 的一次性凭据 | session, exclusive-control | ticket、expires、to |
| `mcu-assistant debug accept --ticket VALUE --approval HANDOFF` | 接收 VS Code 移交的调试会话 | session, exclusive-control | session、stopId、targetState、part、artifact、owner、observationId、hostPid、origin、idleTimeoutSeconds |
| `mcu-assistant debug revoke --session VALUE` | 撤销尚未领取的调试移交 | session, exclusive-control | revoked、owner |
| `mcu-assistant debug resources --session VALUE` | 核对会话断点和观察资源 | session | points、monitors、dataComparators、breakpointLimit |
| `mcu-assistant target reset --target VALUE --after VALUE --approval RESET` | 核对 STM32 UID后复位 | device, reset, may-run, may-halt。复位后依 --after 运行或暂停，需要 --approval RESET。 | target、targetState、uid |
| `mcu-assistant debug open --target VALUE --artifact VALUE --mode VALUE --approval DEBUG [--live VALUE]` | 连接并暂停 | stc.link1d 仅 reset-halt，不下载（--approval DEBUG）。stm32.swd halt 暂停，reset-halt 先复位再暂停，均不下载（--approval DEBUG） | session、stopId、targetState、verified、hostPid、origin、idleTimeoutSeconds、observationId |
| `mcu-assistant debug status --session VALUE` | 会话状态 | device, observe | session、stopId、targetState、owner、transfer、hostPid、origin、idleTimeoutSeconds、frame、values |
| `mcu-assistant debug wait --session VALUE --timeout-ms VALUE` | 等待暂停 | device, observe | session、stopId、targetState |
| `mcu-assistant debug pause --session VALUE` | 暂停 | device, halt。请求暂停当前目标。 | session、stopId、targetState |
| `mcu-assistant debug continue --session VALUE --stop VALUE` | 继续 | device, resume, may-halt。在已授权的暂停会话中恢复执行，可能再次命中断点。 | session、stopId、targetState |
| `mcu-assistant debug step --session VALUE --stop VALUE --kind VALUE` | 单步 | device, resume, may-halt。执行一条指令或一段代码，等待再次暂停。 | session、stopId、targetState |
| `mcu-assistant debug stack --session VALUE --stop VALUE` | 调用栈 | device, observe | stopId、frames |
| `mcu-assistant debug locals --session VALUE --stop VALUE` | 局部变量 | device, observe | stopId、variables |
| `mcu-assistant debug symbols --session VALUE` | 调试符号 | device, observe | variables |
| `mcu-assistant debug registers --session VALUE --stop VALUE [--fields VALUE]` | 读取内核寄存器 | device, observe | stopId、registers、unavailable |
| `mcu-assistant debug memory --session VALUE --stop VALUE --address VALUE --bytes VALUE [--space VALUE]` | 按地址读取片内存储区 | device, observe | stopId、space、address、bytes、hex |
| `mcu-assistant debug disassemble --session VALUE --stop VALUE --address VALUE [--count VALUE]` | STM32 Thumb 反汇编 | device, observe | stopId、instructions、nextAddress |
| `mcu-assistant debug fault --session VALUE --stop VALUE [--frame VALUE]` | STM32 HardFault 与异常栈帧分析 | device, observe | stopId、active、exception、hardFault、status、causes、notes、frame |
| `mcu-assistant debug eval --session VALUE --stop VALUE --expr VALUE` | 求值 | device, observe | stopId、value |
| `mcu-assistant debug close --session VALUE --stop VALUE --leave VALUE` | 关闭调试 | session, device, may-run, may-halt。--leave run 恢复运行，--leave halt 请求保持暂停。 | closed、lastRequested |
| `mcu-assistant break add --session VALUE --stop VALUE --location VALUE [--condition VALUE] [--hits VALUE] [--once VALUE]` | 源码断点 | device, session, may-configure-points | pointId |
| `mcu-assistant break list --session VALUE` | 断点列表 | session | points |
| `mcu-assistant break remove --session VALUE --stop VALUE --point VALUE` | 删除断点 | device, session, may-configure-points | removed |
| `mcu-assistant call add --session VALUE --stop VALUE --function VALUE [--condition VALUE] [--hits VALUE] [--once VALUE]` | 函数入口断点 | device, session, may-configure-points | pointId |
| `mcu-assistant irq list --session VALUE --stop VALUE` | STM32 外部中断、向量和 NVIC 快照 | device, observe | stopId、vtor、table、active、interrupts |
| `mcu-assistant irq add --session VALUE --stop VALUE --handler VALUE [--condition VALUE] [--hits VALUE] [--once VALUE]` | 核对中断向量并在处理函数入口暂停 | device, session, may-configure-points | pointId、irq、location、resolved |
| `mcu-assistant trace start --session VALUE --stop VALUE --source VALUE [--trace-mhz VALUE] [--swo-khz VALUE] [--approval TRACE]` | 启动事件记录或 SWO 的 ITM 端口 0 采集 | session, device, may-configure-trace。SWO 配置跟踪寄存器，需要 --approval TRACE。事件记录仅采集。 | streamId、source、part、slots |
| `mcu-assistant trace read --session VALUE --stream VALUE --duration-ms VALUE [--out VALUE]` | 读取事件和 DWT 计数，可导出 JSON | device, observe, file-on-out | streamId、output、bytes、status、rows、reason、loss、dropped、cycles、hz、file、resets、capped、exported、exportError |
| `mcu-assistant trace stop --session VALUE --stream VALUE` | 终止本会话的事件读取 | session, device, may-configure-trace | streamId、stopped、reading |

## core

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant trace report --file VALUE` | 离线统计事件采集文件 | local | records、irqRecords、fragments、events、loss、dropped、resets、capped、reason、interrupted |

## hardware

| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |
| --- | --- | --- | --- |
| `mcu-assistant watch add --session VALUE --stop VALUE --expr VALUE --access VALUE [--condition VALUE]` | 数据观察点 | device, session, may-configure-points | pointId |
| `mcu-assistant watch list --session VALUE` | 监视列表 | session | points、monitors |
| `mcu-assistant watch remove --session VALUE --stop VALUE --point VALUE` | 移除监视项 | device, session, may-configure-points | removed |
| `mcu-assistant watch stream --session VALUE --expr VALUE --period-ms VALUE --duration-ms VALUE` | 运行中采样 | device, observe | samples |
| `mcu-assistant watch monitor --session VALUE --stop VALUE --expr VALUE` | 暂停时监视 | device, session, observe | pointId |
| `mcu-assistant target inspect --target VALUE --approval RESET` | 检查目标 | stc.link1d 复位并暂停读取，结束后核对运行状态（--approval RESET） | target、part、id、limit、khz、reset、partition、begin、endExclusive、eepromBytes |
| `mcu-assistant watch until --session VALUE --stop VALUE --expr VALUE --steps VALUE` | 单步观察变化 | device, resume, may-halt。逐步执行并比较变量，影响程序时序。 | changed、steps |

## 非零退出码

- 2　参数或格式错误
- 3　组件、工具、版本或平台不支持
- 4　工程或计划过期
- 5　编译失败
- 6　占用或会话失效
- 7　缺少授权
- 8　设备或通信失败
- 9　超时、取消或环境部署错误
- 11　调试断言失败或意外停点
