# 构建 STC助手

公开源码和本机使用的离线资源分开保存。完整构建生成一份本地 VSIX，构建脚本不会自动安装、发布或连接开发板。

## 1. 获取源码并检查

使用 Git 克隆仓库。构建会读取 Git 跟踪的 newisp 文件清单来打包对应源码，因此网页上的 Download ZIP 无法直接执行完整构建。

```powershell
git clone https://github.com/cptzs/vscode-stc-assistant.git
Set-Location -LiteralPath '.\vscode-stc-assistant'
.\test.ps1
```

基础测试需要 Windows、PowerShell 7.2+ 和 Node.js 24。它覆盖串口参数、工具栏、窗口切换、代码生成、PWM 寄存器用例和 OLED 字模一致性。

## 2. 准备本地依赖

- Visual Studio 2022 或 2026 的 C++ 桌面开发工具、Windows SDK、CMake 和 CTest。请使用 x64 开发者 PowerShell 7。可选安装 Python 3 以运行 newisp 的 Python 测试。
- [STC 官方发布帖](https://www.stcaimcu.com/thread-25182-1-1.html) 中的 STC251-CLI 0.93 原始 ZIP。保留原始文件，不要重新压缩。
- [STC IDE](https://stcide.stcaimcu.com/) 的三个寄存器参考头文件。当前基线来自 `stc-ide-85cd5f59`。若已有相同版本的本地资源，可直接使用原 `offline` 目录。F12K54 与 G12K128 使用同一份 `STC32G.H`。

将有权使用的文件放在仓库外，目录结构如下。

```text
D:\STC-Assets\
├── STC251-CLI-0.93.zip
└── include\
    ├── STC8A8K64D4.H
    ├── STC32G.H
    └── STC32G144K246.H
```

构建前会检查 [编译器摘要](插件源码/distribution.js) 和 [头文件清单](插件源码/offline/include-manifest.json)。如有差异，请检查版本与原始字节，包括编码和换行。使用其他版本需要重新核对兼容性。脚本不会下载或自动信任替代文件。

## 3. 运行完整构建

从已启用 x64 MSVC 的 PowerShell 7 运行以下命令。

```powershell
.\build.ps1 -Assets 'D:\STC-Assets' -Test
```

脚本在 `.build` 下创建独立目录，也可以通过 `-OutputDirectory` 指定位置。它在副本中编译 Link1D 和 newisp，写入本次生成的可执行文件摘要，并打包 newisp 源码和许可证。插件运行时仍会校验程序完整性。`-Test` 增加 CTest、示例编译、空白工程、源码映射和外设代码测试。

## 4. 本地安装

打开 Windows x64 桌面版 VS Code 1.106 或更高版本。在扩展页右上角选择「…」→「从 VSIX 安装」，选取刚生成的 `STC-Assistant-2.15.4.vsix` 并重新加载窗口。

本地构建产物包含另行提供的厂商文件。请根据各组件的许可安排使用和分发。提交代码时只提交源码及测试，不要加入 `.build`、厂商文件、设备日志或个人设置。
