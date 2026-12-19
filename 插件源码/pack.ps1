param([string]$Name = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$meta = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (!$Name) { $Name = 'STC-Assistant-' + $meta.version + '.vsix' }
if ($Name -notmatch '^[a-zA-Z0-9._-]+\.vsix$') { throw 'Use a simple VSIX file name' }
$dest = Join-Path (Split-Path -Parent $PSScriptRoot) $Name
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.1.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="$($meta.name)" Version="$($meta.version)" Publisher="$($meta.publisher)" />
    <DisplayName>$([System.Security.SecurityElement]::Escape($meta.displayName))</DisplayName>
    <Description xml:space="preserve">$([System.Security.SecurityElement]::Escape($meta.description))</Description>
    <Tags>stc,stc8,stc32,mcs51,mcs251,embedded</Tags>
    <Categories>Other</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="$($meta.engines.vscode)" />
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
    foreach ($file in 'package.json','icon.png','extension.js','upgrade.js','display.js','task.js','messages.js','memory.js','overview.js','quick.js','intelligence.js','semantic.js','semantic-provider.js','cpp.js','messages-panel.js','stc-messages.svg','ports.js','serial.js','baud-rates.js','serial-panel.js','serial-worker.js','generator.js','generator-host.js','generator-panel.js','generator-view.html','peripherals.js','peripheral-base.js','oled-font.json','module-zip.js','tree-actions.js','group-actions.js','download-report.js','isp-state.js','system-ports.js','offline.js','resources.js','resource-panel.js','stc-source.js','link.js','swd.js','layout.js','debug.js','source-map.js','watch.js','export-map.cjs','acceleration.js','arithmetic.cjs','mdu16.cjs','Link1D.exe','Link1D.cpp','workflow.js','settings.js','settings-panel.js','flash.js','hardware.js','chips.json','formats.js','runtime.js','standard.js','download.schema.json','newisp.exe','newisp-source.zip','newisp-LICENSE.txt','compiler.js','toolchain.js','distribution.js','project.js','templates.js','management.js','management-panel.js','project-items.js','navigation.js','toolbar.js','toolbar-panel.js','stc-board.svg','language.js','language.json','stc.schema.json','stc.tmLanguage.json','README.md','LICENSE') {
        $to = if ($file -eq 'LICENSE') { 'LICENSE.txt' } else { $file }
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $PSScriptRoot $file), "extension/$to") | Out-Null
    }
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
} finally { $zip.Dispose() }
Get-Item -LiteralPath $dest
