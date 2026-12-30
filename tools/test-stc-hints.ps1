#requires -Version 7.2
# The optional project must expose the keypad/seg_display sample symbols.
param(
    [Parameter(Mandatory)][string]$Packages,
    [string]$Project,
    [switch]$WithCppTools,
    [switch]$Native,
    [string]$CodeRoot=(Split-Path -Parent (Split-Path -Parent (Get-Command code.cmd).Source)),
    [string]$StcResources=(Join-Path $env:APPDATA 'Code\User\globalStorage\lidranger.stc-assistant')
)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'test-isolation.ps1')
$env:VSCODE_PORTABLE=$null
$env:ELECTRON_RUN_AS_NODE=$null
$base=Join-Path ([IO.Path]::GetTempPath()) ('mcu-hints-'+[guid]::NewGuid().ToString('N'))
$user=Join-Path $base 'user'
$ext=Join-Path $base 'extensions'
$runner=Join-Path $base 'runner'
$board=Join-Path $base 'board'
$store=Join-Path $user 'User\globalStorage\lidranger.stc-assistant'
foreach($dir in $runner,$ext,$store,$board){$null=[IO.Directory]::CreateDirectory($dir)}
$iso=New-AssistantTestProfile $base
"Profile $base"
if($Native){
    if(!$Project){throw 'Supply a converted keypad/seg_display fixture with -Project.'}
    $WithCppTools=$true
    foreach($name in 'main.c','seg_display.c','seg_display.h','keypad.c','keypad.h','stc.json','stc_compat.h'){
        Copy-Item -LiteralPath (Join-Path $Project $name) -Destination $board
    }
}elseif($Project){
    foreach($name in 'main.c','seg_display.c','seg_display.h','stc.json'){
        Copy-Item -LiteralPath (Join-Path $Project $name) -Destination $board
    }
}else{
    '{"target":"STC8A8K64D4","sources":["main.c","seg_display.c"]}' | Set-Content -LiteralPath "$board\stc.json" -Encoding UTF8
    @'
#include <STC8A8K64D4.H>
#include "seg_display.h"
#define KEYPAD_NONE 0xFF // 无按键
typedef enum {
  KEYPAD_RELEASED = 0,
  KEYPAD_SHORT, // 短按
  KEYPAD_LONG
} KeyState;
// 矩阵键盘初始化
void Keypad_Init(void) {}
void tick(void) interrupt 1 {}
static int Choose(KeyState key, int fallback) { return key ? key : fallback; }
void main(void) {
    KeyState k = KEYPAD_SHORT;
    Keypad_Init();
    Seg_Show((int)Choose(k, KEYPAD_NONE), SEG_DP_NONE);
    while(1) {}
}
'@ | Set-Content -LiteralPath "$board\main.c" -Encoding UTF8
    @'
typedef enum {
  SEG_DP_NONE = 4 ///< 不显示小数点
} SegDpPos_t;
void Seg_Show(int number, SegDpPos_t dpPos);
'@ | Set-Content -LiteralPath "$board\seg_display.h" -Encoding UTF8
    @'
#include "seg_display.h"
/// @brief 显示数字到数码管
/// @param number 要显示的数字
/// @param dpPos 小数点位置
void Seg_Show(int number, SegDpPos_t dpPos) {}
'@ | Set-Content -LiteralPath "$board\seg_display.c" -Encoding UTF8
}
foreach($name in 'include','toolchains'){
    Copy-Item -LiteralPath (Join-Path $StcResources $name) -Destination $store -Recurse
}
if($WithCppTools){
    $cpp=Get-ChildItem -LiteralPath "$env:USERPROFILE\.vscode\extensions" -Directory -Filter 'ms-vscode.cpptools-*-win32-x64' |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if(!$cpp){throw 'C/C++ is not installed.'}
    Copy-Item -LiteralPath $cpp.FullName -Destination $ext -Recurse
    'with-cpptools' | Set-Content -LiteralPath "$runner\with-cpptools" -Encoding UTF8
}
foreach($name in 'mcu','stc'){
    $pkg=@(Get-ChildItem -LiteralPath $Packages -Filter "$name-Assistant-*.vsix")
    if($pkg.Count -ne 1){throw "Expected one $name package"}
    & (Join-Path $CodeRoot 'bin\code.cmd') @iso --user-data-dir $user --extensions-dir $ext --install-extension $pkg[0].FullName
    if($LASTEXITCODE){throw 'Test installation failed'}
}
'{"name":"hints-smoke","version":"0.0.1","publisher":"devtest","engines":{"vscode":"^1.106.0"}}' | Set-Content -LiteralPath "$runner\package.json" -Encoding UTF8
@{
    'files.autoSave'='off'
    'extensions.autoUpdate'=$false
    'extensions.autoCheckUpdates'=$false
    'telemetry.telemetryLevel'='off'
    'workbench.startupEditor'='none'
    'stcAssistant.editorMode'='auto'
    'stcAssistant.systemPortsOnly'=$true
    'stcAssistant.autoDeploy'=$false
    'update.mode'='none'
} | ConvertTo-Json | Set-Content -LiteralPath "$user\User\settings.json" -Encoding UTF8
$test=if($Native){'test-stc-native.cjs'}else{'test-stc-hints.cjs'}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot $test) -Destination "$runner\run.cjs"
$options=$iso+@("--user-data-dir=$user","--extensions-dir=$ext","--extensionDevelopmentPath=$runner","--extensionTestsPath=$runner\run.cjs",'--disable-workspace-trust','--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry','--disable-gpu','--new-window',$board)
$app=Start-Process -FilePath (Join-Path $CodeRoot 'Code.exe') -ArgumentList ($options|ForEach-Object {'"'+$_+'"'}) -WindowStyle Hidden -PassThru
if(!$app.WaitForExit(90000)){throw 'Hint test timeout'}
Assert-AssistantTestProfile $user
$result=Get-Content -LiteralPath "$base\hints.log" -Encoding UTF8
$result
if($app.ExitCode -or @($result)[-1] -cne 'PASS'){throw "Hint test failed in $base"}
