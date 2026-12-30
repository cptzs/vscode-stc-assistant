#requires -Version 7.2
# Use the launcher from tools/test-cli.ps1 with local toolchains in its isolated registry.
param(
    [Parameter(Mandatory)][string]$Launcher,
    [string[]]$Parts=@('STC8A8K64D4','STC32F12K54','STM32F103RCT6')
)
$ErrorActionPreference='Stop'
$base=Join-Path ([IO.Path]::GetTempPath()) ('mcu-project-build-'+[guid]::NewGuid().ToString('N'))
$null=[IO.Directory]::CreateDirectory($base)
function Invoke-ProjectCommand([string[]]$Arguments){
    $raw=& $Launcher --format json --project $dir @Arguments
    if($LASTEXITCODE){throw "$part $Arguments $raw"}
    ($raw|ConvertFrom-Json).data
}
function Apply-ProjectChange([string[]]$Arguments){
    $plan=Invoke-ProjectCommand $Arguments
    if(!$plan.planId -or $plan.applied){throw 'Bad preview'}
    $result=Invoke-ProjectCommand ($Arguments+@('--apply',$plan.planId))
    if(!$result.applied){throw 'Not applied'}
}
foreach($part in $Parts){
    $dir=Join-Path $base $part
    Apply-ProjectChange @('project','init','--part',$part)
    $native=& $Launcher --format json project import --source $dir
    if($LASTEXITCODE -or ($native|ConvertFrom-Json).data.dir -ne $dir){throw "Cannot reopen $native"}
    Apply-ProjectChange @('group','add','--name','驱动')
    Apply-ProjectChange @('module','new','--name','led','--group','驱动')
    $info=Invoke-ProjectCommand @('project','info')
    $files=(Invoke-ProjectCommand @('project','files')).files
    $header=$files|Where-Object {$_ -match '(^|/)led\.h$'}
    $main=Join-Path $dir ($files|Where-Object {$_ -match '(^|/)main\.c$'})
    $code=Get-Content -LiteralPath $main -Raw -Encoding utf8
    $code=$code -replace '(main\s*\([^)]*\)\s*\{)',('$1'+[Environment]::NewLine+'    led_Init();')
    if(!$code.Contains('led_Init();')){throw "No main $main"}
    $prefix='#include "led.h"'
    if($part.StartsWith('STM')){
        Apply-ProjectChange @('project','set','--key','defines','--value','DEMO=3')
        $prefix+=([Environment]::NewLine+'#if DEMO != 3'+[Environment]::NewLine+'#error DEMO'+[Environment]::NewLine+'#endif')
    }
    ($prefix+[Environment]::NewLine+$code)|Set-Content -LiteralPath $main -Encoding utf8
    Apply-ProjectChange @('file','rename','--file',$header,'--name','light.h')
    if(!(Get-Content -LiteralPath $main -Raw -Encoding utf8).Contains('"light.h"')){throw 'Include not updated'}
    if($info.platform -eq 'stm32'){
        Apply-ProjectChange @('project','set','--key','profile','--value','Release')
        Apply-ProjectChange @('project','set','--key','stack','--value','1536')
        if((Invoke-ProjectCommand @('project','config')).stack.size -ne 1536){throw 'Stack mismatch'}
    }else{
        Apply-ProjectChange @('project','set','--key','acceleration.integer','--value','false')
    }
    $null=Invoke-ProjectCommand @('check')
    $build=Invoke-ProjectCommand @('build')
    if(!$build.artifactId -or !$build.buildId){throw "Missing artifact $($build.historyIssue)"}
    $meta=Invoke-ProjectCommand @('artifact','info','--artifact',$build.buildId)
    if(!$meta.current){throw "Build not current $($meta.reason) $($meta.detail)"}
    $report=Invoke-ProjectCommand @('memory','report','--artifact',$build.artifactId)
    if(!$report.regions -or $null -ne $report.stack.peak){throw 'Missing regions or unexpected peak'}
    foreach($row in $build.memory){
        $stored=$report.regions|Where-Object key -eq $row.key
        if($stored.used -ne $row.used -or $stored.limit -ne $row.limit){throw "Region mismatch $($row.key)"}
    }
    $save=Join-Path $base "$part.hex"
    $null=Invoke-ProjectCommand @('artifact','export','--artifact',$build.buildId,'--out',$save,'--approval','EXPORT')
    if((Get-FileHash -LiteralPath $save).Hash -ne (Get-FileHash -LiteralPath $build.files.hex).Hash){throw 'Bad archive'}
    if($info.platform -eq 'stm32'){
        if($report.stack.reserved -ne 1536){throw ($report.stack|ConvertTo-Json)}
        Apply-ProjectChange @('stack','set','--bytes','2048')
    }else{
        Add-Content -LiteralPath $main -Encoding utf8 -Value '/* stale test */'
    }
    if((Invoke-ProjectCommand @('artifact','info')).current){throw 'Stale source still current'}
    $null=Invoke-ProjectCommand @('check')
    if((Invoke-ProjectCommand @('artifact','list')).total -ne 1){throw 'Check published artifact'}
    $second=Invoke-ProjectCommand @('build')
    $diff=Invoke-ProjectCommand @('artifact','compare','--artifact',$build.buildId,'--other',$second.buildId)
    if(!$diff.inputsChanged -or $diff.before.buildId -eq $diff.after.buildId){throw 'Input change not detected'}
    if($info.platform -eq 'stm32' -and ($diff.stack.reservedDelta -ne 512 -or ($diff.regions|Where-Object key -eq RAM).delta -ne 512)){throw ($diff|ConvertTo-Json -Depth 6)}
    if((Invoke-ProjectCommand @('artifact','info','--artifact','previous')).current){throw 'Historical artifact still current'}
    $stack=Invoke-ProjectCommand @('stack','get')
    "PASS $part build history, hashes, export, stale guard, memory, compare, stack $($stack.stack.kind) $($stack.stack.reserved)"
    "PASS $part project init, import, module, group, include rename, settings, check and build $($build.bytes) B"
}
