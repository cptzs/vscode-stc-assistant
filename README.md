<p align="center">
  <img src="插件源码/icon.png" width="104" height="104" alt="STC助手芯片图标">
</p>

<h1 align="center">STC Assistant for VS Code</h1>

<p align="center"><strong>STC助手 · 个人单片机开发工具</strong><br>
从空白的 <code>main.c</code> 到多文件工程，编写、编译、下载和调试都在同一个窗口。</p>

<p align="center">
  <a href="https://github.com/cptzs/vscode-stc-assistant/releases/latest/download/STC-Assistant.vsix"><strong>下载最新版 VSIX ↓</strong></a>　·　
  <a href="BUILD.md">安装与配置</a>　·　
  <a href="docs/README.md">使用手册</a>　·　
  <a href="示例工程">示例工程</a>　·　
  <a href="https://github.com/cptzs/vscode-stc-assistant/issues">反馈问题</a>
</p>

[![STC助手工作区。左侧为工具栏与多文件工程，中间为定时器中断代码，右侧显示下载参数、内存占用及本次编译结果](docs/images/workspace.jpg)](docs/images/workspace.jpg)

<p align="center"><sub>STC32G12K128 · 定时器与 LED · STC251-CLI 0.93 编译通过 · ROM 占用 131 B</sub></p>

## 开始使用

STC助手是为 STC8 和 STC32 开发者打造的社区扩展。支持 **Windows x64 · VS Code 1.106+**。开发板接上电脑之前，就能写代码、生成外设配置、检查语法和编译 HEX。

