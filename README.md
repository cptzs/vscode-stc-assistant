# STC助手 · STC Assistant for VS Code

在 VS Code 中完成 STC8 / STC32 单片机开发。从第一个空白 `main.c` 到多文件工程，使用同一个工作区编译、下载和调试。项目面向教学机房，也适合个人开发。

**[构建指南](BUILD.md) · [使用手册](插件源码/README.md) · [四款芯片的示例](示例工程) · [反馈问题](https://github.com/cptzs/vscode-stc-assistant/issues)**

> 这是独立维护的社区项目。公开仓库提供源码和测试。STC 官方编译器、器件头文件以及校内离线 VSIX 均未上传。教师在有相应资源的电脑上构建后，学生可以在已安装 VS Code 的 Windows x64 电脑上离线使用。

## 从一个工程开始

1. 用 VS Code 打开 [STC8A8K64D4 示例](示例工程/STC8A8K64D4) 或其他型号下含 `stc.json` 的文件夹。
2. 在已安装 STC助手的窗口中按 **F7** 编译。右侧概览显示当前芯片、存储占用和编译消息。
3. 核对板型、接口、时钟和 EEPROM 分区后再点击 **下载**。烧录会覆盖目标板程序。只看编译结果时无需连接硬件。
4. 对已启用 SWD 的 STC32 教学板，可使用 Link1D 和 **F5** 进行源码调试。更改代码后，调试地址映射随构建更新。

## 支持范围

| 芯片 | 编译方式 | 下载接口 | 源码调试 |
| --- | --- | --- | --- |
| STC8A8K64D4 | C51 | 串口 ISP | 暂不支持 |
| STC32F12K54 | C251 兼容配置 | 串口、USB、SWD | Link1D |
| STC32G12K128 | C251 | 串口、USB、SWD | Link1D，模拟验证 |
| STC32G144K246 | C251 | 串口、USB、SWD | Link1D，模拟验证 |

STC251-CLI 0.93 没有 F12K54 原生编译目标。插件使用 G12K128 的代码生成配置，并按 F12K54 的程序空间和下载型号检查。请在实板使用前复核外设和绝对地址。两款 G 系列的 SWD 下载、调试仍需真机验收。

## 日常开发

- **工程管理**。新建空白工程，导入 STC IDE v3 或 AiCube 源码，按分组管理多个 C 文件和头文件。
- **编辑与检查**。支持 C51 / C251 关键字、寄存器跳转、主题语义高亮和实时诊断。
- **外设代码生成**。软件延时、GPIO、定时器、ADC、PWM、串口和 SPI 可生成函数片段或独立模块。
- **串口助手**。选择串口与波特率，收发文本和十六进制数据。
- **调试**。支持源码断点、单步和变量监视。参见 [Link1D 示例](Link1D调试)。

## 尝试源码

安装 Git、PowerShell 7.2+ 和 Node.js 24 后，在 Windows PowerShell 7 中运行以下命令。基础测试不需要 STC 编译器、开发板或 npm 安装。

```powershell
git clone https://github.com/cptzs/vscode-stc-assistant.git
Set-Location -LiteralPath '.\vscode-stc-assistant'
.\test.ps1
```

生成可安装的 VSIX 还需要 MSVC 和本地 STC 资源，详见 [构建指南](BUILD.md)。

## 许可证与贡献

插件自有代码、Link1D 工具、示例与公开版 OLED 字模采用 [MIT](LICENSE)。独立的 [newisp 下载器](tools/newisp) 沿用 [GPL v3](tools/newisp/LICENSE)。各部分来源和许可范围见 [第三方说明](THIRD_PARTY.md)。

欢迎提交问题或补丁。提供芯片型号、接口、版本、最小复现工程和实际结果即可。请删去个人路径、设备序列号和无关的工程内容，避免上传厂商工具及未获授权的素材。
