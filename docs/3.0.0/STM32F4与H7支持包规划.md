# STM32F4 / H7 支持包规划

[切换芯片和工程来源体验组件管理](组件管理样例.html)　·　[产品拆分评估](产品拆分评估.md)

[按具体料号选型与切换](STM32器件选型.md)　·　[离线选型样例](STM32器件选型.html)

**建议首批验证 STM32F407VGT6 和 STM32H743VIT6，先 F4，后单核 H7。** 两者为规划样板，均已用独立最小工程做离线编译实验，尚未接入插件和实板验收。可以按实际板卡调整首发型号。

## 用户如何选择

在「组件管理 → STM助手」下提供 F1、F4、H7 三行。每行显示已验证型号、库来源、版本、可用功能和仍缺少的条件。新建时按完整料号搜索，显示封装、Flash 容量与内核。导入 CubeMX 时解析 .ioc、CMake 目标、编译数据库、启动文件、链接脚本，冲突时指出是哪一项不符。不能仅凭 STM32F407xx 判断芯片容量，也不能通过 SWD 承诺识别具体封装。

- **基础支持**　小型器件描述、模板、内存布局、调试和 Flash 策略索引由 STM助手版本管理。按系列展示。首版把几份小型描述随扩展发布，按器件加载，不强制另装多个 VSIX。
- **驱动资源**　CMSIS、HAL、LL 与对应系列绑定。依次检查工程自带资源、用户指定位置、CubeMX 仓库和离线导入目录。CMake 工程已含全部依赖时不要求再次获取整套固件包。新建时按目标复制实际需要的文件并保留许可。记录工程使用的版本，更新库不重写已有工程。
- **共用工具**　Arm GCC/GDB、CMake、Ninja、OpenOCD、C/C++ 按本机兼容版本复用。CubeMX 仅创建或修改 .ioc 时使用，选择 CMake + GCC。保留软件延时，其他外设由 CubeMX 配置。
- **板级选项**　晶振、电源拓扑、引脚、外部 Flash、SDRAM 由具体板卡或 .ioc 决定。没有板级信息时不猜外部时钟或最高主频。首批只支持内部 Flash 启动和片内 RAM。

## 首批器件及首版边界

| 项目 | STM32F407VGT6 | STM32H743VIT6 |
| --- | --- | --- |
| 内核与设备宏 | Cortex-M4，`STM32F407xx` | 单核 Cortex-M7，`STM32H743xx` |
| 新建工程默认浮点 | `fpv4-sp-d16`，hard | `fpv5-d16`，hard |
| 内部 Flash | 1 MiB，4 × 16 + 1 × 64 + 7 × 128 KiB | 2 MiB，两个 1 MiB Bank，每 Bank 8 × 128 KiB |
| 内存概览 | 普通 SRAM 128 KiB，CCM 数据 RAM 64 KiB | ITCM 64、DTCM 128、AXI SRAM 512、D2 SRAM 288、D3 SRAM 64 KiB |
| 默认测试数据区 | 普通 SRAM | AXI SRAM，需单独验证缓存一致性 |
| OpenOCD 起点 | `stm32f4x.cfg`，`stm32f4x.cpu` | `stm32h7x_dual_bank.cfg`，`stm32h7x.cpu0` |
| 重点实测 | 扇区边界、CCM 与 DMA 限制、软硬浮点库一致性 | Bank 映射、32 B Flash 字与 ECC、缓存、多个 RAM 区及跟踪数据可见性 |

表内参数仅适用于列出的料号。备份 SRAM 不计入普通 RAM。导入项目保留有效的浮点 ABI，诊断目标文件、库与链接配置冲突。H743 的两块 Flash Bank 和处理器核心数分别描述。同为 H7 的 H750xB 只有 128 KiB 官方片内 Flash，H745/H747 双核还需要两个独立构建目标和调试生命周期。

## 3.0.0-dev.4 现状与改造

| 模块 | 需要改造的行为 |
| --- | --- |
| `stm32-project.js`、`stm32.js`、`workflow.js` | 以 `mcu.json.part` 解析器件，旧 F103 工程不改写。多版本固件包按系列发现和选择，替换写死的 F1 路径和型号列表 |
| `stm32-template.js`、`trace/RTE_Components.h`、`trace/trace-start.c` | 将设备宏、头文件、启动汇编、SystemInit、HAL 模块、FPU、链接区域由器件描述提供。保留官方启动顺序 |
| `stm32-build.js`、`overview.js` | 读取 ELF 加载地址和运行地址。初始化数据同时占用 Flash 与 RAM，.bss 只计 RAM。支持多个非连续地址段，排除别名重复计算。右侧默认显示 Flash 和 RAM 总量，展开才显示各 Bank 和 RAM 区 |
| `stm32-swd.js`、`stm32-debug.js` | 以系列适配器读取设备 ID、修订版、容量、UID 和保护状态。校验向量表、初始栈区域、下载地址、GDB 内存区和目标名。探针检测信息不能替代芯片识别 |
| `stm32-firmware.js`、`stm32-firmware-panel.js` | 将固定 2 KiB 页改成可变长扇区表。导入稀疏 HEX 时先合并完整扇区，再仅擦写差异扇区。历史记录按型号和 UID 绑定，保留 v1 F103 备份读取能力 |
| `stm32-trace.js` | 从器件描述获取 SRAM 白名单、TPIU 名称与可用端口。H7 优先将事件缓冲区布置在调试端可读、缓存策略明确的区域。不可简单关闭 GDB 缓存来替代芯片 D-Cache 一致性处理 |

