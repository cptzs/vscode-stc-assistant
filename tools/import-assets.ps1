#requires -Version 7.2
<#
.SYNOPSIS
校验并准备 STC助手的离线构建资源。只读取本机文件，不运行或解压输入的程序。
.EXAMPLE
.\tools\import-assets.ps1 -CompilerZip 'D:\STC\STC251-CLI-0.93.zip' -HeaderDirectory 'D:\STC\include'
.EXAMPLE
.\tools\import-assets.ps1 -Vsix 'D:\STC\STC-Assistant-2.15.4.vsix' -Destination 'D:\STC-Assets'
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, ParameterSetName='Files')][string]$CompilerZip,
    [Parameter(Mandatory, ParameterSetName='Files')][string]$HeaderDirectory,
    [Parameter(Mandatory, ParameterSetName='Package')][string]$Vsix,
    [string]$Destination = (Join-Path (Split-Path -Parent $PSScriptRoot) 'assets')
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$dest = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
$archiveName = 'STC251-CLI-0.93.zip'
$manifest = Join-Path $repo '插件源码\offline\include-manifest.json'
if ((Get-FileHash -LiteralPath $manifest).Hash -ne '127b828098e3080a1bf7a73f7331b5edfab22354cdaf110b9c184630a8372575') {
    throw '头文件清单校验失败，请使用同一版本的完整仓库。'
}
$headers = (Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable).files
$expected = [ordered]@{ $archiveName = '86c6bd233151f08d52d41dcbea51979743317c4b44366c7021e4ec8aa8b07a67' }
foreach ($header in 'STC8A8K64D4.H','STC32G.H','STC32G144K246.H') {
    $expected["include/$header"] = $headers[$header]
}

function Get-Digest([byte[]]$Data) {
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Data))
}
function Read-Bounded([IO.Stream]$Stream, [long]$Length, [int]$Limit) {
    try {
        if ($Length -le 0 -or $Length -gt $Limit) { throw '文件大小异常。' }
        $data = [byte[]]::new($Length)
        $pos = 0
        while ($pos -lt $Length) {
            $count = $Stream.Read($data, $pos, $Length - $pos)
            if ($count -eq 0) { throw '文件不完整。' }
            $pos += $count
        }
        if ($Stream.ReadByte() -ne -1) { throw '文件长度不符。' }
        return ,$data
    } finally { $Stream.Dispose() }
}
function Resolve-Header([byte[]]$Data, [string]$Digest) {
    # 仅尝试修复经剪贴板转存引入的编码标记、换行与末尾空行。
    $utf8 = [Text.UTF8Encoding]::new($false, $true)
    $text = $utf8.GetString($Data).TrimStart([char]0xfeff)
    $body = $text.Replace("`r`n", "`n").TrimEnd([char]10)
    foreach ($lines in 0,1,2) {
        $candidate = $utf8.GetBytes($body + ("`n" * $lines))
        if ((Get-Digest $candidate) -eq $Digest) { return ,$candidate }
    }
    throw '头文件 SHA-256 不符，请检查型号、版本、UTF-8 编码和内容是否完整。'
}

# 先读取和校验全部内容。只从 VSIX 读取四个固定条目，绝不使用压缩包中的路径作为写入路径。
$files = [ordered]@{}
$zip = $null
try {
    if ($PSCmdlet.ParameterSetName -eq 'Package') {
        $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Vsix).Path)
    }
    foreach ($name in $expected.Keys) {
        $isCompiler = $name -eq $archiveName
        $limit = if ($isCompiler) { 8MB } else { 512KB }
        try {
            if ($null -ne $zip) {
                $entries = @($zip.Entries | Where-Object { $_.FullName -ceq "extension/offline/$name" })
                if ($entries.Count -ne 1) { throw 'VSIX 缺少此资源或包含同名条目。' }
                $data = Read-Bounded $entries[0].Open() $entries[0].Length $limit
            } else {
                $sourceFile = if ($isCompiler) { $CompilerZip } else { Join-Path $HeaderDirectory ([IO.Path]::GetFileName($name)) }
                $stream = [IO.File]::OpenRead((Resolve-Path -LiteralPath $sourceFile).Path)
                $data = Read-Bounded $stream $stream.Length $limit
            }
            if ((Get-Digest $data) -ne $expected[$name]) {
                if ($isCompiler) { throw '编译器 SHA-256 不符，请使用 0.93 原始 ZIP，不要解压后重新打包。' }
                $data = Resolve-Header $data $expected[$name]
                Write-Host "已还原头文件换行或 UTF-8 标记  $name"
            }
            $files[$name] = $data
            Write-Host "SHA-256 通过  $name"
        } catch { throw "$name  $($_.Exception.Message)" }
    }
} finally { if ($null -ne $zip) { $zip.Dispose() } }

foreach ($folder in $dest,(Join-Path $dest 'include')) {
    $dir = [IO.DirectoryInfo]::new($folder)
    if ($null -ne $dir.LinkTarget -or [IO.File]::Exists($folder)) { throw "目标不是普通目录  $folder" }
}
$pending = @()
foreach ($name in $files.Keys) {
    $path = Join-Path $dest $name
    $item = [IO.FileInfo]::new($path)
    if ($null -ne $item.LinkTarget -or [IO.Directory]::Exists($path)) { throw "目标不是普通文件  $path" }
    if (!$item.Exists) { $pending += $name }
    elseif ((Get-FileHash -LiteralPath $path).Hash -ne $expected[$name]) {
        throw "目标已有不同内容，未覆盖。请另选 -Destination 目录  $path"
    }
}
$null = [IO.Directory]::CreateDirectory((Join-Path $dest 'include'))
foreach ($name in $pending) {
    $file = [IO.File]::Open((Join-Path $dest $name), [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
    try { $file.Write($files[$name], 0, $files[$name].Length) } finally { $file.Dispose() }
}
Write-Host "4 项资源已就绪，本次新增 $($pending.Count) 项。请在仓库根目录构建。"
Write-Host (".\build.ps1 -Assets '{0}' -Test" -f $dest.Replace("'", "''"))
