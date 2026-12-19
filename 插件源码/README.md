# STC Assistant for VS Code

STC8 / STC32 开发助手，支持多文件工程、实时语法检查、外设代码生成和串口收发。无需 Keil，配置完成后可离线使用。

**Windows x64 · VS Code 1.106+**　[旧版升级](https://github.com/cptzs/vscode-stc-assistant/blob/main/BUILD.md#从旧版升级) · [安装指南](https://github.com/cptzs/vscode-stc-assistant/blob/main/BUILD.md) · [使用手册](https://github.com/cptzs/vscode-stc-assistant/blob/main/docs/README.md) · [示例工程](https://github.com/cptzs/vscode-stc-assistant/tree/main/示例工程)

## 第一次编译

1. 打开左侧 **STC助手**。首次缺少资源时会自动打开 **配置开发环境**，也可点击工具栏底部的 **部署官方资源**。阅读并勾选使用确认后，点 **下载并部署**。
2. 两项都显示 **已就绪** 后，点击 **新建工程**，或打开含 `stc.json` 的文件夹。
3. 打开 `main.c`，按 **F7** 编译。无需接板，右侧 **STC 概览** 会显示 HEX 大小和内存占用。

## 下载与调试

- **STC8A8K64D4** 支持串口 ISP。
- **STC32F12K54、STC32G12K128、STC32G144K246** 支持串口、USB 和 SWD。启用 SWD 后可用 Link1D [调试源码](https://github.com/cptzs/vscode-stc-assistant/blob/main/docs/debug.md)。

F12K54 使用兼容编译配置。两款 G 系列的 SWD 仅通过模拟验证。

> **`Ctrl+F7` 编译下载和 `F5` 启动调试都会覆盖板上程序。** 请先核对型号和[下载模式](https://github.com/cptzs/vscode-stc-assistant/blob/main/docs/flash.md)。

[工程管理](https://github.com/cptzs/vscode-stc-assistant/blob/main/docs/projects.md) · [代码生成](https://github.com/cptzs/vscode-stc-assistant/blob/main/docs/codegen.md) · [硬件加速](https://github.com/cptzs/vscode-stc-assistant/blob/main/docs/editor.md#硬件加速) · [串口助手](https://github.com/cptzs/vscode-stc-assistant/blob/main/docs/serial.md) · [反馈问题](https://github.com/cptzs/vscode-stc-assistant/issues)

通过扩展获取的 STC 官方资源仅供个人学习或兴趣开发，不用于商用发布。请遵守[相关许可](https://github.com/cptzs/vscode-stc-assistant/blob/main/THIRD_PARTY.md)。
