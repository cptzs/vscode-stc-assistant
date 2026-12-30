# CLI 工程管理 · 3.0.0-dev.17

Windows x64 安装同版本的 MCU Assistant 和目标品牌组件，按需部署工具链。用可信窗口激活扩展一次，之后可以关闭 VS Code。独立配置请运行「单片机开发助手 → 复制 CLI 命令」获取当前路径。默认配置用下方入口。

```powershell
$mcu = Join-Path $env:LOCALAPPDATA 'MCU-Assistant\bin\mcu-assistant.exe'
& $mcu version --format json
& $mcu help
```

不要直接运行 `mcu`。Windows 可能先找到系统里的 NVIDIA 工具。扩展不修改 PATH，不替换系统文件。旧脚本指定的私有路径 `%LOCALAPPDATA%\MCU-Assistant\bin\mcu.exe` 仍可用。使用 `--format json` 时检查进程退出码和 `ok`，具体字段见[调用约定](CLI使用.md)。

## 旧工程的兼容声明

从 dev.46 起，先保存工程并预览。请查看 `preview` 中的文件、行号和替换内容，以及 `issues` 中保留的声明。没有变更或存在阻塞项时不会提供 `planId`。

```powershell
$dir = 'D:\MCU\Demo'
$plan = & $mcu --project $dir --format json project compat | ConvertFrom-Json
$plan.data.preview | ConvertTo-Json -Depth 6
$plan.data.issues
```

确认要保存清单所列的变更后，单独运行下列命令。应用时重新核对文件和工程指纹，遇到未保存的编辑或输入变化会停止。CLI 写入不进入编辑器的撤销历史，请提前保存版本。

```powershell
if ($plan.ok -and $plan.data.planId) {
    & $mcu --project $dir --format json project compat --apply $plan.data.planId
}
```

## 打开已有工程

```powershell
$dir = 'D:\Projects\F103Demo'
& $mcu project import --source $dir --format json
& $mcu --project $dir project files --format json
& $mcu --project $dir project config --format json
```

传入工程根目录、`stc.json` 或 `mcu.json` 会返回实际目录和型号。此命令只读，不切换编辑器窗口。Agent 可把 `data.dir` 作为后续命令的 `--project`。`project info` 也可从源码子目录向上查找。`project files` 和 `project rescan` 都会重新读取磁盘。

## 从空目录建工程

先保存编辑器中的修改。CLI 只看到磁盘内容。以下两段分步运行，先检查型号、写入位置和文件清单。

```powershell
$dir = 'D:\Projects\Blink'
$op = @('--project', $dir, 'project', 'init', '--part', 'STM32F103RCT6')
$preview = & $mcu --format json @op | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$preview.data.planId) { throw $preview.error.message }
$preview.data | Select-Object dir, part, platform, notes
$preview.data.changes | Format-Table action, path, bytes
```

确认后应用相同参数，再检查和编译。只对可信工程执行，CMake 配置、编译和修改栈大小都可能运行工程脚本。

```powershell
& $mcu --format json @op --apply $preview.data.planId
if ($LASTEXITCODE -ne 0) { throw '工程写入失败，请核对返回信息' }
& $mcu --format json --project $dir check
if ($LASTEXITCODE -ne 0) { throw '请先处理编译诊断' }
& $mcu --format json --project $dir build
```

- 新建及官方工程导入须指定 `--project`，父目录要存在，目标目录须为空或尚未创建。导入副本请放到来源目录以外。
- STC 可选 `--layout ide`（默认）、`modular`、`aicube`。STM32F103 可选 `cmsis`（默认）或 `hal`，用 `--pack` 指定本地 STM32CubeF1 固件包根目录。
- 导入官方工程时，把上例中的 `project init --part ...` 换成 `project import --source 文件路径`。支持 STC IDE 的 `.stcproj.json`、AiCube 的 `.aic`、CubeMX 的 `.ioc`（CMake/GCC）。也可用 `--kind stc-ide`、`--kind aicube` 或 `--kind cubemx` 显式选择。AiCube 可指定生成目录。如源文件没有唯一订货型号，补充 `--part`。

## 文件、分组与配置

下表中每项写操作都使用前面的预览与应用流程。举例，先将 `$op` 设为 `@('--project',$dir,'group','add','--name','驱动')`，核对并应用。然后用新的 `$op` 和新的预览创建模块。`--file`、`--folder` 相对工程根目录，`--source` 相对当前工作目录，推荐传绝对路径。

| 操作 | 参数示例 |
| --- | --- |
| 创建目录、模块 | `folder new --name drivers`、`module new --name led --group 驱动` |
| 单独新建、加入已有文件 | `file new --name sensor.h`、`file add --source D:\Lib\sensor.c` |
| 重命名、移除 | `file rename --file Core/Src/led.h --name light.h`、`file remove --file Core/Src/led.c` |
| 分组 | `group add --name 驱动`、`group rename --group 驱动 --name 外设`、`group remove --group 外设` |
| 分配、解除分组 | `group assign --file Core/Src/led.c --group 驱动`、`group unassign --file Core/Src/led.c` |
| 添加、移除搜索路径 | `include add --folder Core/Src/drivers`、`include remove --folder Core/Src/drivers` |
| 修改单项 | `project set --key name --value Blink` |

默认目录为 STC 工程根 或 STM32 入口所在目录。新建模块同时生成 `.c`、`.h` 和初始化函数。可用 `--folder` 选择已有目录。重命名头文件只更新能解析到它的直接包含语句，宏拼接和自定义搜索规则须自行核对。移除文件会保留磁盘文件，已有代码仍可能包含该头文件。删除分组保留成员。STM32 新增源文件通过 CMake 接入，`project files` 的 `sources` 只列助手管理的部分，原构建脚本管理的源文件应在原脚本中调整。

以 `project config` 返回的 `settings` 为准。修改编译配置后重新 `build` 获取新产物。

| 平台 | 支持的设置 |
| --- | --- |
| STC | `warnAtBytes.rom`、`.xdata`、`.edata` 按容量填写字节数。芯片支持的 `acceleration.integer`、`.float`、`.trig`、`.sqrt` 接受 `true` 或 `false` |
| STM32 | `defines` 用逗号分隔，例如 `'LED=1,LOG'`。传 `'[]'` 清空助手附加的宏 |
| STM32F103 | `profile` 支持 `Debug`、`Release`。`stack` 填 8 字节对齐的字节数，如 `1536`。仅修改可识别的链接脚本，重新链接并核验 ELF，失败时尝试恢复 |

应用前会重新计算变更计划，旧 `planId` 不匹配时返回 `STALE`。请重新预览，勿自动重试写入。写入中途发生冲突时尝试回滚，检查错误中列出的残留目录和 `.mcu-recovery-` 文件。工程命令不触发烧录。硬件操作见 [STM32 调试](CLI调试.md) 和 [STC](CLI多平台.md)。
