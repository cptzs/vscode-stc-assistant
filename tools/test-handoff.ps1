param([Parameter(Mandatory)][string]$PackageDir,[Parameter(Mandatory)][string]$CodeExe)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'test-isolation.ps1')
$testRoot=Join-Path ([io.path]::GetTempPath()) ('mcu-handoff-'+[guid]::NewGuid().ToString('N'))
$isolation=New-AssistantTestProfile $testRoot
$testRoot
$user="$testRoot\user";$extensions="$testRoot\empty"
$homeCli=Join-Path $env:LOCALAPPDATA 'MCU-Assistant\cli.json'
function Get-RegistrationHash {
    if(Test-Path -LiteralPath $homeCli){(Get-FileHash -LiteralPath $homeCli).Hash}
}
$before=Get-RegistrationHash
$launcher=Join-Path (Split-Path -LiteralPath $CodeExe) 'bin\code.cmd'
$catalog=& $launcher @isolation --user-data-dir $user --extensions-dir $extensions --list-extensions
if($LASTEXITCODE -or ($catalog -match 'lidranger\.')){throw 'Expected a clean extension directory'}
foreach($key in 'mcu','stm','stc'){
    $a=@(Get-ChildItem -LiteralPath $PackageDir -Filter "$key-Assistant-*.vsix")
    if($a.Count -ne 1){throw 'Expected one VSIX per component'}
    [IO.Compression.ZipFile]::ExtractToDirectory($a[0].FullName,"$testRoot\$key")
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'test-handoff.cjs') -Destination "$testRoot\test.cjs"
$workspace=Join-Path $testRoot 'work'
$null=New-Item -ItemType Directory -Path $workspace
$a=@("--user-data-dir=$user","--extensions-dir=$extensions","--extensionDevelopmentPath=$testRoot\mcu\extension","--extensionDevelopmentPath=$testRoot\stm\extension","--extensionDevelopmentPath=$testRoot\stc\extension","--extensionTestsPath=$testRoot\test.cjs",'--disable-workspace-trust','--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry','--disable-gpu','--new-window',$workspace)
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'test-debug-fixture.cjs') -Destination "$testRoot\fixture.cjs"
function Invoke-DebugWindow($ReturnMessage) {
    $pipe=[IO.Pipes.NamedPipeServerStream]::new((Split-Path -Leaf $testRoot),[IO.Pipes.PipeDirection]::InOut,1,[IO.Pipes.PipeTransmissionMode]::Byte,[IO.Pipes.PipeOptions]::Asynchronous)
    $status=if ($ReturnMessage) {"$testRoot\return.txt"}else{"$testRoot\status.txt"}
    try {
        $connected=$pipe.WaitForConnectionAsync()
        $app=Start-Process -FilePath $CodeExe -ArgumentList (($isolation+$a) |ForEach-Object {'"'+$_+'"'}) -WindowStyle Hidden -PassThru
        $clock=[Diagnostics.Stopwatch]::StartNew()
        while(!$connected.IsCompleted -and !$app.HasExited -and $clock.Elapsed.TotalSeconds -lt 35){Start-Sleep -Milliseconds 100}
        if($connected.IsCompletedSuccessfully){
            if($ReturnMessage){
                $writer=[io.StreamWriter]::new($pipe,[Text.UTF8Encoding]::new($false))
                $writer.WriteLine(($ReturnMessage|ConvertTo-Json -Compress));$writer.Flush()
            }else{
                $line=[io.StreamReader]::new($pipe).ReadLineAsync()
                if(!$line.Wait(30000)){throw 'No response from editor'}
                if($line.Result){$result=$line.Result|ConvertFrom-Json}
            }
        }
        if(!$app.WaitForExit(40000)){throw "Timeout $testRoot"}
        Assert-AssistantTestProfile $user
        if($before -ne (Get-RegistrationHash)){throw 'Daily CLI registration changed'}
        $state=Get-Content -LiteralPath $status -Raw -Encoding utf8
        if($app.ExitCode -or $state -ne 'PASS'){throw "Isolated window failed $state"}
        if(!$ReturnMessage){return $result}
    }finally{$pipe.Dispose()}
}
$session=Invoke-DebugWindow
if(!$session.session -or !$session.hostPid){throw 'Missing session'}
$dir=Join-Path $workspace '测试工程'
$reg=Get-Content -LiteralPath "$user\User\globalStorage\lidranger.mcu-assistant\cli\cli.json" -Raw -Encoding utf8|ConvertFrom-Json
if(!$reg.exe.StartsWith($user+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Invalid CLI path'}
function Invoke-DebugCli([string[]]$Arguments){
    $r=& $reg.exe --format json --project $dir @Arguments --session $session.session |ConvertFrom-Json
    if($LASTEXITCODE -or !$r.ok){throw $r.error.message}
    return $r.data
}
$old=Get-Process -Id $session.editor -ErrorAction SilentlyContinue
if($old -and !$old.WaitForExit(8000)){throw 'Original extension host still running'}
$target=Invoke-DebugCli @('debug','status')
if($target.owner -ne 'cli' -or $target.hostPid -ne $session.hostPid -or $target.stopId -ne $session.stopId){throw 'Session changed'}
$resources=Invoke-DebugCli @('debug','resources')
if($resources.points.Count -ne 1 -or $resources.monitors.Count -ne 1){throw 'Lost hardware points'}
$step=Invoke-DebugCli @('debug','step','--kind','into','--stop',$target.stopId)
if($step.frame.line -ne 2 -or $step.values[0].value -ne '2'){throw 'Step failed'}
"PASS editor exited, host $($session.hostPid) retained points, monitor, CLI step"
$give=Invoke-DebugCli @('debug','offer','--approval','HANDOFF','--stop',$step.stopId)
Invoke-DebugWindow @{ticket=$give.ticket;observationId=$session.observationId;hostPid=$session.hostPid;editor=$session.editor}
$hostProcess=Get-Process -Id $session.hostPid -ErrorAction SilentlyContinue
if($hostProcess -and !$hostProcess.WaitForExit(10000)){throw 'Detached mock host leaked'}
'PASS new VS Code process reattached to same target, clean close, isolated profiles'
