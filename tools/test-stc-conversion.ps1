#requires -Version 7.2
# Run only the conversion controller. Loading the full extension would start
# unrelated device discovery and require resources this test does not need.
param(
    [string]$Packages,
    [string]$CodeRoot=(Split-Path -Parent (Split-Path -Parent (Get-Command code.cmd).Source))
)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'test-isolation.ps1')
$env:VSCODE_PORTABLE=$null
$env:ELECTRON_RUN_AS_NODE=$null
$base=Join-Path ([IO.Path]::GetTempPath()) ('mcu-conversion-'+[guid]::NewGuid().ToString('N'))
$user=Join-Path $base 'user'
$ext=Join-Path $base 'extensions'
$runner=Join-Path $base 'runner'
$board=Join-Path $base '样例'
foreach($dir in $runner,$ext,"$user\User",$board){$null=[IO.Directory]::CreateDirectory($dir)}
$iso=New-AssistantTestProfile $base
"Profile $base"
if($Packages){
    $pkg=@(Get-ChildItem -LiteralPath $Packages -File -Filter 'STC-Assistant-*.vsix')
    if($pkg.Count -ne 1){throw 'Expected exactly one STC package'}
    [IO.Compression.ZipFile]::ExtractToDirectory($pkg[0].FullName,"$base\package")
    $source="$base\package\extension"
    "VSIX $($pkg[0].Name)"
}else{
    $source=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\插件源码')).Path
    "Source $source"
}
if(!(Test-Path -LiteralPath "$source\stc-convert-editor.js")){throw 'Conversion controller missing'}
$source | Set-Content -LiteralPath "$runner\source.txt" -Encoding UTF8
'{"name":"conversion-smoke","version":"0.0.1","publisher":"devtest","engines":{"vscode":"^1.106.0"}}' | Set-Content -LiteralPath "$runner\package.json" -Encoding UTF8
'{"target":"STC8A8K64D4","sources":["main.c"]}' | Set-Content -LiteralPath "$board\stc.json" -Encoding UTF8
@{
    'files.autoSave'='off'
    'extensions.autoUpdate'=$false
    'extensions.autoCheckUpdates'=$false
    'telemetry.telemetryLevel'='off'
    'workbench.startupEditor'='none'
    'window.dialogStyle'='custom'
    'update.mode'='none'
} | ConvertTo-Json | Set-Content -LiteralPath "$user\User\settings.json" -Encoding UTF8
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'test-stc-conversion.cjs') -Destination "$runner\run.cjs"
$installed=@(& (Join-Path $CodeRoot 'bin\code.cmd') @iso --user-data-dir $user --extensions-dir $ext --list-extensions)
if($LASTEXITCODE -or $installed.Count){throw 'Expected an empty, isolated extension installation'}
$options=$iso+@("--user-data-dir=$user","--extensions-dir=$ext","--extensionDevelopmentPath=$runner","--extensionTestsPath=$runner\run.cjs",'--disable-workspace-trust','--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry','--disable-gpu','--new-window',$board)
$app=Start-Process -FilePath (Join-Path $CodeRoot 'Code.exe') -ArgumentList ($options|ForEach-Object {'"'+$_+'"'}) -WindowStyle Hidden -PassThru
if(!$app.WaitForExit(90000)){throw 'Conversion test timeout'}
Assert-AssistantTestProfile $user
$result=Get-Content -LiteralPath "$base\conversion.log" -Encoding UTF8
$result
if($app.ExitCode -or @($result)[-1] -cne 'PASS'){throw "Conversion test failed in $base"}
