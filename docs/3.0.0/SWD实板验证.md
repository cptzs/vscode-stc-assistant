# 3.0.0-dev.2 · STM32F103RCT6 实板验证

[正式版说明](../3.1.1/版本说明.md) · [工程规划](README.md) · [SWD 后端](../../插件源码/stm32-swd.js) · [调试会话](../../插件源码/stm32-debug.js) · [面板](../../插件源码/stm32-panel.js)

## 怎么用

1. 安装开发版 VSIX，打开含 mcu.json 的 STM32F103RCT6 工作区根目录。在现有 Arm GNU Toolchain、CMake、Ninja 和 Microsoft C/C++ 基础上，新增 OpenOCD。当前实现使用 C/C++ 扩展中的 cppdbg 连接 Arm GDB，无需再装 Cortex-Debug。保留 OpenOCD 发行版的脚本目录。左侧「STM 开发组件」可设置 `stmAssistant.openocd`。
2. 连接已供电的目标、共地、SWCLK 和 SWDIO，按探针要求连接电压参考。左侧「下载调试」→「刷新探针」→「检测目标」。首次建议 1 MHz，稳定后可选 5 MHz。多探针时按序列号绑定。界面展示请求速度，未用示波器测量实际时钟。
3. 「Flash 下载」默认按页擦除、写入、读回校验、复位运行。点击「保存」后回到源码。Ctrl+F7 或「下载」编译后烧录。按页擦除仍会清空最后一页的尾部。若这些字节存放数据，必须先备份。插件不会自动备份整片。
4. Debug 配置按 F5，一次构建后写入一次，校验后运行至 main。点击行号左侧或按 F9 设置断点，F5 继续，F10 逐过程，F11 进入，Shift+F11 跳出，Shift+F5 停止。在 VS Code「运行和调试」的监视区添加表达式。停止后可用面板「复位并运行」明确重启程序。
5. 取消「写入 Flash」时只校验，调试前要求板上固件和本次构建相符。仅校验也会暂停和复位目标。开启内存缓存只对 SRAM 和栈生效，观察 DMA 更新时建议关闭。硬件复位要求实际连接 NRST。默认自动策略对本版 F103RC 采用 SYSRESETREQ，不自动推断 NRST 接线。

## 范围与检查

| 检查项 | 本次结果 |
| --- | --- |
| 探针 | Horco CMSIS-DAP v2，WinUSB，固件 V208 v0.1。Windows 和 USB 序列号大小写差异已处理 |
| 目标 | SW-DP 0x1BA01477，DBGMCU 0x10036414，Cortex-M3 0x411FC231，256 KiB Flash，6 个硬件断点和 4 个数据观察点。芯片系列与容量来自读数，具体封装由用户和工程确认 |
| 算法与范围 | OpenOCD stm32f1x，主 Flash 0x08000000 至 0x0803FFFF，页长 2 KiB，算法 RAM 0x20000000 起 4 KiB。不写选项字节，不解除读保护 |
| 首轮 | 700 B，main.c 第 12 行，ticks 从 10 变成 13。独立 Arm GDB 硬件数据观察点捕获 13 → 16 |
| 修改后 | 708 B，main.c 第 13 行，进入 counter.c 后局部变量 value 为 21、result 为 28。跳出后 F10 观察到 ticks 为 28 |
| 集成实测 | 在隔离 VS Code 宿主调用 Ctrl+F7、F5 对应插件命令，通过真实 DAP 读堆栈、局部变量和监视表达式。断点、继续、单步、跳出、停止、重新连接和复位成功。面板渲染和交互另用模拟消息测试 |
| 复位与运行 | 运行时读取 heartbeat 从 1817 增至 1844，复位后变为 42，ticks 同期从 12740 增至 12929，复位后变为 315 |
| 写入范围 | 测试固件与首 708 B 一致，第一个 2 KiB 页之外全部字节与测试前相同。只恢复首个页后全片读回与两份原始备份一致 |
| 未实测 | 整片擦除、外部 NRST、电气时钟、多只探针同时接入、其他品牌或型号。免擦模式验证了非空拒写，未实际向空白区免擦写入 |

## 调试故障记录

最初 GDB 命令行可停，VS Code 中出现已登记断点但程序不停。最终流程用硬件断点，烧录后从当次 ELF 读取 main 入口，让 OpenOCD 复位、运行到临时硬件断点、验证 PC、撤销临时断点，再让 GDB 接管已暂停的目标。这样避免把内部临时断点显示成异常。GDB 服务只监听回环地址，禁用 OpenOCD Tcl 和 Telnet 端口。启动失败和停止会话都释放该任务的 OpenOCD 进程。

本机采用 [xPack OpenOCD 0.12.0-7](https://github.com/xpack-dev-tools/openocd-xpack/releases/tag/v0.12.0-7)，可对照 [OpenOCD Flash 命令](https://openocd.org/doc/html/Flash-Commands.html) 和 [探针配置说明](https://openocd.org/doc/html/Debug-Adapter-Configuration.html)。开发包没有内置 OpenOCD、Arm 工具链或开发板固件。
