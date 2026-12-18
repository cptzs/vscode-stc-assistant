# 组件来源与许可

| 组件 | 仓库中的形式 | 说明 |
| --- | --- | --- |
| VS Code 扩展、Link1D、示例、兼容头文件 | 源码 | [MIT](LICENSE)。`插件源码/offline/stdlib` 为项目的兼容声明与实现子集。 |
| OLED 6×8 ASCII 字模 | [生成脚本](tools/make-font.cjs) 和输出 | 项目自绘 5×7 点阵并留出一列和一行间距，采用 MIT。 |
| newisp-cli 1.1.2 | [独立工具源码](tools/newisp) | 基于 [Jihao2048/newisp-cli](https://github.com/Jihao2048/newisp-cli) 提交 `3f7067f440aef138f04b3aa3b11d3430c6420a59` 的修改版。保留 [GPL v3](tools/newisp/LICENSE)、[修改说明](tools/newisp/STC-ASSISTANT.md) 及上游声明。插件通过独立进程调用。 |
| HIDAPI | newisp 的上游依赖 | 保留 [上游许可选择和声明](tools/newisp/third_party/hidapi/LICENSE.txt)。 |
| STC251-CLI 0.93 | 只保留版本及摘要 | 由构建者从 [STC 发布帖](https://www.stcaimcu.com/thread-25182-1-1.html) 另行获取。 |
| STC 寄存器参考头文件 | 只保留文件名、版本及摘要 | 由构建者另行提供，来源为 [STC IDE](https://stcide.stcaimcu.com/)。 |

本仓库的 MIT 许可仅覆盖项目自有内容。厂商工具、设备资料及其商标归各自权利人所有。仓库不包含 Keil 工具链、STC 官方编译器、官方 IDE 或预编译的插件包。