从 2.17.3 或更早版本切换，请先[禁用旧版并迁移本机资源](BUILD.md#从旧版升级)。新版发布者为 **lidranger**。

1. **安装扩展**　[下载 STC-Assistant.vsix](https://github.com/cptzs/vscode-stc-assistant/releases/latest/download/STC-Assistant.vsix)。按 `Ctrl+Shift+X`，在扩展面板右上角选 **… → 从 VSIX 安装**，选择刚下载的文件。也可查看[版本说明和校验文件](https://github.com/cptzs/vscode-stc-assistant/releases/latest)。
2. **检查本机**　打开左侧 **STC助手**。首次缺少资源时，**配置开发环境** 会自动打开。随时可从 **工具栏 → … → 检查并部署官方资源** 重新进入。检查本机无需联网。
3. **补齐缺失项**　阅读并勾选使用确认，点击 **下载并部署**。资源页只列 **STC251-CLI** 和 **STC芯片头文件库** 两项。扩展从 STC 官方站点自动获取缺失内容，完成校验和试编译。已有资源会复用，全部就绪后可以断网开发。

> **官方资源的使用范围**　通过此功能取得的资源仅供个人学习或兴趣开发，不用于商用发布。请尊重 STC 版权并遵守适用许可和开源协议。扩展本身与独立下载器的许可见[组件说明](THIRD_PARTY.md)。

### 第一次编译

1. 在左侧 **STC助手 → 新建工程** 选择芯片，也可以直接打开[对应芯片的示例文件夹](示例工程)。工程根目录中应有 `stc.json`。
2. 打开 `main.c`，等待工具栏显示 **CLI 0.93 · 已就绪**。在源码编辑器按 **F7**，右侧 **STC 概览** 会显示 HEX 大小、各存储区占用和编译消息。编译无需连接开发板。
3. 需要写入时，先核对板型、接口、主频、复位引脚和 EEPROM 分区，再按 **Ctrl+F7** 编译并下载。操作会覆盖板上程序。对于已启用 SWD 的 STC32，可连接 Link1D，按 **F5** 启动[源码调试](Link1D调试)。

## 功能实览

点击截图可查看大图。以下四张图来自 2.15.5 的 VS Code 开发窗口。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>工程管理</strong><br>
      <a href="docs/images/project.jpg"><img src="docs/images/project.jpg" alt="工程管理页中同时选中 timer0.c 和 timer0.h"></a>
      按模块整理源文件和头文件。在项目树拖动文件调整分组，也可以导入 STC IDE v3 和 AiCube 工程。
    </td>
    <td width="50%" valign="top">
      <strong>下载模式</strong><br>
      <a href="docs/images/download-mode.jpg"><img src="docs/images/download-mode.jpg" alt="STC32 初始化界面，分开选择本次串口和下次使用的 SWD 引脚组"></a>
      通过串口初始化 STC32，指定下一次使用的接口。先确认引脚和接线，再执行写入。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>PWM 代码生成</strong><br>
      <a href="docs/images/pwm.jpg"><img src="docs/images/pwm.jpg" alt="PWMA 第一路互补输出，频率 20 kHz，预览死区和生成代码"></a>
      按芯片列出可用通道，设置互补输出和死区。波形由配置计算得出，可对照右侧寄存器代码。
    </td>
    <td width="50%" valign="top">
      <strong>串口代码生成</strong><br>
      <a href="docs/images/uart.jpg"><img src="docs/images/uart.jpg" alt="UART1 使用定时器 2，目标为 230400 bps，显示重装值及误差"></a>
      选定时钟和波特率发生器后自动计算重装值。图中目标为 230400 bps，实际约 230769 bps，误差约 +0.16%。
    </td>
  </tr>
</table>

[**代码生成**](docs/codegen.md)按工程芯片提供软件延时、GPIO、定时器、ADC、PWM、串口、SPI。已有工程可只复制函数片段，新模块可分别复制 `.c` 和 `.h`。[**STC C**](docs/editor.md) 支持 `bit`、`sbit` 等关键字、主题语义高亮、实时诊断和寄存器定义跳转。

<details>
<summary><strong>串口助手实板记录 · STC8A8K64D4 / UART1 / 230400 bps</strong></summary>

打开串口助手，选择与固件一致的波特率，发送文本或十六进制数据并查看回显。下图来自早期版本的实板测试，当前版本的波特率在下拉列表中选择。

[![STC8A8K64D4 通过 COM3 收发串口数据的实板记录](docs/images/serial.png)](docs/images/serial.png)

</details>

## 芯片与接口

| 示例工程 | 编译目标 | 下载接口 | Link1D 源码调试 |
| --- | --- | --- | --- |
| [STC8A8K64D4](示例工程/STC8A8K64D4) | C51 | 串口 ISP | 暂不支持 |
| [STC32F12K54](示例工程/STC32F12K54) | C251 兼容配置 | 串口、USB、SWD | 已做实板测试 |
| [STC32G12K128](示例工程/STC32G12K128) | C251 | 串口、USB、SWD | 模拟验证 |
| [STC32G144K246](示例工程/STC32G144K246) | C251 | 串口、USB、SWD | 模拟验证 |

STC251-CLI 0.93 缺少 F12K54 原生目标，扩展借用 G12K128 的编译配置，按 F12K54 的程序空间和下载型号检查。请在上板前复核外设和绝对地址。两款 G 系列的 SWD 下载与调试还需真机验证。

## 自动硬件加速

在 **工程管理 → 硬件加速** 选择运算类型。新旧工程都默认勾选芯片支持的项目，其余选项置灰。正常写 `value = a * b;` 或 `y = sin(x);`，按 **F7** 在编译消息中查看生成的指令。无需额外下载数学库。

| 工程目标 | 整数乘除和取余 | 单精度四则、三角函数和平方根 |
| --- | --- | --- |
| [STC8A8K64D4](运算示例/STC8A8K64D4) | MDU16，32 位乘法拆分，宽除数回退 | 可使用软件定点工具 |
| [STC32F12K54](运算示例/STC32F12K54) | MDU32 | TFPU |
| [STC32G12K128](运算示例/STC32G12K128) | MDU32 | 软件库 |
| [STC32G144K246](运算示例/STC32G144K246) | DSP32 | TFPU |

适配官方 CLI 0.93。已核对编译产物并做指令模拟，实际速度和数值误差需在目标板验证。[查看开关、类型转换和中断注意事项](docs/editor.md#硬件加速)。

## 参与开发

在 Windows 上准备 Git、PowerShell 7.2+ 和 Node.js 24，即可运行基础测试。此步骤无需厂商文件、开发板或额外 npm 依赖。

```powershell
git clone https://github.com/cptzs/vscode-stc-assistant.git
Set-Location -LiteralPath '.\vscode-stc-assistant'
.\test.ps1
```

[安装与构建指南](BUILD.md)介绍资源部署、校验、故障排查和源码构建。反馈问题时请附芯片型号、接口、插件版本和最小复现步骤，移除个人路径、设备序列号和无关工程内容。

插件自有代码、Link1D、示例与公开版 OLED 字模采用 [MIT](LICENSE)。独立的 [newisp 下载器](tools/newisp) 沿用 [GPL v3](tools/newisp/LICENSE)。各组件来源与许可范围见[第三方说明](THIRD_PARTY.md)。
