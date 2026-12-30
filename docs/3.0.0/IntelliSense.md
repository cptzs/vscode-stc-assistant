# STM32 实时检错与智能提示

[设计总览](README.md) · [官方生成工程](官方工具往返.md) · [界面与验收](界面与验收.md)

## 一、日常使用

**可以使用 VS Code 常用的 IntelliSense。** VS Code 提供编辑器和提示界面，C 的语义分析来自 [Microsoft C/C++ 扩展](https://code.visualstudio.com/docs/languages/cpp)（`ms-vscode.cpptools`）。优先复用已有安装。只装 VS Code 的用户在「开发环境」里点选安装或使用已有 VSIX。另提供 clangd 方案，按工程二选一。

- STM32 的 .c 和所属 .h 作为原生 C 打开。补全、悬停、F12、查找引用、宏提示、语义配色和未保存编辑的波浪线交给语言服务。用户主题和诊断偏好保持不变。
- 工程首次配置完成就开始检查。输入时不要求点检查或保存，不随每次按键启动编译器。手动「检查」负责调用真实构建工具补充诊断。编译和链接结果以工具链为准。
- 工程管理 → **智能提示** 显示当前文件、关联编译单元、目标、服务、编译数据库路径、芯片宏、驱动宏、包含目录和最近一次刷新结果。状态区分「已配置」「使用备用配置」「配置已过期」「未安装语言服务」。不把“存在 JSON 文件”显示为“没有错误”。
- 发生整片红线时优先提示核对配置。例「main.c 缺少 STM32F103xE，请检查 CubeMX 目标后重新配置」。只触发当前工程的配置刷新，不清空全局缓存，也不屏蔽用户代码错误。

## 二、让编辑器看见与 GCC 相同的工程

1. 识别当前工程根、构建目录、CMake 目标和 Debug / Release。受信任并确认工具来源后，按工程预设配置 CMake，开启 [CMAKE_EXPORT_COMPILE_COMMANDS](https://cmake.org/cmake/help/latest/variable/CMAKE_EXPORT_COMPILE_COMMANDS.html)。Ninja 生成器在配置阶段即可产生编译数据库，无需先下载或成功链接。
2. 选中目标，按每条记录的 `directory` 解析源文件、包含目录和响应文件。保留真实的 `-D`、`-U`、`-include`、`-I`、`-isystem`、`-std`、CPU、Thumb、FPU 和 ABI。相同文件属于多个目标时，用 File API 的目标与对象目录核对，按目标生成独立的只读视图，无法消歧就提示选择。路径含中文、空格也须可用。拒绝执行数据库中来源不明的命令。
3. 交给 C/C++ 的 `compileCommands`。**匹配的记录优先于基础配置**，所以缺宏要修复实际构建参数。头文件优先关联包含它的 .c。独立头文件或尚未纳入构建的新文件使用该目标的备用配置，标明来源并提示加入构建。避免把整个固件仓库递归加入搜索路径。
4. 复用现有 CMake Tools 等能正确提供当前目标的配置提供者。按 [Microsoft 的配置优先级](https://code.visualstudio.com/docs/cpp/customize-cpp-settings)，提供者会优先于编译数据库。若它提供了桌面编译器或不同目标，显示冲突及处理方式。仅在用户确认后添加本文件夹的独立配置，保留配置文件中的其他条目、注释和选择，不写全局设置。
5. 切换构建配置、改宏、增删编译单元、同步官方输出或移动工程后合并刷新事件。配置成功再原子切换数据库，丢弃旧任务的迟到结果。配置失败保留最后一次有效索引并标明过期，禁止使用旧固件。仅编辑函数体时不运行 CMake。

### STM32F103RCT6 + HAL 的备用配置示意

下列为 **C/C++ 扩展配置**，展示一个本机示例路径。实际根据探测结果生成，用户无需手填。交叉编译用 Arm GCC 查询内建宏与系统头，核对指针宽度、目标架构和有符号性，见 [Microsoft 交叉编译配置](https://code.visualstudio.com/docs/cpp/configure-intellisense-crosscompilation)。

```json
{
  "version": 4,
  "configurations": [{
    "name": "STM32F103RC Debug",
    "compilerPath": "D:/Tools/ArmGNU/bin/arm-none-eabi-gcc.exe",
    "compilerArgs": ["-mcpu=cortex-m3", "-mthumb", "-mfloat-abi=soft"],
    "intelliSenseMode": "windows-gcc-arm",
    "cStandard": "gnu11",
    "compileCommands": ["${workspaceFolder}/build/STM32F103RCT6/Debug/compile_commands.json"],
    "defines": ["STM32F103xE", "USE_HAL_DRIVER"],
    "includePath": [
      "${workspaceFolder}/Core/Inc",
      "${workspaceFolder}/Drivers/STM32F1xx_HAL_Driver/Inc",
      "${workspaceFolder}/Drivers/STM32F1xx_HAL_Driver/Inc/Legacy",
      "${workspaceFolder}/Drivers/CMSIS/Device/ST/STM32F1xx/Include",
      "${workspaceFolder}/Drivers/CMSIS/Include"
    ]
  }]
}
```

只列实际存在且当前目标使用的目录。路径与顺序来自生成工程。`stdint.h`、`stddef.h`、`math.h` 等跟随 Arm 工具链。不能混入桌面 SDK 或 STC 标准头。`STM32F103xE` 是 F103RC 所属器件组，不能把完整订货号直接当成器件宏。芯片换到其他系列时重新选择对应设备包和目标参数。

## 三、HAL、LL、CMSIS 有哪些需要特别处理的写法

以下以本机 STM32Cube F1 1.8.7 的头文件为例。可对照 [ST F1 HAL/LL 驱动](https://github.com/STMicroelectronics/stm32f1xx-hal-driver/tree/master/Inc)、[ST F1 器件定义](https://github.com/STMicroelectronics/cmsis-device-f1/tree/master/Include) 和 [Arm CMSIS 的 GCC 适配](https://github.com/ARM-software/CMSIS_5/blob/develop/CMSIS/Core/Include/cmsis_gcc.h)。其他版本按自身头文件和编译配置识别。

| 常见写法 | 实际含义与处理 |
| --- | --- |
| `GPIOA->BSRR`、`RCC->APB2ENR` | 地址宏、结构体指针和成员访问。正确选中器件头才能列出寄存器。保留类型，打错成员要报错 |
| `__IO`、`__I`、`__O`、`__IM`、`__OM` | CMSIS 的访问限定宏，通常展开为 volatile 或带 const 的限定符。保留原头定义。C 类型不能保证所有硬件访问权限 |
| `__HAL_RCC_GPIOA_CLK_ENABLE()`、`SET_BIT`、`MODIFY_REG` | 多行宏、位运算、do/while 和临时变量。按预处理条件展开，不用正则替换宏体 |
| `HAL_GPIO_TogglePin`、`GPIO_InitTypeDef` | 按工程引用 HAL 头。核对 USE_HAL_DRIVER、实际 stm32f1xx_hal_conf.h 和 HAL_GPIO_MODULE_ENABLED。声明可见也要将对应的驱动源加入链接 |
| `LL_GPIO_SetOutputPin`、`__STATIC_INLINE` | 许多 LL 操作直接在对应 LL 头文件内定义。启用完整初始化等接口时按所用驱动设置 USE_FULL_LL_DRIVER，并加入所需 LL 源。不能无条件为所有工程开启 |
| `__WEAK`、`__PACKED_STRUCT`、`__ALIGNED(4)`、`__STATIC_FORCEINLINE` | GCC 属性决定弱符号、布局、对齐和内联。使用 GNU C 语法与原版 cmsis_gcc.h，禁止清空属性来消除红线。弱回调是否被覆盖要检查链接结果 |
| `__NOP()`、`__WFI()`、`__disable_irq()`、`__get_PRIMASK()` | 常见实现使用 GNU 内联汇编、寄存器约束和编译器屏障。编辑器只提供外围 C 语义，指令和约束交给 Arm GCC 与汇编器验证 |
| `SysTick_Handler`、`USART1_IRQHandler` | 一般是普通 C 函数，名称要与向量表和启动文件一致。重复实现或名称拼错需检查符号表、链接和实板中断 |
| `startup_*.s`、`.S`、`.ld` | 单独使用汇编或链接脚本语言模式，保留大小写及预处理差异。用真实构建诊断，不能套 C 解析器 |

HAL 和 LL 可以在同一工程内编译。对同一硬件单元要明确初始化、状态机、标志位、DMA 和中断由谁负责。LL 直接改动 HAL 正在管理的寄存器，语言服务无法判断运行时是否冲突。H7 后续还要核对内核、FPU、浮点 ABI、供电宏和缓存一致性。

## 四、与现有 STC 工程共存

- [cpp.js](../../插件源码/cpp.js) 等现有入口先按文件 URI 查找所属工程。STC 的 bit、sbit、sfr、xdata、interrupt 兼容逻辑和专用配色只在 STC 工程运行。禁止全局将 *.h 关联到 STC C。多根工作区按文件夹隔离配置，同一根有多个工程时按最近有效清单分派，歧义时要求指定归属。
- 使用 clangd 时读取相同的数据库并指定构建目录。只允许查询已确认的 Arm 驱动程序，处理 clangd 不接受的 GCC 参数时使用分析专用副本，原编译参数保留。详见 [clangd 编译命令说明](https://clangd.llvm.org/design/compile-commands)。同一文件由一个语言服务负责，避免重复波浪线。若两者无法按目录隔离，提示改用独立工作区。
- 构建诊断单独标为 Arm GCC、汇编或链接。依据文件、范围和信息去重助手自身的消息，保留外部扩展的诊断。修复后清理本次构建对应条目。工具链报错而编辑器未报时显示原始命令、工作目录与差异，便于复现。

## 五、已做的验证和待测项

本机 Arm GCC 15.2.1，F1 1.8.7，F103RC 的 Core/Inc。用 `-mcpu=cortex-m3 -mthumb -mfloat-abi=soft -std=gnu11 -Og -Wall -Werror=implicit-function-declaration -S -o -` 生成汇编文本。两个正例均定义 STM32F103xE 和 USE_HAL_DRIVER，使用如下探针代码。

```c
#include "stm32f1xx.h"
#include "stm32f1xx_ll_gpio.h"
#include <stdint.h>
__PACKED_STRUCT Record { uint8_t code; uint32_t value; };
__ALIGNED(4) static volatile uint32_t sample;
__WEAK void test_hook(void) { __NOP(); }
void probe(void) {
    __HAL_RCC_GPIOA_CLK_ENABLE();
    HAL_GPIO_TogglePin(GPIOA, GPIO_PIN_0);
    LL_GPIO_SetOutputPin(GPIOA, LL_GPIO_PIN_1);
    GPIOA->BSRR = GPIO_PIN_2;
    sample = __get_PRIMASK();
    __disable_irq();
    __set_PRIMASK(sample);
    test_hook();
}
```

| 变体 | 已观察结果 |
| --- | --- |
| 普通 LL + HAL | 成功生成汇编。可见弱符号 test_hook、HAL 调用、PRIMASK 读和关中断指令 |
| 增加 USE_FULL_LL_DRIVER | 同一段代码成功生成汇编，另测了完整 LL 函数的符号解析，见下文 |
| 改成 GPIOA->NOT_A_REGISTER | 编译器在第 11 行报告成员不存在 |
| 去掉 STM32F103xE | 编译器在 stm32f1xx.h 的器件选择检查处报错 |

### 补充验证 · 内联汇编和驱动链接

在上述两个正例基础上，将 `-S -o -` 改为 `-c` 生成 ARM 可重定位目标文件。完整 LL 组额外加入以下编译探针，仅核验引用关系，不在板上执行。

```c
void setup_gpio(void) {
    LL_GPIO_InitTypeDef cfg;
    LL_GPIO_StructInit(&cfg);
    LL_GPIO_Init(GPIOA, &cfg);
}
```

- 两组目标文件反汇编均有 `nop`、`mrs … PRIMASK`、`cpsid i` 和 `msr PRIMASK …`，弱符号 test_hook 保留。单独编译时 HAL_GPIO_TogglePin 是待链接符号，完整组的 LL_GPIO_Init 和 LL_GPIO_StructInit 也待链接。
- 用 `-r -nostdlib` 做局部链接，普通组加入 stm32f1xx_hal_gpio.c，完整组再加入 stm32f1xx_ll_gpio.c。两组均生成 ARM REL 文件，nm 显示对应函数均已定义，没有待解析的外部符号。这也是为何工程管理必须同时核对头文件、宏和驱动源文件。

**本次未运行 VS Code 语言服务，未链接带启动文件与内存布局的完整固件，也未烧录或验证中断。** 上线前在真实扩展宿主分别测 Microsoft C/C++ 和 clangd。打开未保存的 main.c，输入 `GPIOA->` 应出现 BSRR，写错成员应在输入停止后标红，撤销后自动消失。验证 HAL 声明、LL 内联、宏与寄存器的悬停和 F12，切换 Debug / Release、重新生成、删除器件宏并恢复。再并排打开 STC32，确认两个工程的语法、配色和诊断互不污染。
