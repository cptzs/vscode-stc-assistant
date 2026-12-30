#requires -Version 7.2
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Vsix)
$ErrorActionPreference = 'Stop'
$source = Join-Path (Split-Path -Parent $PSScriptRoot) '插件源码'
$pkg = Get-Content -LiteralPath (Join-Path $source 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$file = (Resolve-Path -LiteralPath $Vsix).Path
$z = [IO.Compression.ZipFile]::OpenRead($file)
try {
    $paths = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($entry in $z.Entries) {
        $name = $entry.FullName
        if (!$paths.Add($name) -or $name -match '(^/|\\|\.\.|:)' -or
            $name -match '(^|/)(STC251-CLI.*|build_(project|hex|lib)\.mjs|STC32G\.H|STC32G144K246\.H|STC8A8K64D4\.H)$' -or
            ($name -match '^extension/offline/' -and $name -notmatch '^extension/offline/(?:include-manifest\.json|stdlib-manifest\.json|stdlib/[\w./-]+)$') -or
            ($name -match '\.(zip|exe|dll|vsix)$' -and $name -notin 'extension/mcu.exe','extension/newisp-source.zip','extension/newisp.exe','extension/Link1D.exe')) {
            throw "Unexpected release entry  $name"
        }
    }
    $reader = [IO.StreamReader]::new($z.GetEntry('extension/package.json').Open())
    try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
    $spec = Get-Content -LiteralPath (Join-Path $source 'packages.json') -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
    $kind = $manifest.name -creplace '-assistant$',''
    if (!$spec.Contains($kind)) { throw 'Unknown component' }
    $prefix = if ($kind -eq 'stc') { '' } else { "$kind." }
    $original = Get-Content -LiteralPath (Join-Path $source ($prefix+'package.json')) -Raw -Encoding UTF8 | ConvertFrom-Json
    $deps = if ($kind -eq 'mcu') { '' } else { 'lidranger.mcu-assistant' }
    $requiredFiles = @('package.json','README.md','LICENSE.txt','icon.png') + $spec[$kind]
    if ($kind -eq 'stc') { $requiredFiles += 'offline/include-manifest.json','offline/stdlib-manifest.json' }
    foreach ($name in $paths) {
        if ($name.StartsWith('extension/') -and $name.Substring(10) -notin $requiredFiles -and
            !($kind -eq 'stc' -and $name.StartsWith('extension/offline/stdlib/'))) { throw "Wrong component entry $name" }
    }
    foreach ($required in $requiredFiles) {
        if ($z.GetEntry("extension/$required").Length -lt 1) { throw "Missing release entry  $required" }
    }
    function Read-Entry([string]$Name) {
        $reader = [IO.StreamReader]::new($z.GetEntry($Name).Open())
        try { $reader.ReadToEnd() } finally { $reader.Dispose() }
    }
    $meta = Read-Entry 'extension/package.json' | ConvertFrom-Json
    $guide = Read-Entry 'extension/README.md'
    $expectedGuide = Get-Content -LiteralPath (Join-Path $source ($prefix+'README.md')) -Raw -Encoding UTF8
    if (($guide -replace "`r`n","`n") -cne ($expectedGuide -replace "`r`n","`n")) { throw "Wrong packaged README for $kind" }
    [xml]$xml = Read-Entry 'extension.vsixmanifest'
    if ($meta.publisher -cne 'lidranger' -or $meta.name -cne $original.name -or
        $xml.PackageManifest.Metadata.Identity.Publisher -cne $meta.publisher -or $xml.PackageManifest.Metadata.Identity.Id -cne $meta.name -or
        $meta.displayName -cne $original.displayName -or $meta.version -cne $pkg.version -or
        ($meta.extensionDependencies -join ',') -cne $deps -or $meta.publisher -cne $pkg.publisher -or
        $xml.PackageManifest.Metadata.Identity.Version -cne $meta.version -or
        $xml.PackageManifest.Metadata.DisplayName -cne $meta.displayName) { throw 'VSIX metadata mismatch' }
    $xmlDeps = @($xml.PackageManifest.Metadata.Properties.Property | Where-Object Id -eq 'Microsoft.VisualStudio.Code.ExtensionDependencies')
    if ($xmlDeps.Count -ne 1 -or $xmlDeps[0].Value -cne $deps) { throw 'VSIX dependency mismatch' }
    if ($kind -ne 'stc') { Write-Host "PASS $kind VSIX $($meta.version)"; return }
    foreach ($exe in 'newisp.exe','Link1D.exe') {
        $stream = $z.GetEntry("extension/$exe").Open()
        try { $digest = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)).ToLowerInvariant() }
        finally { $stream.Dispose() }
        $script = if ($exe -eq 'newisp.exe') { 'flash.js' } else { 'link.js' }
        if (!(Read-Entry "extension/$script").Contains($digest)) { throw "Unmatched executable hash  $exe" }
    }
    Write-Host "PASS public VSIX $($meta.version)  $($paths.Count) entries  no bundled STC CLI or register headers"
} finally { $z.Dispose() }
