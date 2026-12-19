#requires -Version 7.2
# Tests with no compiler, serial device, or external npm packages.
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    & node.exe '.\tools\make-font.cjs' --check
    if ($LASTEXITCODE) { throw 'OLED font verification failed' }
    foreach ($suite in '官方资源','首次部署','升级迁移','环境恢复','硬件加速','工程管理','工具栏','串口参数','串口校准','新建工程窗口','定长整数','PWM寄存器') {
        & node.exe (Join-Path $PSScriptRoot "插件源码\测试\$suite.cjs")
        if ($LASTEXITCODE) { throw "Failed suite $suite" }
    }
} finally { Pop-Location }
