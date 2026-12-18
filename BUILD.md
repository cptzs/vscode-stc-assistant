# 安装与配置 STC Assistant for VS Code

[下载最新版 VSIX](https://github.com/cptzs/vscode-stc-assistant/releases/latest/download/STC-Assistant.vsix) · [所有版本](https://github.com/cptzs/vscode-stc-assistant/releases) · [使用手册](插件源码/README.md) · [源码构建](#源码构建)

## 安装扩展

准备 **Windows x64 和 VS Code 1.106 或更高版本**。只做单片机开发时，直接安装扩展即可。

1. 下载上方的 `STC-Assistant.vsix`。选用历史版本时，在对应 Release 的 **Assets** 中选择同名文件。
2. 在 VS Code 按 `Ctrl+Shift+X`，点扩展面板右上角 **… → 从 VSIX 安装**，选择安装包并按提示重新加载窗口。
3. 扩展列表中的名称是 **STC Assistant for VS Code**，左侧工具栏和中文命令使用 **STC助手**。旧版沿用 `mcu-classroom.stc-classroom` 标识，安装新包即可升级。

## 检查并部署官方资源

按 `Ctrl+Shift+P` 运行 **STC助手：检查并部署官方资源**。也可以打开左侧 **STC助手 → 工具栏 → …**，选择同名命令。第一次打开受信任的 STC 工程时，如果缺少资源，点通知中的 **检查并部署** 就能进入同一页面。

![首次运行时的资源清单。下载前需本人勾选用途确认。](docs/images/resources.jpg)

| 检查项 | 用于 |
| --- | --- |
| STC251-CLI 0.93 | 多文件编译、链接、建库、生成 HEX 和源码调试映射 |
| STC芯片头文件库 | 四款芯片的寄存器提示和定义跳转。一次部署全部需要的文件，修复时只补齐缺失或损坏的部分 |

**重新检查** 只读取本机文件。两项都显示 **已就绪** 时可以直接开始开发。若有 **待下载**，请阅读使用确认，勾选后点击 **下载并部署**。此操作只需在扩展内完成。

> 我承诺尊重 STC 版权，遵守相关许可和开源协议。通过此功能获取的官方资源仅用于个人学习或兴趣开发，不用于商用发布。

确认框默认不勾选，每次部署都需要本人确认。取消或关闭页面不会授权后续下载。此确认针对官方资源获取功能，各组件许可见[来源与许可](THIRD_PARTY.md)。

扩展从 STC 官方发布站读取当前支持的原始附件，从 STC 网页 IDE 读取寄存器数据。只补齐缺失或损坏的项。下载内容经过 SHA-256 校验。新部署的编译器还要完成三个原生目标的多文件试编译。可以在页面点击 **停止** 中断任务。

- 资源保存在当前 VS Code 用户的扩展存储中，不写入项目目录。升级后自动复用仍然有效的文件。
- 工程代码不会上传。完成部署后，编译、代码生成、串口收发、下载和调试都可以离线进行。
- 公开 VSIX 内含兼容标准库、独立下载器和 Link1D 工具。无需自行准备 Keil 头文件或安装 STC-ISP。

### 标准 C 头文件和运算库

`stdint.h` 和 `stdbool.h` 的兼容定义随插件安装。`string.h` 和 STC32 的 `math.h` 由编辑器提供补全，实际函数由官方 CLI 提供。常规 32 位整数乘、除、取余无需另外下载运算库。[查看各项来源和硬件加速库的区别](THIRD_PARTY.md#标准头文件与运算支持)。

**工程管理 → 硬件加速** 会按型号启用支持的运算。打开[运算示例](运算示例)中对应芯片的目录，按 F7 查看生成的硬件指令。可关闭单项后重新编译对照。详见[硬件加速说明](插件源码/README.md#硬件加速)。

## 验证安装

1. 在左侧 **新建工程** 中选择芯片和空文件夹，也可以打开[示例工程](示例工程)下某一型号的目录。确认工程来源可信后再授予工作区信任。
2. 打开 `main.c`，在编辑器内按 **F7**。右侧 STC 概览出现 **已生成 HEX** 即表示编译成功。
3. 试用 [STC8A8K64D4 示例](示例工程/STC8A8K64D4)时，把光标移到 `drivers\timer0.c` 中的 `TMOD`，按 **F12** 查看寄存器定义。以上过程无需连接开发板。

![编译完成后的工程树、源文件和 STC 概览](docs/images/workspace.jpg)

## 常见问题

| 现象 | 操作 |
| --- | --- |
| “下载并部署”不可用 | 查看是否有待下载项，并阅读使用确认。如果两项均已就绪，无需重复下载。 |
| 网络超时或站点不可用 | 确认当前网络允许 HTTPS 访问 `www.stcaimcu.com` 和 `stcide.stcaimcu.com`，稍后重新检查。 |
| 文件摘要不符或数据格式变化 | 扩展会停止部署。查看是否已有新版扩展，反馈时附文件名和错误提示，勿自行关闭校验。 |
| 编译器或头文件损坏 | 运行 **检查并部署官方资源**，按页面提示补齐。已验证的本机编译器可以通过 **编译器管理** 切回。 |
| 编译通过但 F12 无法跳转 | 在资源页检查 **STC芯片头文件库**，确认当前编辑器语言模式为 STC C，确认打开的是含 `stc.json` 的项目文件夹。 |
| Windows 阻止启动下载器 | 保持系统防护开启，核对应用程序控制记录与文件来源。编译和源码编辑仍可使用。 |

## 源码构建

以下部分仅供修改扩展源码时使用。准备 Git、PowerShell 7.2+、Node.js 24、Visual Studio 2022 或 2026 的 x64 C++ 桌面工具、Windows SDK、CMake 和 CTest。构建使用 Git 跟踪的 newisp 文件清单来附带对应源码。

在已加载 x64 MSVC 环境的 PowerShell 7 中运行以下命令。

```powershell
git clone https://github.com/cptzs/vscode-stc-assistant.git
Set-Location -LiteralPath '.\vscode-stc-assistant'
.\test.ps1
.\build.ps1 -Test
```

生成文件位于 `.build\stc-<版本>-<编号>\STC-Assistant-<版本>.vsix`。构建公开版无需提供 STC 资源。若本机已有经过授权的编译器与头文件，可用 `.\build.ps1 -Assets 'D:\STC-Assets' -Test` 额外运行实际编译回归。完整测试目录可通过 [本地导入脚本](tools/import-assets.ps1) 从已有资源整理，厂商资源仍不会打进公开包。

如已部署 CLI 0.93，也可单独测试四个型号的加速选项。将下面的路径换成包含官方 `build_project.mjs` 的已部署目录。测试先校验摘要，再在临时目录编译并核对 HEX、开关组合和源码映射，全程无需连接设备。

```powershell
node '.\插件源码\测试\硬件加速.cjs' 'D:\STC-Assets\CLI-0.93'
```

## 版本发布

推送与 `插件源码\package.json` 版本一致的正式标签（如 `v2.17.0`）后，[GitHub Actions](.github/workflows/release.yml) 会在 Windows 上构建插件，运行测试，检查包内清单并生成 SHA-256 校验文件。发布附件使用固定文件名，首页的下载链接指向最新正式版。
