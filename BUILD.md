# 导入官方资源，构建 STC助手

[返回首页](README.md) · [从官方文件导入](#从官方文件导入) · [复用完整安装包](#复用完整安装包) · [构建插件](#构建插件) · [安装与修复](#安装与修复)

**拿到完整 VSIX 的同学，直接看[安装与修复](#安装与修复)。** 从 GitHub 源码开始的老师和开发者，需要在本地补齐一个官方编译器 ZIP 和三个寄存器头文件。资源校验、构建、安装和首次编译都可以离线完成。

| 内容 | 来源 | 用途 |
| --- | --- | --- |
| `STC251-CLI-0.93.zip` | [STC 编译器发布帖](https://www.stcaimcu.com/thread-25182-1-1.html) | 编译、链接、生成 HEX 和调试数据 |
| 三份 `.H` 文件 | [STC 网页 IDE](https://stcide.stcaimcu.com/) 的内置头文件 | 编辑器中的寄存器参考与定义跳转 |
| `stdint.h` 等兼容头文件 | [仓库中的标准库子集](插件源码/offline/stdlib) | 随扩展一起打包，无需复制 Keil 的 INC 目录 |
| `newisp.exe` 和 `Link1D.exe` | [newisp 源码](tools/newisp) 和 [Link1D.cpp](插件源码/Link1D.cpp) | 构建时在本机编译，无需安装官方离线 IDE 或 STC-ISP |

## 准备源码

在 Windows x64 上安装 Git 和 PowerShell 7.2 或更高版本。打开 **PowerShell 7**，在准备存放项目的目录运行以下命令。

```powershell
git clone https://github.com/cptzs/vscode-stc-assistant.git
Set-Location -LiteralPath '.\vscode-stc-assistant'
```

后续命令均在这个目录中执行。请使用 Git 克隆，构建时需要读取 Git 跟踪的文件清单来打包 newisp 的对应源码。网页的 **Download ZIP** 缺少这份记录。

接下来任选一种方式准备资源。示例将原始文件保存在 `D:\STC-Input`，把校验通过的文件写到 `D:\STC-Assets`。没有 D 盘时可换成其他有写入权限的目录。

## 从官方文件导入

### 1. 取得原始编译器压缩包

打开 [STC 官方发布帖](https://www.stcaimcu.com/thread-25182-1-1.html)，找到附件 **STC251-CLI-0.93.zip**，按论坛提示登录或下载。保留下载的原始 ZIP，放到 `D:\STC-Input`。不要解压再打包。

### 2. 保存三份完整头文件

在 [STC IDE](https://stcide.stcaimcu.com/) 新建一个临时工程，选择下表的目标型号。依次打开 **文件 → 查看内置头文件**，选择对应文件，用弹窗中的复制按钮复制全文。在 VS Code 新建空白文件并粘贴，按 `Ctrl+Shift+S` 以表中的准确文件名保存到 `D:\STC-Input\include`，编码选 UTF-8。切换目标型号后再取下一份。

| 在网页 IDE 选择 | 保存的文件名 | 插件中的适用工程 |
| --- | --- | --- |
| STC8A8K64D4 | `STC8A8K64D4.H` | STC8A8K64D4 |
| STC32G12K128 | `STC32G.H` | STC32G12K128、STC32F12K54 |
| STC32G144K246 | `STC32G144K246.H` | STC32G144K246 |

F12K54 在 CLI 0.93 中使用 G12K128 的兼容配置，因此四款芯片共用三份文件。保存时不要格式化源码或追加 `.txt`。如果已有这三个文件，可以直接把它们所在的目录传给下一步。

### 3. 校验并导入

```powershell
.\tools\import-assets.ps1 -CompilerZip 'D:\STC-Input\STC251-CLI-0.93.zip' -HeaderDirectory 'D:\STC-Input\include' -Destination 'D:\STC-Assets'
```

看到四行 **SHA-256 通过** 和 **4 项资源已就绪** 后，跳到[构建插件](#构建插件)。

## 复用完整安装包

有权使用之前构建的完整 VSIX 时，可以跳过网页下载和手工复制。以下示例使用 2.15.4 安装包。将路径换成自己的文件。

```powershell
.\tools\import-assets.ps1 -Vsix 'D:\STC-Input\STC-Assistant-2.15.4.vsix' -Destination 'D:\STC-Assets'
```

[导入脚本](tools/import-assets.ps1)仅读取该包 `extension/offline/` 下指定的四个文件。不会安装扩展、启动包内程序或复制旧的下载器。只有内容与当前版本要求一致时才会写入。

若手中已经有完整的 `offline` 文件夹，且目录结构与下方清单相同，也可以直接把这个文件夹的路径传给 `build.ps1 -Assets`。

## 核对资源目录

```text
D:\STC-Assets\
├── STC251-CLI-0.93.zip
└── include\
    ├── STC8A8K64D4.H
    ├── STC32G.H
    └── STC32G144K246.H
```

- 编译器 ZIP 的 [SHA-256](插件源码/distribution.js) 为 `86c6bd233151f08d52d41dcbea51979743317c4b44366c7021e4ec8aa8b07a67`。可用 `Get-FileHash -LiteralPath 'D:\STC-Input\STC251-CLI-0.93.zip'` 核对。
- 头文件按[仓库清单](插件源码/offline/include-manifest.json)逐个核对。复制时引入的 UTF-8 BOM、Windows 换行和末尾空行会尝试还原，最终字节必须与基线一致。`version.txt` 由构建脚本生成，无需从网站另找。
- 两种导入方式都会先检查全部输入。可重复运行，同内容跳过，遇到不同内容会停止，保留原文件。省略 `-Destination` 时默认使用仓库根目录下已被 Git 忽略的 `assets` 文件夹。

## 构建插件

构建机还需要 **Node.js 24**、**Visual Studio 2022 或 2026 的 C++ 桌面开发工具**、**Windows SDK**、**CMake 和 CTest**。可选安装 Python 3 以运行 newisp 的 Python 测试。学生机只需 VS Code 和完整 VSIX。

在已加载 x64 MSVC 开发环境的 PowerShell 7 中执行。如果还在普通 PowerShell 7 中，可先用 Visual Studio Installer 随附的 `vswhere.exe` 加载工具链。

```powershell
$vswhere = 'C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe'
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
& (Join-Path $vs 'Common7\Tools\Launch-VsDevShell.ps1') -Arch amd64 -HostArch amd64 -SkipAutomaticLocation
```

回到包含 `build.ps1` 的仓库根目录，执行以下命令。

```powershell
.\test.ps1
.\build.ps1 -Assets 'D:\STC-Assets' -Test
```

第一条命令运行无需厂商文件的基础测试。第二条在独立副本中校验资源、编译两个下载工具、打包 newisp 源码与许可证，并运行原生测试、示例编译、源码映射与代码生成测试。整个过程不连接开发板。

成功后，终端最后显示新安装包的路径，格式为 `.build\stc-2.15.5-xxxxxxxx\STC-Assistant-2.15.5.vsix`。每次构建都有独立目录。可用 `-OutputDirectory` 更改输出位置。构建不会自动安装或发布。

## 安装与修复

1. 在 Windows x64 桌面版 VS Code 1.106+ 按 `Ctrl+Shift+X`，点扩展面板右上角 **… → 从 VSIX 安装**，选择完整的 `.vsix` 文件并按提示重新加载窗口。
2. 打开[STC8A8K64D4 示例工程](示例工程/STC8A8K64D4)所在的文件夹，也可以在 **STC助手 → 新建工程** 里选相同型号。只信任自己确认过来源的工程。看到 **CLI 0.93 · 已就绪** 后，打开 C 文件并按 **F7**。
3. 右侧出现 **已生成 HEX** 说明编译链可用。另在示例的 `drivers\timer0.c` 中把光标放到 `TMOD` 上，按 **F12** 检查寄存器定义跳转。这两项都无需下载到开发板。

![成功编译后的 STC 概览和工程树](docs/images/workspace.jpg)

*图中为 STC32G12K128 工程，型号和存储容量会随当前工程改变。*

| 遇到的情况 | 处理方法 |
| --- | --- |
| 编译器未就绪 | 按 `Ctrl+Shift+P` 运行 **STC助手：编译器管理 → 从随附原包部署或修复 0.93**。 |
| 手里有官方编译器 ZIP | 运行 **STC助手：从本地 ZIP 更新编译器**，选择本地 ZIP。需要回退时用 **编译器管理 → 切换或回退已安装版本**。此操作只管理本机编译器，构建用的资源仍需单独准备。 |
| 编译通过，寄存器定义无法跳转 | 在 STC C 模式下运行 **STC助手：修复离线头文件**。此命令从安装包恢复参考文件。如果包内文件缺失，请重新安装完整 VSIX，或补齐上面的三份文件后重新构建。 |
| 导入提示 SHA-256 不符 | 确认附件为原始 0.93 ZIP，头文件未漏行、未格式化，文件名没有多余扩展名。若官方资源已变更，请使用匹配版本，或报告文件名与摘要以便复核。 |
| 构建提示找不到 `cl.exe` 或 x64 环境 | 核对 C++ 桌面开发工作负载和目标架构，在同一个 PowerShell 7 窗口加载工具链后再构建。 |

本地构建产物含另外取得的厂商文件。使用和分发时请核对[各组件的许可范围](THIRD_PARTY.md)。请勿向公开仓库提交这些文件、构建目录、设备日志或个人设置。
