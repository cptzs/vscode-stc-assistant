# 组件来源与许可

| 组件 | 仓库中的形式 | 说明 |
| --- | --- | --- |
| VS Code 扩展、Link1D、示例、兼容头文件 | 源码 | [MIT](LICENSE)。`插件源码/offline/stdlib` 为项目的兼容声明与实现子集。 |
| Arm CMSIS-View Event Recorder | [STM 跟踪组件](插件源码/trace) | Arm 源文件、[Apache-2.0 许可](插件源码/trace/LICENSE)和[来源说明](插件源码/trace/NOTICE.txt)随 STM 组件提供。 |
| STM32F103 工具和开发文件 | 环境管理中心按需获取 | Arm GNU、CMake、Ninja、OpenOCD 和 STM32CubeF1 的来源与摘要见[组件目录](插件源码/stm-downloads.json)。按各上游许可使用和分发。 |
| OLED 6×8 ASCII 字模 | [生成脚本](tools/make-font.cjs) 和输出 | 项目自绘 5×7 点阵并留出一列和一行间距，采用 MIT。 |
| newisp-cli 1.1.2 | [独立工具源码](tools/newisp) | 基于 [Jihao2048/newisp-cli](https://github.com/Jihao2048/newisp-cli) 提交 `3f7067f440aef138f04b3aa3b11d3430c6420a59` 的修改版。保留 [GPL v3](tools/newisp/LICENSE)、[修改说明](tools/newisp/STC-ASSISTANT.md) 及上游声明。插件通过独立进程调用。 |
| HIDAPI | newisp 的上游依赖 | 保留 [上游许可选择和声明](tools/newisp/third_party/hidapi/LICENSE.txt)。 |
| STC251-CLI 0.93 | 只保留版本及摘要 | 用户勾选确认后，扩展自动读取 [STC 官方发布页](https://www.stcaimcu.com/thread-25182-1-1.html) 的公开附件，校验原包和两个编译脚本。 |
| STC芯片头文件库 | 只保留文件名、版本及摘要 | 勾选确认后，扩展从 [STC 网页 IDE](https://stcide.stcaimcu.com/) 的公开数据读取或生成参考文件，逐个验证。 |

## 标准头文件与运算支持

| 使用的接口 | 由谁提供 | 进入编译的内容 |
| --- | --- | --- |
| [`stdint.h`](插件源码/offline/stdlib/common/stdint.h)、[`stdbool.h`](插件源码/offline/stdlib/common/stdbool.h) | STC助手的 MIT 兼容头文件 | 按需将类型和宏加入编译副本。`uint32_t` 映射为 `unsigned long`，`bool` 映射为 `unsigned char`，提供 `true` 和 `false` |
| [`string.h`](插件源码/offline/stdlib/common/string.h) | 扩展提供编辑器声明，STC251-CLI 提供实际实现 | `strlen`、`strcpy` 等使用编译器内置支持 |
| STC32 的 [`math.h`](插件源码/offline/stdlib/c251/math.h) | 扩展提供编辑器声明，STC251-CLI 提供实际实现 | `sin`、`sqrt` 等由编译器处理。STC8 的 [`math.h`](插件源码/offline/stdlib/c51/math.h) 只引入整数工具 |
| `uint32_t` 乘、除、取余 | STC251-CLI 的目标代码生成和运行时支持 | 使用 C 运算符即可。四款目标均能在没有外部 `.lib` 时编译链接 |
| [`stc_fixed.h`](插件源码/offline/stdlib/common/stc_fixed.h) | STC助手的 [C 源码](插件源码/runtime.js) | 引用时把 `stc_fixed.c` 加入编译副本，提供整数平方根与 Q15 正弦、余弦近似计算 |

具体哪些头文件会参与编译见[标准库清单](插件源码/offline/stdlib-manifest.json)的 `stage` 字段。工程自带的同名头文件优先。

[STC 官网另行提供的硬件运算库](https://stcai.com/khs)包括 MDU32、TFPU 和 DSP32。扩展没有捆绑或自动链接这些独立的 `.lib`。当前[工程导入](插件源码/project-items.js)只接受 `WC251LIB` 格式的静态库。

[硬件加速](docs/editor.md#硬件加速)由本项目的[编译适配代码](插件源码/arithmetic.cjs)和 [MDU16 指令生成代码](插件源码/mdu16.cjs)实现。扩展仅对摘要匹配的 0.93 工程编译进程启用适配，按芯片选择后端并统计最终汇编里的触发指令。适配代码随插件发布，官方编译脚本仍由用户通过资源页获取。

寄存器与操作数参考 [STC8A8K64D4 手册](https://stcmicro.com/datasheet/stc8a8k64d4-cn.pdf)第 25 章、[STC32F 手册](https://atta.szlcsc.com/upload/public/pdf/source/20230914/EE84BFAB73746799BFCD977324263BA5.pdf)第 35 章以及 [STC32G144K246 手册](https://atta.szlcsc.com/upload/public/pdf/source/20251231/A9928C8EF6FB79878CF35B472B5703E6.pdf)第 35、36 章。

## 使用官方资源

GitHub Releases 提供已编译的扩展。公开 VSIX 不含 STC 编译器、寄存器头文件、官方 IDE 或 Keil 工具链。

自动部署前，用户需确认尊重 STC 版权、遵守相关许可与开源协议，且通过此功能取得的官方资源仅用于个人学习或兴趣开发，不用于商用发布。此项确认是本项目对资源获取功能设置的使用条件。它不代表 STC 授予了额外权利，也不改变 MIT、GPL 等许可证已授予的权利。厂商文件、资料及商标归各自权利人所有。
