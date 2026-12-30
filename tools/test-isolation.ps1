# Test instances need a separate shared-data directory even with --user-data-dir.
function New-AssistantTestProfile {
    param([Parameter(Mandatory)][string]$Directory)
    $base=[IO.Path]::GetFullPath($Directory)
    $shared=Join-Path $base 'test-shared'
    if(Test-Path -LiteralPath $shared){throw "Use a fresh test profile: $base"}
    $null=New-Item -ItemType Directory -Path $shared
    @("--shared-data-dir=$shared",'--use-inmemory-secretstorage',
      '--disable-extension=vscode.github-authentication','--disable-extension=vscode.microsoft-authentication',
      '--disable-extension=github.copilot-chat','--disable-extension=vscode.github')
}
function Assert-AssistantTestProfile {
    param([Parameter(Mandatory)][string]$UserData)
    $logs=Get-ChildItem -LiteralPath (Join-Path $UserData 'logs') -File -Recurse
    $main=@($logs | Where-Object Name -eq 'main.log')
    $auth=@($logs | Where-Object { $_.Directory.Name -in 'vscode.github-authentication','vscode.microsoft-authentication','github.copilot-chat' })
    $activated=$logs | Where-Object Name -eq 'exthost.log' | Select-String -Pattern '_doActivateExtension (vscode\.(github-authentication|microsoft-authentication)|github\.copilot-chat),'
    if(!$main.Count -or $auth.Count -or $activated){throw 'Test host isolation failed. Check authentication extension activation.'}
    foreach($file in $main) {
        $text=Get-Content -LiteralPath $file.FullName -Raw -Encoding utf8
        if($text -match '\.vscode-shared|safeStorage\.decryptString' -or $text -notmatch 'Creating shared storage database at '':memory:'''){
            throw 'Test host did not confirm in-memory shared storage.'
        }
    }
}
