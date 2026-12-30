# MCU Assistant CLI　面向 Agent 的单片机开发接口

**协议 `mcu/1` · 当前实现 3.1.1**　[组件架构](组件架构.md)　[早期契约草案](cli/commands.v1.json)　[离线检查器](cli/check.cjs)

> **当前实际接口**　运行时已注册 [124 条命令](CLI命令表.md)，以同版核心和品牌组件的 `schema --format json`、`help --format json` 为准。各专题已接入的实现见 [CLI 使用](CLI使用.md)、[双向调试移交](CLI调试移交.md)、[源码、任务和流水线](CLI自动化.md)、[批量测试与报告](CLI测试套件.md)、[调试任务](CLI调试任务.md)、[中断和事件跟踪](CLI中断与事件.md)、[高级调试](CLI高级调试.md)、[能力发现与环境管理](CLI能力与环境.md)、[硬件参数与固件恢复](CLI硬件参数与恢复.md)和[构建历史与内存分析](CLI构建历史.md)。

> 本页同时保留最初的目标设计、交互示例和平台边界说明；它们不是已安装版本的调用规范，也不表示每条命令在每个型号或接口上都可用。真实写板、复位、恢复和调试仍按[硬件验证范围](../3.1.1/版本说明.md#硬件验证范围)分型号记录。STC32G12K128 暂停 SWD 和 USB ISP，仅保留串口 ISP。旧工程请在「下载模式」中明确选择串口并保存。

## 1　给 Agent 的最短路径

安装公共核心和所需品牌组件后，Agent 不必操作编辑器、读界面文字、手写 OpenOCD 脚本或猜地址。指定工程后先了解能力，再逐步执行。一次调用只做一件事，后续可把验证过的步骤合成工作流。

| 想完成的任务 | 入口与可验证的结果 |
| --- | --- |
| 接手陌生工程 | `agent guide` → `project info` → `capabilities` → `doctor`。返回型号、配置、工具版本、受保护区、缺项和允许的下一步 |
| 修改代码并验证 | `source read` → `source diff` → `check --scope file` → `source edit` → `build`。输出差异、精确诊断、新产物标识和内存变化 |
| 下载到指定板 | `probe list` 或 `serial list` → `flash plan` → 已获授权的 `flash apply`。绑定本次产物、目标、擦写范围、校验和完成后的运行状态 |
| 查变量是谁改的 | `debug open` → `watch add` → `debug continue` → `debug wait` → `debug stack`。返回触发位置、前后值、上下文以及能否确定写入指令 |
| 查函数或中断 | `call add` 或 `irq add` 在入口停住，`debug locals` 看参数。只想统计时优先使用固件事件，明示丢失与测量开销 |
| 交回用户 | 移除本会话资源，明确 `debug close --leave`，导出诊断、烧录回执、关键事件和目标最终状态。未证实的状态写 `unknown` |

**首个交付里程碑应跑通真实的无界面编译。** 随后的硬件验收以 F103RCT6 为第一条完整路径，同时让 STC8 的编译、串口 ISP 和串口收发可用。具体顺序见第 9 节。

### 可随包交给其他 Agent 的最小指引

> 在指定工程根目录使用 MCU Assistant 的 `mcu-assistant.exe`，先检查 `version`、`agent guide` 和 `capabilities`，按 `schema` 选择本机可用的命令。使用 JSON 输出，报告诊断和产物 ID。先检查再编译，保留用户修改。硬件任务先说明目标、影响和结束状态，只执行已授权范围。设备不符、符号过期、保护区冲突或状态未知时停止。结束时报告实测结果、未验证项和设备状态。

### 预期的 PowerShell 调用

以下为接口示例。要求在用户已信任的工程执行，`check` 和 `build` 可能执行工程构建规则。示例到编译为止。

```powershell
$Mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
$Project = 'D:\Projects\F103Demo'
function Invoke-McuProject {
    param([string[]]$Arguments)
    $result = & $Mcu --project $Project --format json @Arguments
    $status = $LASTEXITCODE
    $reply = $result | ConvertFrom-Json
    if ($status -ne 0 -or -not $reply.ok) { throw $result }
    return $reply.data
}
Invoke-McuProject -Arguments @('agent','guide','--goal','build')
Invoke-McuProject -Arguments @('doctor','--goal','build')
Invoke-McuProject -Arguments @('check','--scope','project')
$build = Invoke-McuProject -Arguments @('build','--profile','Debug')
Invoke-McuProject -Arguments @('memory','report','--artifact',$build.artifactId)
```

## 2　默认交付与组件边界

- **公共核心 `lidranger.mcu-assistant`** 随 VSIX 携带 Windows x64 入口、执行宿主、协议、短版 `AGENT.md` 使用指南和命令目录。首次激活注册当前用户入口与 `%LOCALAPPDATA%\MCU-Assistant\cli.json`，记录版本、协议、绝对路径、配置标识和可用组件。独立配置在对应配置的扩展存储目录中注册。请先激活核心并复制 CLI 命令。
- **入口始终可发现**。开发环境管理中心新增「命令行与 Agent」卡片，显示路径、版本、已连接会话和权限范围，提供「复制 PowerShell 命令」「复制 Agent 使用说明」「检查安装」「停止会话」。可选导出工程专用指引，绝不自动覆盖用户的 `AGENTS.md`。命令名 `mcu` 是文档简写，默认不修改 PATH、PowerShell 配置或系统环境变量。
- **独立进程**。首选由核心随包提供固定版本的 JS 运行时和工作进程，启动器校验版本和文件清单后按需启动。先用开发包测量体积、冷启动和原生工具依赖，再冻结打包形式。无需用户安装 Node、Python、PlatformIO 或保持 VS Code 窗口打开。升级原子切换清单，旧会话继续使用原版本至退出。应用控制拦截时报告受阻路径、版本和系统错误，停止执行。
- **品牌组件** `lidranger.stc-assistant` 和 `lidranger.stm-assistant` 各提供无界面的后端入口和能力声明，与现有 GUI 共用工程解析、工具定位、编译、下载、校验与调试实现。仅加载已登记、版本匹配的已安装组件。工程文件不能指定可执行的后端模块。只有核心时仍能查环境、串口和安装缺项。
- **统一运行状态**。窗口和 CLI 通过同一个本机工作进程调度任务。短命令结束后调试会话仍在，最后一个会话和任务退出后空闲回收。按用户、配置标识、协议主版本隔离本地命名管道，限制当前用户访问并拒绝远程连接。设备排他锁跨配置、跨窗口、跨版本有效。调试服务仅绑定回环端口，退出时回收自己的子进程。

```text
VS Code 视图 / F7 / F5 ─┐
                         ├─ 工作进程 ─ 工程快照、权限、任务、锁、事件与回执
PowerShell / 任意 Agent ─┘      ├─ STC 后端 ─ C51/C251 · ISP · Link1D
                                ├─ STM 后端 ─ Arm GCC · SWD · GDB
                                └─ 公共服务 ─ 环境中心 · 串口 · 报告
```

### 从当前源码改造什么

路径均相对 [插件源码](../../插件源码/)。保留现有品牌注册接口 v2，另外增加可供独立进程调用的服务入口。核心只认识操作和能力，不硬编码芯片列表。

| 当前实现 | 复用点与新增工作 |
| --- | --- |
| `packages.json`、`platforms.json`、`mcu-extension.js`、`mcu-projects.js` | 新增核心 `cli/`、品牌服务入口白名单、发现清单和版本握手。构建时检查三个 VSIX 的依赖闭包与品牌隔离 |
| `environment.js`、`stm-environment.js`、`resources.js` | 抽取资源清单、位置、校验及导入导出。GUI 改为提供安装选择及授权，CLI 复用同一份安装记录 |
| `task.js`、`messages.js`、`serial-worker.js`、`system-ports.js` | 拆出任务状态、取消、串口锁和有界事件队列。界面订阅进度，CLI 输出结构化事件，串口助手与 ISP 互斥 |
| `project.js`、`compiler.js`、`generator.js`、`flash.js`、`swd.js`、`source-map.js`、`watch.js` | 复用 STC 快照、生成、编译、ISP 参数及映射。把 `debug.js` 中依赖 `vscode` 的界面、脏文件检查与 Link1D 会话分离 |
| `stm32-project.js`、`stm32-build.js`、`stm32-stack.js` | 复用器件描述、CubeMX 导入、构建模型、栈设置及回滚。统一工程状态、诊断、内存与产物契约 |
| `stm32-swd.js`、`stm32-firmware.js`、`stm32-trace.js` | 保留目标核验、备份、校验及事件解码。拆出无副作用的规划器，增加受保护区检查和会话资源分配 |
| `stm32-debug.js`、`stm-gdb.js`、`stm-openocd.js` | 当前 F5 接入 VS Code 调试。新增独立 GDB/MI 控制器，复用 OpenOCD 生命周期。第一阶段 GUI 与 CLI 互斥，后续通过同一会话只读订阅或显式移交控制权，禁止双 GDB 抢同一探针 |

## 3　命令与数据契约

[commands.v1.json](cli/commands.v1.json) 列出 86 个候选命令的必填项、可选项、类型、枚举、副作用和可传给后续步骤的字段。它是设计目录，不能据此判断某个版本或某块板具备全部功能。正式版的 `schema` 应由同一份定义产生，另补完整的返回结构、错误枚举和平台约束。`capabilities` 才是当前安装能执行什么的依据。

| 命令组 | 主要约定 |
| --- | --- |
| `version / help / schema / agent guide / capabilities / doctor` | 无工程可用。区分安装、工程、设备、当前会话四层能力，默认不联网、不启动工具链、不连接目标 |
| `env list / plan / apply / export / import` | 复用开发环境管理中心，按缺项安装和校验，支持 `.mcuenv`。导入先生成计划。需同意的使用条款由用户确认并绑定版本，Agent 不代为勾选 |
| `project init / import / info / files / rescan / config / set` | 空白模板或识别官方工程，沿用 `mcu.json`、`stc.json`，可查改配置、分组及依赖。多工程必须明确目录。CubeMX 走 CMake/GCC，AiCube 读取生成结果 |
| `source read / diff / edit / module / generate / symbols / references` | 支持自己直接编辑文件或通过命令增改源码。生成按芯片限制功能，片段与模块分开。索引区分语义引用、文本候选和 ELF 符号 |
| `configure / check / build / artifact info / artifact compare / memory report / stack get / stack set` | 快检、完整检查、正式编译分开。产物有唯一标识。比较映像、段、符号和大小差异，统计栈预留和实际能获取的内存数据 |
| `probe list / target inspect / target reset / params read / params plan / params apply` | 枚举与访问目标分离。读取注明来源、单位、时间、是否复位或暂停。下载模式、硬件参数变更单独规划 |
| `flash plan / apply / verify / firmware backup / compare / export / restore-plan / restore` | 预览擦写页、只校验、按范围备份、对比、导出、按计划恢复。恢复独立授权。校验回执标明校验范围与方式 |
| `debug / break / watch / call / irq / trace` | 会话复用、断点、单步、监控、异常现场和事件流。详细语义见第 6 节 |
| `serial list / open / send / read / close` | 串口参数来自公共清单，支持文本、HEX、限时接收、等指定回应、收发统计。编程占用时返回所有者，不强占 |
| `job list / status / cancel / report export / workflow check / workflow run` | 任务进度与取消、脱敏报告、序列化自动化。运行中按步骤逐项重新核验权限，不允许嵌套工作流或任意 shell |

### 机器接口

- 全局参数 `--project`、`--profile-id`、`--format text|json|jsonl`、`--request-id`、`--timeout-ms`。命令参数取目录中的字段名并加 `--`。参数采用 UTF-8，数值量注明单位，地址为 `0x` 字符串。结构化输入用 `--input -` 从标准输入读取或传文件，源文本和秘密不拼进命令行。串口示例中 `input` 可以直接为短 HEX 文本。
- `json` 的标准输出只有一个结果对象，`jsonl` 逐行输出带 `seq`、时间、请求号和任务号的事件，最后一行一定尝试给终态。标准错误只放脱敏日志。非交互模式不弹窗、不等键盘。响应丢失先用 `job status --job` 查询任务号或原请求号，相同请求号与同一参数只返回已有状态，不能再次写板。
- 能力项至少含 `supported`、`available`、`reason`、`evidence`、`effects`、`limits`、`next`。例如设备具备 DWT，但资源被占用时返回 `supported=true, available=false, reason=NO_SLOT`。无探测证据的值用 `null`。`next` 给出允许的命令及缺少的参数，禁止用默认值替代目标。
- 状态流区分 `queued / running / waiting-input / succeeded / failed / cancelled / unknown`。长任务通过 `job status --since` 取增量。流过载要报告 `dropped` 与首末序号，不能把不完整数据用于证明“从未发生”。

**工作流引用**。`refs` 是可以从成功结果的 `data` 提取的字段名，同时也是引用的类型。`@compile.artifactId` 对应 `compile` 这一步的 `data.artifactId`，不能拿来当下载计划 ID。`hash` 是原文件或配置的内容摘要。工作流中的授权引用只能来自运行时输入，不能把令牌写进文件。`--timeout-ms` 只定义一次，等待命令的超时优先使用该步的值。

**预期调试事件示意**。这是协议样例，不是新采集的板上数据。命中后将源码位置和写入指令的证据分别返回。

```json
{"protocol":"mcu/1","requestId":"r42","job":"j9","seq":12,"time":"2026-12-21T09:00:00Z","event":"stopped","data":{"session":"s1","stopId":"t2","reason":"watch","pointId":"w1","expr":"g_control.fault","old":0,"new":1,"pc":"0x08001234","writerPc":null,"source":null,"precision":"post-access","targetState":"halted"}}
{"protocol":"mcu/1","requestId":"r42","job":"j9","seq":13,"time":"2026-12-21T09:00:00Z","event":"result","ok":true,"data":{"stopId":"t2","reason":"watch","pointId":"w1","targetState":"halted"}}
```

| 退出码 | 典型错误与 Agent 处理 |
| --- | --- |
| 0 | 成功。警告在 `warnings`，硬件成功仍需检查校验方式和实际终态 |
| 2 / 3 | 参数或协议错误 / 缺组件或不支持。读取 `schema`、`doctor`，不尝试替代硬件 |
| 4 / 5 | 工程冲突、过期快照 / 编译或链接失败。按文件、行列和诊断编号修正 |
| 6 / 7 | 目标不符、设备忙或无断点资源 / 缺授权或触及保护区。不得自动换板、抢占或整片擦除 |
| 8 / 9 | 传输或读回校验失败 / 超时或取消。返回已完成阶段、已写范围与 `targetState`。状态未知先核对，防止重放写操作 |
| 10 | 内部错误。保留脱敏日志和任务号供复现 |

错误对象统一为 `ok=false` 和 `error.code / message / stage / retryable / details / next`。只有明确标为可重试的只读操作才能自动重试。

## 4　编写、检查与构建一致性

1. `source read` 返回原始字节散列、编码、换行和内容。`source diff / edit` 使用相同的相对路径、`base` 散列、UTF-8 变更集，行列从 1 开始，列按 UTF-16 单元，结束位置不包含在内。变更按原文坐标解释，禁止重叠。保留原文件编码和换行，检查根目录、重解析点、未保存编辑和并发修改。先预览，再原子替换，失败保留原件。新模块同时检查 .c/.h、分组和构建引用。官方生成区默认只允许改用户区。
2. `check --scope file` 对指定文件或同格式的内存变更集建立隔离快照，使用真实宏、头文件路径、目标标志和语言模式。STM32 从构建模型获取参数，STC 用实际后端处理 bit、sbit 等扩展。缺单文件能力明确返回，不能把全文搜索当语法检查。该接口不依赖编辑器已启动。
3. `check --scope project` 对应完整工程检查，可包含真实链接。隔离临时输出，不覆盖上一次成功的正式产物。诊断含 `file / line / column / severity / code / message / source`，同时保留原始工具输出位置。`build` 从磁盘构建，报告使用的快照与未保存文件。CLI 与 GUI 必须使用同一配置和环境缓存。
4. `artifactId` 关联芯片、工程、配置、输入与依赖散列、工具版本、链接脚本、ELF/HEX/BIN、映射和调试信息。下次构建不能让旧标识指向新文件。源码或符号不匹配时拒绝默认下载和源码断点。重新构建后重新解析函数、行号和变量。已知历史固件仅通过独立恢复流程处理。
5. `memory report` 按器件描述返回 STC 的各存储区或 STM 的 Flash、RAM、栈预留和保留页。缺数据写 `null`，不填 0。`stack set` 沿用 STM32 主栈调整、8 字节对齐、链接结果核验和失败回滚。静态预留、静态估算和实测峰值分别标注。

## 5　硬件访问、参数与下载

**从工程参数到实板数值分四层**。`project config` 是期望值，`artifact info` 是编译时取值，`params read` 返回真正可读的芯片或探针值，`debug eval` 是指定暂停点的运行值。每个数值带 `source / unit / observedAt / confidence`。时钟配置、寄存器推算、仪器实测分栏。探针请求频率、调试端口 ID、芯片 ID、UID、Flash 容量和具体订货型号不互相替代。

- `probe list / serial list` 只枚举。`target inspect` 默认只接受不复位、不暂停的途径。ISP 要冷启动、外设寄存器可能读清标志时，先返回影响，需显式选择允许的方式和相应授权。即使只有一块板也要绑定目标。串口名或探针序列号只能标识链路，能读 UID 时追加核验。
- `params plan` 显示主频、复位脚、EEPROM、下载模式等拟变更值、支持范围、是否联动写程序，以及重新接线和冷启动要求。STC 串口、USB、SWD 互斥，切换用的配置串口与未来目标接口分开。无法独立改写的选项必须绑定固件。尚无可靠读写实现的字段单独返回 `unsupported`，不伪造读回。
- `flash plan` 只访问本地快照，列目标、段、页、保护范围、备份建议、校验方式、完成后动作和待现场确认的事实。实际擦除按芯片物理页展开后再检查边界。`flash apply` 重新识别、加锁、校验授权与输入、按页写入并校验。硬件和后端不能保证保护区时拒绝，绝不退到全擦。只想比较可走 `flash verify`。
- 以 F103 示例工程 为例，应用区止于 `0x0803EFFF`，`0x0803F000–0x0803FFFF` 是两个预留页。必须同时检查工程约束、映像和擦写算法，不能把可用应用空间扩成整片 256 KiB。保护区取工程、器件和调用方声明的并集。该约束来自这份工程，不推广到所有 RCT6。
- `firmware backup` 保留现有 [备份格式](固件管理.md) 的 UID、地址、长度和散列。恢复前比较、核对 UID、合并未覆盖的页内数据并重新授权。不能读取的受保护区如实报告。禁止自动解除读保护、改安全选项、复位外部执行机构或下载后擅自运行。

离线生成的写入计划不声明已认板。执行时先锁定链路，再复核可读的设备身份和目标状态。`flash apply` 完成后的 `receipt` 应含探针、设备证据、产物散列、擦写区间、校验级别、时间和最终状态。无可靠校验的回执不可直接作为源码调试凭据。

## 6　怎样监控和打断程序

**先选要找的现象，再选对程序时序的影响。** `debug open` 仅附加并按明确要求暂停或复位暂停，不自动编译或下载。提供刚刚校验的回执，或者重新核对板上程序与符号。不能核对时拒绝按源码解释。`debug resources` 返回可用指令断点、数据观察点、已保留资源和代价，包含单步、临时返回断点及 GUI 占用。

| 目标 | 拟用命令，省略会话和暂停标识 | 实现与限制 |
| --- | --- | --- |
| 看一段时间的变量曲线 | `watch stream --expr g_control.action.phase --period-ms 50 --duration-ms 5000` | 有界定时读，附实际时间、漏采数和一致性。只在支持不停核读取且地址稳定时可用。两次之间的瞬变可能漏掉 |
| 改值就停 | `watch add --expr g_control.fault --access change --action stop` | 对齐且可覆盖的对象优先硬件写观察点，必要时比较新旧值。报告同值写入过滤方式和潜在暂停。无法可靠比较就拒绝该语义 |
| 每次写、读或访问都停 | `watch add --expr ticks --access write --action stop` | `write / read / access` 分开。不得把只检测值变化的调试器实现当每次写。不能保证观察 DMA 或其他总线主机，证据范围明确为 CPU 访问 |
| 源码、地址断点 | `break add --location Src/control.c:237 --action stop` | 接受文件行或指令地址。反馈请求位置、实际位置、列及多重绑定，行被优化时给候选。禁止为增加断点数量偷偷改 Flash |
| 函数调用就停 | `call add --function Control_Renew --edge entry --action stop` | 从符号与调试信息解析入口，用硬件指令断点，返回命中线程、调用者、参数、源位置和命中次数。首行可执行语句可能在函数序言后 |
| 函数返回、耗时、次数 | `call add --function Control_Update --edge both --action count` | 优先显式入口与出口事件配对，按线程、异常上下文和递归深度区分。断点方式需临时返回点和栈信息，资源不足或无法配对要标明缺口 |
| 硬件中断到来时停 | `irq add --handler TIM1_CC_IRQHandler --action stop` | 用向量表、实际 ISR 符号和地址核验。共享向量只证明进入处理程序。`irq list` 提供可读的使能、挂起、活动和优先级快照。没有单独证据不能宣称测到了中断延迟 |
| 查硬故障或死循环 | `debug fault`、`debug stack`、`debug registers`、`debug disassemble` | 读取可用的异常状态、堆栈帧、PC/LR 和源码。坏栈、优化、缺符号均注明可信程度。默认不清错误标志 |

### 停住以后

1. `debug wait` 等待下一条停止事件，按会话游标从上次 `continue` 开始回放，避免漏掉瞬间命中。返回 `stopId`、原因、点号、PC、栈帧、触发值和目标状态。即使指定了关注点，其他断点、异常、用户暂停也立即交给调用方，不能暗自继续。等待超时只结束等待。
2. `debug stack / locals / eval / memory / registers` 都绑定本次 `stopId`。表达式首版仅支持可验证的只读符号、字段、下标、比较与有限运算，不执行目标函数、赋值或任意 GDB 命令。作用域、局部变量地址、位域、寄存器驻留和优化消除必须明确报告。读取有副作用的地址须单独许可。
3. `debug step --kind into|over|out|instruction` 完成后产生新 `stopId`。`debug continue` 立即作废旧帧和旧值。`debug pause` 表示主动打断。`break list / remove` 统一管理源码、变量、函数、ISR 的点号，保留所有者。条件、命中次数、单次触发按平台检查，不支持时不偷偷改成无条件。
4. `--action stop` 会停住。`log / count` 默认只接受不会停核的路径，需明确说明是固件事件还是硬件跟踪。通过反复停核、读取再继续模拟日志有明显扰动，首版不自动降级。内联、尾调用、递归、函数指针、同名静态函数、复位和数据丢失均须有测试用例。
5. `trace start / read / stop / report` 复用 [Event Recorder、DWT 与可选 SWO](事件跟踪实测.md)。固件插桩前先显示代码、RAM 和时序代价，经用户选择再重新构建下载。现有 DWT 计时与数据观察点分别报告。调用时间线需要事件或其他可靠证据。SWO 不支持时直接说明，支持但无有效数据时提示「未检测到 SWO 连接」，同时检查时钟、程序输出和暂停状态。不能凭空还原完整调用历史。

## 7　平台能力基线

下表是平台能力基线；现有 CLI 已覆盖工程、构建、串口、下载、调试和自动化等 124 条命令，但具体可用性随型号、接口、已部署工具和目标状态而不同。每台机器的最终答案以运行时 `capabilities`、匹配产物、探针和固件证据为准，实板结果以[硬件验证范围](../3.1.1/版本说明.md#硬件验证范围)为准。

| 平台 | 先复用 | 明确边界 |
| --- | --- | --- |
| STM32F103 系列，首验 RCT6 | CMake、Arm GCC、CMSIS-DAP SWD、OpenOCD、GDB、备份、跟踪 | 已有 GUI 实测记录可作对照。独立控制器需重测。探针和芯片资源按实际检测，当前 Horco 记录无 SWO 能力。其他 F103 逐型号校验 |
| STC32F12K54 | 多文件构建、UART/USB ISP、Link1D SWD、源码映射、普通断点、单步、已映射变量 | 目前以无条件断点和静态可定位变量为主。不能提供的 DWT、完整调用栈、运行中观察或条件断点明确标不可用 |
| STC32G12K128 | 共用 STC32 服务，独立分区与时序约束 | 仅串口 ISP。暂停 USB ISP、Link1D SWD 及在线调试 |
| STC32G144K246 | USB 参数读取、Link1D 模拟 | USB 写入已阻止。不要通过串口切入 USB。本轮不初始化、不写入、不恢复 |
| STC8A8K64D4 | 编译、代码生成、UART ISP、串口回归 | 不提供 SWD 源码调试。可选固件串口事件需要用户明确接入，不能替代数据断点 |
| 后续 F4、H7 及其他组件 | 同一套工程、命令和输出协议 | 分别补器件、存储区、擦写算法、调试资源、缓存一致性和实板验收，无需另起 CLI |

## 8　自动执行的边界和样例

**授权和锁**。工程信任、安装资源、改源码、访问设备、写 Flash、暂停或恢复运行、串口发命令分别授权。可在图形界面一次批准有界任务，也可由本机交互入口批准。`approval` 只传本机授权记录的引用，不能由工作流自己签发。写板绑定本次工程、设备、产物、擦写范围、动作和失效时间。计划变化、设备重连或过期均重验。允许多次操作时需明确次数和期限，不能用全局 `--yes` 绕过。普通成功路径不反复弹窗。

**失联与取消**。`job cancel`、Ctrl+C 和界面停止共用取消通道。写板只在后端许可的安全边界退出，已写部分和未知状态保留记录。调试会话失联保留短时接管窗口，按预先确认的退出策略处理，禁止擅自复位、运行或继续操作。无法保证断开后保持暂停时，事先拒绝该策略。电机控制板要先由操作者确认执行机构可安全暂停或运行，调试暂停不能当作物理急停。

**工作流格式**。`inputs` 只写类型，`@input.name` 在执行到该步时解析。`@step.field` 只引用前面已成功步骤的结果。`requires` 是所需能力的声明，正式执行器应从步骤推导并复核。设备、权限、资源、输入及计划在实际操作前再次确认。第一版只支持顺序、限时、失败即停，失败和取消统一进入资源清理，保留可供诊断的停机现场。读写授权不落入样例或导出报告。

| 可直接检查的样例 | 场景与成功标准 |
| --- | --- |
| [F103 编辑和编译](cli/f103-edit.json) | 7 步。读取 `Src/control.c`，预览外部补丁，先查内存快照，按原始散列写回，再编译查内存 |
| [F103 变量、函数与中断](cli/f103-debug.json) | 16 步。带保护页规划下载并校验，安装三类点，取首次命中现场后保持暂停。要独立验证三类命中需分三轮，每轮只启用对应点和可控激励。实际控制板不能默认执行此例 |
| [STC8 串口测试](cli/stc8-uart.json) | 10 步。ISP 交还串口后，以 230400 发送 PING 并限时等 PONG。前提是测试固件实现了此协议，不能向未知设备发送 |

**现在可运行的离线验证**。在仓库根目录使用已有 Node 的开发环境执行下列命令。该开发检查器不属于用户端运行时依赖。

```powershell
node .\docs\3.0.0\cli\check.cjs
```

检查命令、参数、枚举、引用类型、顺序、成功路径的会话关闭与暂停标识。另有九个反例，包括缺基线、向前引用、错用产物标识、内嵌授权、过期暂停标识、非法监视方式、未知命令、非法波特率和多余字段。**检查器没有执行能力**，不读取实际工程，不核验芯片能力、硬件资源、授权或运行结果。

## 9　交付与验收顺序

| 阶段 | 交付 | 通过条件 |
| --- | --- | --- |
| A　随核心安装 | 稳定入口、组件发现、能力清单、环境诊断、工程信息、真实检查与编译 | 干净 Windows 账户、无全局 Node/Python、中文空格路径、离线包、VS Code 关闭都可工作。F103/STC8 各跑成功与故意语法错误，和 F7 的有效编译参数、段大小、可装载映像对齐 |
| B　工程开发 | 新建与导入、编辑和变更预览、模块、符号、参数、栈、内存与产物对比 | 多文件、冲突、未保存文件、切换型号、头文件变化、栈过大回滚、修改后重建映射。STC32 与 STM32 编译回归 |
| C　下载与回归 | 设备识别、硬件参数、写入计划、备份恢复、校验、串口收发 | 对指定测试板授权实测。错误目标、保护页、忙碌、过期产物、超时、断连和取消可控。F103 写前后对比保留页，STC8 冷启动与串口交接无抢占 |
| D　无界面调试 | F103 GDB/MI、源码断点、单步、暂停恢复、变量、函数、ISR、故障快照。再接 STC32 Link1D | 专用测试固件分别命中源码、同值写、改值写、读访问、函数、ISR，核实位置与调用者。优化消除、资源耗尽、旧 stopId、会话失联、GUI 争用均可复现 |
| E　事件与 Agent 自动化 | 事件记录、统计、可选 SWO、脚本工作流、测试结果与交接报告 | 连续采集可检出丢失与回绕，探针不支持时准确报因。工作流可中止、可追踪、不重复写入。新 Agent 仅靠随包指南和 `schema` 完成受控回归 |

每阶段都要跑公共组件隔离和现有 GUI 回归。发布清单逐项标记 `planned / simulated / bench-verified` 和验证设备、工具版本、日期。首版默认附带入口，未完成的功能在能力清单中明确不可执行。