例如，F407 的地址 0x0800FFFF 与 0x08010000 只差 1 字节，却需要分别合并一个 16 KiB 扇区和一个 64 KiB 扇区。H743 的 0x080FFFFF 与 0x08100000 跨越 Bank。扇区预览必须显示擦除范围、需保留的字节和实际写入范围。无法确认容量、保护状态或 Bank 映射时不写入。首版 H7 只开放已验证的默认映射，免擦写与改写选项字节不开放。

## 开发顺序与验收

1. **先抽出 F103 设备描述。** 现有五款芯片回归。比较 F103 启动向量、构建、下载、F5、断点、事件、备份历史和恢复结果。脚本路径和烧写算法由扩展白名单控制，工程文件不能注入 OpenOCD 命令。
2. **F407 全流程。** 通过 CMSIS 空工程、HAL 空工程及 CubeMX CMake 导入构建，验证实时错误和跳转。实板验证普通下载、读回、复位、F5、单步、变量监视、DWT 与 Event Recorder。用可覆盖的专用测试板验证 16/64/128 KiB 扇区交界与范围外字节不变。
3. **H743 单核。** 先开放建项和编译。上板先读身份和内存映射，分别测试两个 Bank，再测试跨 Bank 恢复。D-Cache 开关两种情况下核对事件流和变量可见性。只开放已通过的功能。SWO 另看探针、引脚和时钟。
4. **按板卡扩大范围。** F411CE、F401CC、F429ZI 可作为后续候选。H750VB 先限定片内，外部 QSPI 单独建板级支持。H723、H7A3 重新核对存储与下载算法。H745/H747 双核单独立项。

组件列表用「可建项」「可编译」「已验证下载」「已验证调试」「已验证恢复」标识，按具体料号记录证据。通过单个型号不自动点亮整个系列。

## 本机离线试验

从 CubeF4 1.28.3 和 CubeH7 1.13.0 取原厂 CMSIS、GCC 启动文件、系统文件、HAL 配置模板及基础驱动。用 Arm GNU 15.2.1、-Os、硬浮点，在临时目录修改 Event Recorder 头文件引用和试验链接区域，运行 HAL_Init、HAL_GetTick 和 EventRecord2 的编译链接测试。以下是构建产物，未执行目标代码。

| 目标 | BIN | 初始 MSP | 复位向量 | 事件缓冲区 | HEX → BIN |
| --- | ---: | --- | --- | --- | --- |
| F407VG | 2,532 B | 0x20020000 | 0x080005BD | 0x20000130 | 逐字节一致 |
| H743VI | 3,608 B | 0x24080000 | 0x08000879 | 0x24000130 | 逐字节一致 |

两个工程均链接出 HAL_Init、EventRecorderInfo、__wrap_main。OpenOCD 只离线解析了目标脚本，未执行 init、连接或写入。CubeF4 和 CubeH7 完整目录分别约 1,674.0 与 1,142.7 MiB，包含示例等文件，不代表新工程大小或下载量。

## 核对资料

- [F407 数据手册](https://www.st.com/resource/en/datasheet/stm32f407vg.pdf) 和 [RM0090 的 Flash 组织](https://www.st.com/resource/en/reference_manual/rm0090-stm32f4xx-reference-manual-stmicroelectronics.pdf#page=75)
- [H743 数据手册的内存分组](https://www.st.com/resource/en/datasheet/stm32h743bi.pdf#page=19)、[RM0433 的 Flash 组织](https://community.st.com/ysqtg83639/attachments/ysqtg83639/mcu-boards-hardware-tools-forum/8836/1/STM32Ref.pdf#page=137) 和 [AN4839 缓存一致性](https://www.st.com/resource/en/application_note/an4839-level-1-cache-on-stm32f7-series-and-stm32h7-series-microcontrollers-stmicroelectronics.pdf)
- [H750VB 产品页](https://www.st.com/en/microcontrollers-microprocessors/stm32h750vb.html) 和 [H745ZI 产品页](https://www.st.com/en/microcontrollers-microprocessors/stm32h745zi.html)
