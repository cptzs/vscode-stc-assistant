#requires -Version 7.2
[CmdletBinding()]
param(
    [string]$Assets,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '.build'),
    [switch]$Test
)
$ErrorActionPreference = 'Stop'
if ($Assets) { $assetsDir = (Resolve-Path -LiteralPath $Assets).Path }
$source = Join-Path $PSScriptRoot '插件源码'
$native = Join-Path $PSScriptRoot 'tools\newisp'
$meta = Get-Content -LiteralPath ($source+'\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$zip = 'STC251-CLI-0.93.zip'
$headers = Get-Content -LiteralPath ($source+'\offline\include-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
function Assert-Asset([string]$File,[string]$Digest) {
    if (!(Test-Path -LiteralPath $File -PathType Leaf)) { throw "Missing input $File" }
    if ((Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -ne $Digest) { throw "Unexpected SHA-256 for $File" }
}
function Invoke-Checked([string]$Program,[string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with $LASTEXITCODE" }
}
foreach ($tool in 'node.exe','cl.exe','cmake.exe','ctest.exe') {
    if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Missing $tool. Start an x64 Developer PowerShell." }
}
if ($env:VSCMD_ARG_TGT_ARCH -ne 'x64') { throw 'Use an x64 MSVC Developer PowerShell.' }
Invoke-Checked node.exe @((Join-Path $source '测试\架构边界.cjs'))
if ($Assets) {
    Assert-Asset ($assetsDir+'\'+$zip) '86c6bd233151f08d52d41dcbea51979743317c4b44366c7021e4ec8aa8b07a67'
    foreach ($file in $headers.files.Keys) {
        if ($file -eq 'version.txt') { continue }
        if ($file -notmatch '^[A-Z0-9]+\.H$') { throw 'Invalid header name' }
        Assert-Asset ($assetsDir+'\include\'+$file) $headers.files[$file]
    }
}
# A source snapshot has no Git index. Require the exact native source set
# recorded when the snapshot was made, even if extracted inside another repo.
$inventory = Join-Path $PSScriptRoot 'SOURCE.sha256'
if ((Test-Path -LiteralPath $inventory -PathType Leaf) -and !(Test-Path -LiteralPath (Join-Path $PSScriptRoot '.git'))) {
    $expected = @{}
    foreach ($line in Get-Content -LiteralPath $inventory -Encoding UTF8) {
        if ($line -cmatch '^([0-9a-f]{64})  (tools/newisp/.+)$') {
            $expected.Add($Matches[2],$Matches[1])
        }
    }
    if (!$expected.Count) { throw 'Missing newisp source checksums in SOURCE.sha256' }
    $tracked = @(foreach ($item in Get-ChildItem -LiteralPath $native -Recurse -File) {
        $name = [IO.Path]::GetRelativePath($PSScriptRoot,$item.FullName).Replace('\','/')
        if (!$expected.ContainsKey($name) -or $item.LinkType) { throw "Unexpected newisp file $name" }
        Assert-Asset $item.FullName $expected[$name]
        $name
    }) | Sort-Object
    if ($tracked.Count -ne $expected.Count) { throw 'Incomplete newisp source tree. Extract the original snapshot again.' }
} else {
    $tracked = @(& git.exe -C $PSScriptRoot -c core.quotepath=false ls-files -- tools/newisp)
    if ($LASTEXITCODE -or $tracked.Count -lt 1) { throw 'Use a Git clone or the full source snapshot with SOURCE.sha256.' }
}
$dest = [IO.Path]::GetFullPath($OutputDirectory)
if ($dest.StartsWith($source+'\',[StringComparison]::OrdinalIgnoreCase) -or $dest.StartsWith($native+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Choose an output folder outside the sources.' }
$run = Join-Path $dest ('stc-'+$meta.version+'-'+[guid]::NewGuid().ToString('N').Substring(0,8))
$stage = Join-Path $run '插件源码'
$bin = Join-Path $run 'native'
$null = [IO.Directory]::CreateDirectory($run)
foreach ($d in '插件源码','示例工程','运算示例','Link1D调试') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $d) -Destination (Join-Path $run $d) -Recurse
}
if ($Assets) {
    $inc = $stage+'\offline\include'
    $null = [IO.Directory]::CreateDirectory($inc)
    [IO.File]::WriteAllText($inc+'\version.txt',$headers.version,[Text.UTF8Encoding]::new($false))
    foreach ($file in $headers.files.Keys) {
        if ($file -ne 'version.txt') { Copy-Item -LiteralPath ($assetsDir+'\include\'+$file) -Destination $inc }
        Assert-Asset ($inc+'\'+$file) $headers.files[$file]
    }
    Copy-Item -LiteralPath ($assetsDir+'\'+$zip) -Destination ($stage+'\offline')
}
$generator = switch (($env:VisualStudioVersion -split '\.')[0]) {
    '18' { 'Visual Studio 18 2026' }
    '17' { 'Visual Studio 17 2022' }
    default { throw 'Use a Visual Studio 2022 or 2026 developer shell.' }
}
Invoke-Checked cmake.exe @('-S',$native,'-B',$bin,'-G',$generator,'-A','x64','-DNEWISP_BUILD_TESTS=ON','-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded')
Invoke-Checked cmake.exe @('--build',$bin,'--config','Release','--parallel','4')
if ($Test) { Invoke-Checked ctest.exe @('--test-dir',$bin,'-C','Release','--output-on-failure') }
Copy-Item -LiteralPath ($bin+'\Release\newisp.exe') -Destination $stage
Copy-Item -LiteralPath ($native+'\LICENSE') -Destination ($stage+'\newisp-LICENSE.txt')
$archive = [IO.Compression.ZipFile]::Open(($stage+'\newisp-source.zip'),[IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in $tracked) {
        if (!$file.StartsWith('tools/newisp/') -or $file.Contains('..')) { throw "Unexpected source path $file" }
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $PSScriptRoot $file),$file.Substring(6))
    }
} finally { $archive.Dispose() }
Push-Location -LiteralPath $bin
try {
    Invoke-Checked cl.exe @('/nologo','/utf-8','/std:c++17','/EHsc','/MT','/O2','/Fe:mcu.exe',($PSScriptRoot+'\tools\mcu-launcher.cpp'),'/link','/INCREMENTAL:NO')
    Copy-Item -LiteralPath ($bin+'\mcu.exe') -Destination $stage
    Invoke-Checked cl.exe @('/nologo','/utf-8','/std:c++17','/EHsc','/MT','/O2','/Fe:Link1D.exe',($stage+'\Link1D.cpp'),'/link','/INCREMENTAL:NO')
} finally { Pop-Location }
Copy-Item -LiteralPath ($bin+'\Link1D.exe') -Destination $stage
# Pin only the two binaries just built. Runtime validation stays enabled.
function Set-HelperDigest([string]$Js,[string]$Constant,[string]$Exe) {
    $file = Join-Path $stage $Js
    $hash = (Get-FileHash -LiteralPath (Join-Path $stage $Exe) -Algorithm SHA256).Hash.ToLowerInvariant()
    $body = [IO.File]::ReadAllText($file)
    $pattern = "const $Constant='[a-f0-9]{64}';"
    if ([regex]::Matches($body,$pattern).Count -ne 1) { throw "Unexpected digest declaration in $Js" }
    [IO.File]::WriteAllText($file,($body -creplace $pattern,"const $Constant='$hash';"),[Text.UTF8Encoding]::new($false))
}
Set-HelperDigest 'flash.js' 'checksum' 'newisp.exe'
Set-HelperDigest 'link.js' 'expected' 'Link1D.exe'
if ($Test) {
    Push-Location -LiteralPath $bin
    try {
        Invoke-Checked cl.exe @('/nologo','/utf-8','/std:c++17','/EHsc','/MT','/O2','/Fe:reset-peer.exe',('/I'+$native+'\include'),($PSScriptRoot+'\tools\test-reset-bridge.cpp'))
        Invoke-Checked node.exe @(($PSScriptRoot+'\tools\test-reset-bridge.cjs'),$stage,($bin+'\reset-peer.exe'))
    } finally { Pop-Location }
}
Invoke-Checked node.exe @($stage+'\测试\官方资源.cjs')
if ($Assets) { Invoke-Checked node.exe @($stage+'\测试\离线部署.cjs') }
if ($Test) {
    $generatorArgs = @($stage+'\测试\代码生成.cjs')
    if (!$Assets) { $generatorArgs += '--no-vendor' }
    Invoke-Checked node.exe $generatorArgs
}
if ($Test -and $Assets) {
    Invoke-Checked node.exe @(($stage+'\测试\硬件加速.cjs'),'--bundled')
    foreach ($suite in '离线标准库','空白工程','源码调试','停止任务','SPI与ADC生成编译','实时诊断','语义高亮') {
        Invoke-Checked node.exe @(($stage+'\测试\'+$suite+'.cjs'))
    }
    Invoke-Checked node.exe @(($stage+'\测试\定长整数.cjs'),'--compile')
}
$packages = @(& ($stage+'\pack.ps1'))
if ($packages.Count -ne 3) { throw 'Expected three VSIX components' }
foreach ($package in $packages) {
    & (Join-Path $PSScriptRoot 'tools\check-release.ps1') -Vsix $package.FullName
    $package
}
