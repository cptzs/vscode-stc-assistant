#requires -Version 7.2
param([Parameter(Mandatory)][string]$Packages,
    [Parameter(Mandatory)][string]$Project,
    [string]$CodeRoot=(Split-Path -Parent (Split-Path -Parent (Get-Command code.cmd).Source)),
    [string]$StcResources=(Join-Path $env:APPDATA 'Code\User\globalStorage\lidranger.stc-assistant'))
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'test-isolation.ps1')
$env:VSCODE_PORTABLE=$null
$env:ELECTRON_RUN_AS_NODE=$null
$base=Join-Path ([IO.Path]::GetTempPath()) ('mcu-editor-'+[guid]::NewGuid().ToString('N'))
$user=Join-Path $base 'user'
$ext=Join-Path $base 'extensions'
$runner=Join-Path $base 'runner'
$test=Join-Path $base 'board'
$store=Join-Path $user 'User\globalStorage\lidranger.stc-assistant'
foreach($d in $runner,$ext,$store,$test){$null=[IO.Directory]::CreateDirectory($d)}
$iso=New-AssistantTestProfile $base
"Profile $base"
foreach($name in 'stc.json','main.c'){ Copy-Item -LiteralPath (Join-Path $Project $name) -Destination $test }
foreach($name in 'include','toolchains'){Copy-Item -LiteralPath (Join-Path $StcResources $name) -Destination $store -Recurse}
$cpp=Get-ChildItem -LiteralPath "$env:USERPROFILE\.vscode\extensions" -Directory -Filter 'ms-vscode.cpptools-*-win32-x64'|Sort-Object LastWriteTime -Descending|Select-Object -First 1
Copy-Item -LiteralPath $cpp.FullName -Destination $ext -Recurse
foreach($name in 'mcu','stc'){
  $pkg=@(Get-ChildItem -LiteralPath $Packages -Filter "$name-Assistant-*.vsix")
  if($pkg.Count -ne 1){throw 'Expected one package per component'}
  & (Join-Path $CodeRoot 'bin\code.cmd') @iso --user-data-dir $user --extensions-dir $ext --install-extension $pkg[0].FullName
  if($LASTEXITCODE){throw 'Test installation failed'}
}
'{"name":"editor-smoke","version":"0.0.1","publisher":"devtest","engines":{"vscode":"^1.106.0"}}'|Set-Content -LiteralPath "$runner\package.json" -Encoding utf8
'{"editor.defaultFormatter":"esbenp.prettier-vscode","[c]":{"editor.defaultFormatter":"ms-vscode.cpptools"},"editor.formatOnSave":true,"editor.formatOnType":true,"editor.formatOnPaste":true,"extensions.autoUpdate":false,"extensions.autoCheckUpdates":false,"telemetry.telemetryLevel":"off","workbench.startupEditor":"none"}'|Set-Content -LiteralPath "$user\User\settings.json" -Encoding UTF8
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'test-stc-editor.cjs') -Destination "$runner\run.cjs"
$argsList=$iso+@("--user-data-dir=$user","--extensions-dir=$ext","--extensionDevelopmentPath=$runner","--extensionTestsPath=$runner\run.cjs",'--disable-workspace-trust','--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry','--disable-gpu','--new-window',$test)
$app=Start-Process -FilePath (Join-Path $CodeRoot 'Code.exe') -ArgumentList ($argsList|ForEach-Object {'"'+$_+'"'}) -WindowStyle Hidden -PassThru
if(!$app.WaitForExit(90000)){throw 'Editor test timeout'}
Assert-AssistantTestProfile $user
Get-Content -LiteralPath "$base\editor.log" -Encoding UTF8
if($app.ExitCode){throw "Editor test failed: $base"}
