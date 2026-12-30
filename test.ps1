#requires -Version 7.2
# Tests with no compiler, serial device, or external npm packages.
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    & '.\tools\verify-test-isolation.ps1'
    & node.exe '.\插件源码\测试\STC编辑.cjs'
    if ($LASTEXITCODE) { throw 'Failed STC editor checks' }
    & node.exe '.\tools\cli-reference.cjs' --check
    if ($LASTEXITCODE) { throw 'CLI reference mismatch' }
    & node.exe '.\tools\make-font.cjs' --check
    if ($LASTEXITCODE) { throw 'OLED font verification failed' }
    foreach ($suite in '官方资源','首次部署','环境恢复','硬件加速','工程管理','工具栏','STC常量','STC提示','STC兼容声明','STC转换','STC转换面板','串口参数','串口校准','复位同步','G12接口暂停','快捷下载','下载设置','下载边界','设备回归','新建工程窗口','打开已有工程','定长整数','PWM寄存器','STM32工程','STM32器件','组件架构','架构边界','后台服务','工程树','CLI','CLI工程管理','CLI能力与环境','CLI构建历史','CLI硬件参数','CLI固件恢复','硬件选项','CLI串口','CLI调试','CLI高级调试','CLI中断与事件','CLI调试任务','CLI测试套件','CLI源码','CLI后台任务','CLI调试移交','CLI独立宿主','CLI流水线','CLI程序备份','CLI多平台','开发环境','消息清理','工程拖放','STM32调试','STM32双探针','STM32跟踪','STM32固件') {
        & node.exe (Join-Path $PSScriptRoot "插件源码\测试\$suite.cjs")
        if ($LASTEXITCODE) { throw "Failed suite $suite" }
    }
} finally { Pop-Location }
