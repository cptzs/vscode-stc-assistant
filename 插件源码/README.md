# STC Assistant for VS Code

**3.1.1 本机正式版** · STC8 / STC32

支持多文件工程、实时语法检查、外设代码生成和串口收发。配置完成后可离线使用。

Windows x64 · VS Code 1.106+。本版安装说明与手册随源码快照提供。

先安装同版本的 MCU-Assistant 公共核心，再安装 STC-Assistant。需要开发 STM32 时可另装 STM-Assistant。

## STC 第一次编译

1. 打开 **单片机开发助手 → 开发环境管理中心 → STC8 / STC32**。勾选使用确认后，点击 **在线安装并缓存**，或选择已有的离线资源包导入。
2. 环境就绪后，点击 **新建工程**，或打开含 `stc.json` 的文件夹。
3. 打开 `main.c`，按 **F7** 编译。无需接板，右侧 **MCU 概览** 会显示 HEX 大小和内存占用。

新工程自带 `stc_compat.h`，可写 `void Tick(void) INTERRUPT(1)`。需要指定寄存器组时，在参数后追加 `USING(2)`，例如 `void Tick(void) INTERRUPT(1) USING(2)`。位别名和绝对地址可用 `SBIT(Led, P1, 0)`、`SBIT_ADDR(Led, 0x90)` 和 `AT(0x0100)`。旧工程可在 **工程管理 → 兼容宏转换** 查看逐文件差异，确认后再应用。

## 下载与调试

STC8A8K64D4 使用板上复位键时，等到 **COM 口已就绪** 再按一下并松开。若复位脚已作 I/O，请按板卡说明冷启动。握手后不要再复位。

| 芯片 | 接口与验证范围 |
| --- | --- |
| STC8A8K64D4 | 串口 ISP。串口助手可收发数据，无 CPU 在线调试。 |
| STC32F12K54 | 串口、USB、Link1D SWD。使用 G12 兼容编译配置，旧版有实板调试记录。 |
| STC32G12K128 | **仅串口 ISP**。SWD、USB ISP 和在线调试暂停。旧工程保留原设置，请在「下载模式」中选串口 ISP 和实际 COM 口再保存。 |
| STC32G144K246 | **USB 只读**。旧版曾在擦除后首块写入失败。暂停切换至 USB。SWD 仅通过模拟验证，本版建议只核对参数，暂不执行写入、恢复或 F5。 |

**Ctrl+F7** 会编译下载。开放 SWD 的型号可用 **F5** 通过 Link1D 复位并核对映像，发现固件不一致时由你确认是否覆盖。写入前先备份并检查型号、分区及接线。串口和 USB ISP 报告成功不代表已独立读回。SWD 下载不修改持久选项。

详见源码快照中的 `docs/3.0.0/STC编辑与测试隔离.md`、`docs/flash.md` 和 `docs/debug.md`。

通过扩展获取的 STC 官方资源仅供个人学习或兴趣开发，不用于商用发布。请遵守[相关许可](https://github.com/cptzs/vscode-stc-assistant/blob/main/THIRD_PARTY.md)。
