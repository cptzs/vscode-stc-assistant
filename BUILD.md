# 安装与配置单片机开发助手

[下载最新发行版](https://github.com/cptzs/vscode-stc-assistant/releases/latest) · [所有版本](https://github.com/cptzs/vscode-stc-assistant/releases) · [使用手册](docs/README.md) · [源码构建](#源码构建)

## 3.1.1 安装

**3.1.1 · Windows x64 · VS Code 1.106+**。从 [v3.1.1 发布页](https://github.com/cptzs/vscode-stc-assistant/releases/tag/v3.1.1) 下载 [公共核心](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/MCU-Assistant.vsix)，再选 [STC 组件](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/STC-Assistant.vsix) 或 [STM 组件](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/STM-Assistant.vsix)。请对照 [SHA256.txt](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/SHA256.txt) 核对下载文件。各型号的支持范围见[版本说明](docs/3.1.1/版本说明.md)。

1. 在扩展面板右上角选择 **… → 从 VSIX 安装**，先安装 **MCU-Assistant**。单独安装核心即可使用串口助手。
2. 打开 **单片机开发助手 → 开发环境管理中心 → 安装本地 VSIX**，安装同版 **STC-Assistant** 或 **STM-Assistant**，可同时安装。
3. 重新加载窗口，在工具栏底部打开管理中心，选择目标系列。保留所需的勾选项，点击 **在线安装并缓存**。使用 STC 资源前请阅读并勾选使用确认。已有工具可在 **其他工具** 中手动配置。
4. 新建工程，打开入口文件，按 **F7** 验证编译。下载或调试前请核对工具栏中的目标型号与接口。

从三组件开发版升级时，请同步更新所有已安装组件。保留现有工程、工具路径、账号和备份。从 2.x 升级时先停用旧版，再安装上述同版组件。公共命令与品牌命令见[组件架构](docs/3.0.0/组件架构.md)。

### 用 PowerShell 安装

在下载目录运行。以下示例安装核心和 STC 组件，使用 STM32F103 时把 STC 换为 STM。需要两个品牌时，在列表末尾加上 `'STM-Assistant.vsix'`。

```powershell
$packages = 'MCU-Assistant.vsix', 'STC-Assistant.vsix'
$checks = Get-Content -LiteralPath '.\SHA256.txt'
foreach ($file in $packages) {
    $sha = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($checks -cnotcontains "$sha  $file") { throw "校验失败 $file" }
}
foreach ($file in $packages) {
    code.cmd --install-extension (Resolve-Path -LiteralPath $file).Path
    if ($LASTEXITCODE) { throw "安装失败 $file" }
}
```

### 核对已安装版本

在当前 VS Code 用户配置激活扩展后，在 PowerShell 运行以下命令。版本查询不连接设备。若使用独立配置，请从命令面板「单片机开发助手：复制 CLI 命令」获取实际路径。

```powershell
code.cmd --list-extensions --show-versions | Select-String '^lidranger\.(mcu|stc|stm)-assistant@'
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
& $mcu version --format json
```

核心、已选品牌和 CLI 版本应一致。若 CLI 仍指向旧包，保存工作后重新加载窗口并再次激活核心。不要删除用户数据或重置登录。

## 离线部署和工具检查

管理中心支持 Windows x64。检测仅检查本机。STM 工具默认位于当前用户的 LocalAppData 下的 MCU-Assistant，原包保存在公共核心扩展自己的存储目录。不会写系统 PATH，无需 PlatformIO 或单独安装 Python。Arm 工具目录含中文时，请在弹出的选择器里改选本人可写的英文路径。

| 使用场景 | 勾选项目 |
| --- | --- |
| STC8 / STC32 | STC251-CLI 与芯片头文件库 |
| STM32F103 | Arm GNU（含 GDB）、CMake、Ninja、STM32CubeF1 开发文件、OpenOCD |

1. 联网电脑选中所需系列。**本机可用** 仅表明已检测到本机文件。需要导出时，请先将所选资源 **在线安装并缓存**，这会将所选工具的路径切换到助手管理的版本。
2. 确认每项显示 **已缓存**，确认有权提供所选资源，点击 **导出离线包**，另存为新的 .mcuenv 文件。离线包不包含工程、账号、设置或设备备份。请按各上游许可使用和提供资源。
3. 目标机先安装同版本的核心和所需品牌 VSIX，打开 **开发环境管理中心 → 打开离线包**，查看清单并选中要安装的项目，点击 **导入并安装**。混合品牌包需要启用对应的所有品牌扩展。建议按品牌分别导出。
4. STM 智能提示和源码调试需要 Microsoft C/C++，可以在管理中心安装，也可以单独使用对应平台的 VSIX。CubeMX、驱动需按需另备。详见 [STM 组件说明](插件源码/stm.README.md)。
5. 如能识别 CMSIS-DAP 但缺少 OpenOCD，请在管理中心选择 OpenOCD 并安装，或者导入包含它的离线包。安装后重新点击 **检测目标**，核对型号、接线和供电后再写入。助手不会在安装后自动烧录。

## 单独检查 STC 官方资源

缺少资源时会自动打开管理中心。需要查看 STC 详细清单时，选择 **其他工具 → STC 本机配置**。

![首次运行时的资源清单。下载前需本人勾选用途确认。](docs/images/resources.jpg)

| 检查项 | 用于 |
| --- | --- |
| STC251-CLI 0.93 | 多文件编译、链接、建库、生成 HEX 和源码调试映射 |
| STC芯片头文件库 | 四款芯片的寄存器提示和定义跳转。一次部署全部需要的文件，修复时只补齐缺失或损坏的部分 |

**重新检查** 只读取本机文件。两项都显示 **已就绪** 时可以直接开始开发。若有 **待下载**，请阅读使用确认，勾选后点击 **下载并部署**。此操作只需在扩展内完成。

> 我承诺尊重 STC 版权，遵守相关许可和开源协议。通过此功能获取的官方资源仅用于个人学习或兴趣开发，不用于商用发布。

确认框默认不勾选，每次部署都需要本人确认。取消或关闭页面不会授权后续下载。此确认针对官方资源获取功能，各组件许可见[来源与许可](THIRD_PARTY.md)。

扩展从 STC 官方发布站读取当前支持的原始附件，从 STC 网页 IDE 读取寄存器数据。只补齐缺失或损坏的项。下载内容经过 SHA-256 校验。新部署的编译器还要完成三个原生目标的多文件试编译。可以在页面点击 **停止** 中断任务。

- 资源保存在当前 VS Code 用户的扩展存储中，不写入项目目录。
- 工程代码不会上传。完成部署后，编译、代码生成、串口收发、下载和调试都可以离线进行。
- 公开 VSIX 内含兼容标准库、独立下载器和 Link1D 工具。无需自行准备 Keil 头文件或安装 STC-ISP。

### 标准 C 头文件和运算库

`stdint.h` 和 `stdbool.h` 的兼容定义随插件安装。`string.h` 和 STC32 的 `math.h` 由编辑器提供补全，实际函数由官方 CLI 提供。常规 32 位整数乘、除、取余无需另外下载运算库。[查看各项来源和硬件加速库的区别](THIRD_PARTY.md#标准头文件与运算支持)。

**工程管理 → 硬件加速** 会按型号启用支持的运算。打开[运算示例](运算示例)中对应芯片的目录，按 F7 查看生成的硬件指令。可关闭单项后重新编译对照。详见[硬件加速说明](docs/editor.md#硬件加速)。

如果配置中没有编译器登记，扩展会先核对已部署的 0.93 工程编译器和建库工具。两者的 SHA-256 都匹配后即可离线恢复。切换过的编译器版本优先保留。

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

开发前请阅读[仓库开发规则](AGENTS.md)和[前后台边界与验收](docs/3.0.0/前后台边界.md)。测试和打包都会检查模块依赖。

以下部分仅供修改扩展源码时使用。准备 Git、PowerShell 7.2+、Node.js 24、Visual Studio 2022 或 2026 的 x64 C++ 桌面工具、Windows SDK、CMake 和 CTest。在 Git 工作树中，构建使用 Git 跟踪的 newisp 文件清单来附带对应源码。解压版通过快照中的 SOURCE.sha256 核对下载器源码，缺失、多出或内容变化都会停止构建。

在含有 `插件源码\mcu.package.json` 和 `插件源码\stm.package.json` 的 3.1.1 工作树或源码快照根目录执行下列命令。需已加载 x64 MSVC 环境。基础回归使用临时最小工程样本，无需安装 CubeF1。串口测试独占模拟端口 LOOP，请按顺序运行各套全量测试。

```powershell
.\test.ps1
.\build.ps1 -Test
```

构建目录 `.build\stc-<版本>-<编号>` 下会同时生成 MCU-Assistant、STC-Assistant、STM-Assistant 三个带版本号的 VSIX。构建公开版无需提供 STC 资源。若本机已有经过授权的编译器与头文件，可用 `.\build.ps1 -Assets 'D:\STC-Assets' -Test` 额外运行实际编译回归。如需验证 STM32 真实构建，请准备 Arm GCC、CMake、Ninja 和本地 CubeF1。运行 `node .\插件源码\测试\STM32工程.cjs --compile`，可在末尾附上可信 F103RCT6 工程已生成 CMake + GCC 输出的 .ioc 路径。导入和编译在临时副本进行。

完整测试目录可通过 [本地导入脚本](tools/import-assets.ps1) 从已有资源整理，厂商资源仍不会打进公开包。

如已部署 CLI 0.93，也可单独测试四个型号的加速选项。将下面的路径换成包含官方 `build_project.mjs` 的已部署目录。测试先校验摘要，再在临时目录编译并核对 HEX、开关组合和源码映射，全程无需连接设备。

```powershell
node '.\插件源码\测试\硬件加速.cjs' 'D:\STC-Assets\CLI-0.93'
```

## 从源码快照恢复

在安装包目录运行 `Get-FileHash -LiteralPath '.\MCU-Assistant-3.1.1-source.zip'`，对照 `SHA256.txt`。请选择[附带清单的源码快照](https://github.com/cptzs/vscode-stc-assistant/releases/download/v3.1.1/MCU-Assistant-3.1.1-source.zip)，GitHub 自动生成的 Source code 压缩包不含 `SOURCE.sha256`。解压到新的空目录，进入含 `build.ps1` 的根目录，执行上述测试和构建命令。原样重装时请使用发行页的三个 VSIX，重新编译的二进制及压缩包可能因编译工具和时间戳产生不同摘要。

## 版本发布

[发布工作流](.github/workflows/release.yml)要求正式版本号和匹配的标签。触发后运行离线回归、编译工具并检查三个安装包。已有正式发布包时复核校验文件，保留已验证的二进制。开发版只在本机部署。
