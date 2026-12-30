param()
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$spec = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'packages.json') -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
foreach ($kind in $spec.Keys) {
$prefix = if ($kind -eq 'stc') { '' } else { "$kind." }
$metaFile = Join-Path $PSScriptRoot ($prefix+'package.json')
$meta = Get-Content -LiteralPath $metaFile -Raw -Encoding UTF8 | ConvertFrom-Json
$Name = $kind.ToUpperInvariant() + '-Assistant-' + $meta.version + '.vsix'
if ($Name -notmatch '^[a-zA-Z0-9._-]+\.vsix$') { throw 'Use a simple VSIX file name' }
$dest = Join-Path (Split-Path -Parent $PSScriptRoot) $Name
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.1.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="$($meta.name)" Version="$($meta.version)" Publisher="$($meta.publisher)" />
    <DisplayName>$([System.Security.SecurityElement]::Escape($meta.displayName))</DisplayName>
    <Description xml:space="preserve">$([System.Security.SecurityElement]::Escape($meta.description))</Description>
    <Tags>$($meta.keywords -join ',')</Tags>
    <Categories>Other</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="$($meta.engines.vscode)" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="$($meta.extensionDependencies -join ',')" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true" />
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/icon.png</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
  </Assets>
</PackageManifest>
"@
$types = @'
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
  <Default Extension="cjs" ContentType="application/javascript"/>
  <Default Extension="js" ContentType="application/javascript"/>
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="md" ContentType="text/markdown"/>
  <Default Extension="txt" ContentType="text/plain"/>
  <Default Extension="exe" ContentType="application/octet-stream"/>
  <Default Extension="zip" ContentType="application/zip"/>
  <Default Extension="H" ContentType="text/plain"/>
  <Default Extension="cpp" ContentType="text/plain"/>
  <Default Extension="c" ContentType="text/plain"/>
  <Default Extension="cmake" ContentType="text/plain"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="svg" ContentType="image/svg+xml"/>
  <Default Extension="html" ContentType="text/html"/>
</Types>
'@
function Add-ArchiveText($Archive, $EntryName, $Value) {
    $stream = $Archive.CreateEntry($EntryName).Open()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes([string]$Value)
        $stream.Write($bytes, 0, $bytes.Length)
    } finally { $stream.Dispose() }
}
$zip = [IO.Compression.ZipFile]::Open($dest, [IO.Compression.ZipArchiveMode]::Create)
try {
    Add-ArchiveText $zip 'extension.vsixmanifest' $manifest
    Add-ArchiveText $zip '[Content_Types].xml' $types
    $shared = [ordered]@{'package.json'=$metaFile; 'README.md'=($prefix+'README.md'); 'LICENSE.txt'='LICENSE'; 'icon.png'='icon.png'}
    foreach ($entry in $shared.Keys) {
        $from = if ($entry -eq 'package.json') { $metaFile } else { Join-Path $PSScriptRoot $shared[$entry] }
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $from, "extension/$entry") | Out-Null
    }
    foreach ($file in $spec[$kind]) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $PSScriptRoot $file), "extension/$file") | Out-Null
    }
    if ($kind -eq 'stc') {
    $assets = Join-Path $PSScriptRoot 'offline'
    # Public and locally built VSIX files never redistribute vendor inputs.
    $names = @('include-manifest.json')
    foreach ($group in 'stdlib') {
        $metaName = $group + '-manifest.json'
        $names += $metaName
        $index = Get-Content -LiteralPath (Join-Path $assets $metaName) -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($entry in $index.files.PSObject.Properties) {
            if ($entry.Name -notmatch '^(?:(?:c51|c251|common)/)?[a-z0-9_.-]+$' -or $entry.Name.Contains('..')) { throw 'Invalid asset name' }
            $name = $group + '/' + $entry.Name
            if ((Get-FileHash -LiteralPath (Join-Path $assets $name) -Algorithm SHA256).Hash -ne $entry.Value) { throw $name }
            $names += $name
        }
    }
    foreach ($name in $names) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $assets $name), "extension/offline/$name") | Out-Null
    }
    }
} finally { $zip.Dispose() }
Get-Item -LiteralPath $dest

}
