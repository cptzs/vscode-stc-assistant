#requires -Version 7.2
# Install locally into an isolated VS Code profile. No probe access or user settings changes.
param(
    [Parameter(Mandatory)][string]$Packages,
    [Parameter(Mandatory)][string]$Project,
    [string]$CodeRoot=(Split-Path -Parent (Split-Path -Parent (Get-Command code.cmd).Source))
)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'test-isolation.ps1')
$env:ELECTRON_RUN_AS_NODE=$null
$env:VSCODE_PORTABLE=$null
$OutputEncoding=[Text.UTF8Encoding]::new()
$folder=Join-Path ([IO.Path]::GetTempPath()) ('mcu-cli-'+[guid]::NewGuid().ToString('N'))
$user=Join-Path $folder 'user'
$ext=Join-Path $folder 'extensions'
$runner=Join-Path $folder 'runner'
$null=[IO.Directory]::CreateDirectory($runner)
$isolation=New-AssistantTestProfile $folder
$projectRoot=(Resolve-Path -LiteralPath $Project).Path
foreach($id in 'mcu','stm','stc'){
    $package=@(Get-ChildItem -LiteralPath $Packages -Filter "$id-Assistant-*.vsix")
    if($package.Count -ne 1){throw "Expected one VSIX for $id"}
    & (Join-Path $CodeRoot 'bin\code.cmd') @isolation --user-data-dir $user --extensions-dir $ext --install-extension $package[0].FullName
    if($LASTEXITCODE){throw "Cannot install $id"}
}
'{"name":"cli-smoke","version":"0.0.1","publisher":"devtest","engines":{"vscode":"^1.106.0"}}' |
    Set-Content -LiteralPath "$runner\package.json" -Encoding utf8
@'
const v=require('vscode'),fs=require('node:fs'),path=require('node:path');
exports.run=async()=>{
  const ext=v.extensions.getExtension('lidranger.mcu-assistant');
  await ext.activate();
  if(!(await v.commands.getCommands()).includes('mcuAssistant.cli'))throw Error('CLI command missing');
  const file=path.join(path.dirname(__dirname),'user/User/globalStorage/lidranger.mcu-assistant/cli/cli.json');
  for(let i=0;i<100;i++){
    if(fs.existsSync(file)&&fs.existsSync(path.join(path.dirname(file),'bin/mcu.host')))return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('CLI registration timed out');
};
'@ | Set-Content -LiteralPath "$runner\run.cjs" -Encoding utf8
$arguments=@("--user-data-dir=$user","--extensions-dir=$ext","--extensionDevelopmentPath=$runner","--extensionTestsPath=$runner\run.cjs",'--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry','--disable-gpu','--new-window')
$app=Start-Process -FilePath (Join-Path $CodeRoot 'Code.exe') -ArgumentList (($isolation+$arguments) | ForEach-Object {'"'+$_+'"'}) -WindowStyle Hidden -PassThru
"Profile $folder"
if(!$app.WaitForExit(90000) -or $app.ExitCode){throw "VS Code CLI smoke test failed $folder"}
Assert-AssistantTestProfile $user
$mcu=Join-Path $user 'User\globalStorage\lidranger.mcu-assistant\cli\bin\mcu-assistant.exe'
$compat=Join-Path (Split-Path -Parent $mcu) 'mcu.exe'
if((Get-FileHash -LiteralPath $mcu).Hash -ne (Get-FileHash -LiteralPath $compat).Hash){throw 'CLI alias mismatch'}
function Invoke-AssistantCli([string[]]$Arguments){
    $raw=& $mcu --project $projectRoot --format json @Arguments
    if($LASTEXITCODE){throw $raw}
    $reply=$raw | ConvertFrom-Json
    if(!$reply.ok){throw $raw}
    $reply.data
}
$version=Invoke-AssistantCli -Arguments @('version')
$info=Invoke-AssistantCli -Arguments @('project','info')
if($info.platform -ne 'stm32'){throw 'Expected an STM32 smoke-test project'}
$src=Join-Path $projectRoot $info.main
$hash=(Get-FileHash -LiteralPath $src).Hash
$null=Invoke-AssistantCli -Arguments @('check','--file',$info.main)
$bad='void cli_bad(void){ int x = ; }' | & $mcu --project $projectRoot --format json check --file $info.main --input -
if($LASTEXITCODE -ne 5){throw "Syntax error did not fail $bad"}
$diagnostic=($bad | ConvertFrom-Json).error.details.diagnostics[0]
if($diagnostic.line -ne 1 -or $diagnostic.file -ne $info.main -or $diagnostic.severity -ne 'error'){throw $bad}
if(!(($bad | ConvertFrom-Json).error.message.Contains('1 | void cli_bad(void){ int x = ; }'))){throw "Stale stdin excerpt $bad"}
$check=Invoke-AssistantCli -Arguments @('check')
$result=Invoke-AssistantCli -Arguments @('build')
if(!$result.bytes -or $result.bytes -ne $check.bytes -or !$result.artifactId){throw 'Mismatched check and build'}
foreach($file in $result.files.elf,$result.files.hex,$result.files.bin){
    if(!(Test-Path -LiteralPath $file -PathType Leaf)){throw "Missing $file"}
}
if((Get-FileHash -LiteralPath $src).Hash -ne $hash){throw 'Input source changed'}
"PASS CLI $($version.version) $($info.part) syntax failure, check, build $($result.bytes) B"
