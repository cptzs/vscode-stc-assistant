<p align="center">
  <img src="插件源码/icon.png" width="104" height="104" alt="单片机开发助手图标">
</p>

<h1 align="center">MCU Assistant for VS Code</h1>

<p align="center"><strong>单片机开发助手 · STC8 / STC32 / STM32</strong><br>
从空白的 <code>main.c</code> 到多文件工程，编写、编译、下载和调试都在同一个窗口。</p>

<p align="center">
  <a href="https://github.com/cptzs/vscode-stc-assistant/releases/tag/v3.1.1"><strong>下载 3.1.1</strong></a>　·
  <a href="BUILD.md#311-安装">安装指南</a>　·
  <a href="docs/3.1.1/版本说明.md">正式版范围</a>　·　
  <a href="docs/README.md">使用手册</a>　·　
  <a href="docs/3.0.0/CLI能力与环境.md">Agent CLI</a>　·　
  <a href="示例工程">示例工程</a>　·　
  <a href="https://github.com/cptzs/vscode-stc-assistant/issues">反馈问题</a>
</p>

[![STC助手工作区。左侧为工具栏与多文件工程，中间为定时器中断代码，右侧显示下载参数、内存占用及本次编译结果](docs/images/workspace.jpg)](docs/images/workspace.jpg)

<p align="center"><sub>STC32G12K128 · 定时器与 LED · STC251-CLI 0.93 编译通过 · ROM 占用 131 B</sub></p>

## 安装 3.1.1

支持 **Windows x64** 和 **VS Code 1.106 及以上版本**。先下载公共核心，再选芯片对应的组件。两个品牌可以同时安装。

| 安装包 | 用途 |
| --- | --- |
| [MCU-Assistant.vsix](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/MCU-Assistant.vsix) | **必装**。工程管理、开发环境管理中心、串口助手和 Agent CLI |
| [STC-Assistant.vsix](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/STC-Assistant.vsix) | STC8 和 STC32 工程、代码生成、编译和串口 ISP |
| [STM-Assistant.vsix](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/STM-Assistant.vsix) | STM32F103 的 CMSIS、HAL、CubeMX 工程，以及 SWD 下载和调试 |

[校验文件](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/SHA256.txt) · [源码快照](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/MCU-Assistant-3.1.1-source.zip) · [离线安装](BUILD.md#离线部署和工具检查)

从 2.x 升级时请先停用旧版，再装同版核心和品牌组件。

1. **安装**　按 Ctrl+Shift+X，点 **… → 从 VSIX 安装**。先装 MCU-Assistant，再按需安装同一版本的 STC-Assistant 和 STM-Assistant。保存工作并重新加载窗口。
2. **配置**　进入 **单片机开发助手 → 开发环境管理中心**。选目标系列后在线安装并缓存，或导入已有离线资源。微软 C/C++ 扩展另行安装。
3. **编译**　新建工程或打开已有工程，打开源文件按 **F7**。右侧概览会显示诊断和存储占用。此步骤无需连接开发板。

**设备限制**　STC32G12K128 只用串口 ISP。STC32G144K246 的 USB 写入曾在擦除后失败，现限读并阻止切入 USB。建议该型号仅做参数核对。STM32F103 的 DAPLink 有历史实板记录，ST-LINK 的 SWD 下载和调试仍待实板验收。核对型号、接口、授权和备份后再操作，**Ctrl+F7** 和 **F5** 都可能覆盖板上程序。

通过助手取得的 STC 官方资源仅供个人学习或兴趣开发，不用于商用发布。请尊重厂商版权并遵守适用许可。详见[组件说明](THIRD_PARTY.md)。

[正式版说明](docs/3.1.1/版本说明.md) · [工程和调试手册](docs/3.0.0/README.md) · [STM32F103 选型](docs/3.0.0/STM32器件选型.md) · [CLI 命令表](docs/3.0.0/CLI命令表.md) · [实板验证范围](docs/3.1.1/版本说明.md#硬件验证范围)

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

## STC 芯片与接口

| 示例工程 | 编译目标 | 下载接口 | Link1D 源码调试 |
| --- | --- | --- | --- |
| [STC8A8K64D4](示例工程/STC8A8K64D4) | C51 | 串口 ISP | 暂不支持 |
| [STC32F12K54](示例工程/STC32F12K54) | C251 兼容配置 | 串口、USB、SWD | 有早期实板记录，当前版待复测 |
| [STC32G12K128](示例工程/STC32G12K128) | C251 | 仅串口 ISP | 暂停 SWD 和 USB ISP |
| [STC32G144K246](示例工程/STC32G144K246) | C251 | USB 仅读取，串口和 SWD 待实测 | 模拟验证 |

STC251-CLI 0.93 缺少 F12K54 原生目标，扩展借用 G12K128 的编译配置，按 F12K54 的程序空间和下载型号检查。请在上板前复核外设和绝对地址。上述实板结论不跨型号或接口推算。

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

请在 Git 克隆目录或随发布版提供的源码快照根目录，使用 PowerShell 7.2+ 和 Node.js 24 运行 `.\test.ps1`。如需打包，在 x64 Developer PowerShell 中运行 `.\build.ps1 -Test`。解压后的 `SOURCE.sha256` 用于核对快照内容及下载器源码清单，请保留。

[安装与构建指南](BUILD.md)介绍资源部署、校验、故障排查和源码构建。反馈问题时请附芯片型号、接口、插件版本和最小复现步骤，移除个人路径、设备序列号和无关工程内容。

插件自有代码、Link1D、示例与公开版 OLED 字模采用 [MIT](LICENSE)。独立的 [newisp 下载器](tools/newisp) 沿用 [GPL v3](tools/newisp/LICENSE)。各组件来源与许可范围见[第三方说明](THIRD_PARTY.md)。
