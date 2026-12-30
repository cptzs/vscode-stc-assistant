# Guard the checked-in VS Code launchers even on machines without VS Code.
$ErrorActionPreference='Stop'
$helper=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'test-isolation.ps1') -Raw -Encoding utf8
foreach($required in '--shared-data-dir=','--use-inmemory-secretstorage','--disable-extension=vscode.github-authentication','--disable-extension=vscode.microsoft-authentication','--disable-extension=github.copilot-chat'){
    if(!$helper.Contains($required)){throw "Missing VS Code isolation option: $required"}
}
foreach($script in Get-ChildItem -LiteralPath $PSScriptRoot -File -Filter '*.ps1'){
    if($script.Name -in 'test-isolation.ps1','verify-test-isolation.ps1'){continue}
    $source=Get-Content -LiteralPath $script.FullName -Raw -Encoding utf8
    if($source -notmatch '--user-data-dir|--extensionDevelopmentPath|--extensionTestsPath'){continue}
    foreach($required in 'New-AssistantTestProfile','--extensionTestsPath=','--extensions-dir=','--user-data-dir=','Assert-AssistantTestProfile'){
        if(!$source.Contains($required)){throw "Unsafe VS Code test launcher $($script.Name) missing $required"}
    }
    if($source -notmatch '\$(\w+)\s*=\s*New-AssistantTestProfile\s+'){throw "Missing profile assignment in $script"}
    $flag=$Matches[1]
    if(!$source.Contains('@'+$flag+' --user-data-dir') -or !$source.Contains('$'+$flag+'+')){
        throw "Test isolation options not passed to both installer and host in $script"
    }
}
'PASS VS Code test profiles and shared storage guards'
