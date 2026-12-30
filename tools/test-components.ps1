#requires -Version 7.2
# Run with pwsh -File. Uses fresh temporary profiles and local toolchains, never writes a board.
param(
 [Parameter(Mandatory)][string]$Packages,
 [string]$CodeRoot=(Split-Path -Parent (Split-Path -Parent (Get-Command code.cmd).Source)),
 [string]$StcResources=(Join-Path $env:APPDATA 'Code\User\globalStorage\lidranger.stc-assistant')
)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'test-isolation.ps1')
$testHome=Join-Path ([IO.Path]::GetTempPath()) ('mcu-smoke-'+[guid]::NewGuid().ToString('N'))
$dist=(Resolve-Path -LiteralPath $Packages).Path
$cli=Join-Path $CodeRoot 'bin\code.cmd'
$code=Join-Path $CodeRoot 'Code.exe'
$cases='core','stc','stm','stc-stm'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)

$env:VSCODE_PORTABLE=$null
$env:ELECTRON_RUN_AS_NODE=$null
$null=[IO.Directory]::CreateDirectory($testHome)
$src=Join-Path $testHome 'stm32'
if (!(Test-Path -LiteralPath $src)) {
 $null=[IO.Directory]::CreateDirectory($src)
 node -e "require('./插件源码/stm32-project').create(process.argv[1],'cmsis',undefined,'STM32F103C8T6')" "$src"
 Copy-Item -LiteralPath '.\示例工程\STC8A8K64D4' -Destination (Join-Path $testHome 'stc') -Recurse
}
foreach($case in $cases) {
 $dir=Join-Path $testHome ($case+'-'+[guid]::NewGuid().ToString('N').Substring(0,6))
 $run=Join-Path $dir 'runner';$null=[IO.Directory]::CreateDirectory($run)
 $user=Join-Path $dir 'user';$ext=Join-Path $dir 'ext'
 $isolation=New-AssistantTestProfile $dir
 $names=@($case.Split('-') | Where-Object { $_ -ne 'core' })
 "case $dir"
 ConvertTo-Json -InputObject $names | Set-Content -LiteralPath "$dir\case.json" -Encoding utf8
 '{"name":"assistant-smoke","version":"0.0.1","publisher":"devtest","engines":{"vscode":"^1.106.0"}}'|Set-Content -LiteralPath "$run\package.json" -Encoding utf8
 '{"folders":[{"path":"../stc"},{"path":"../stm32"}],"settings":{"extensions.autoUpdate":false,"extensions.autoCheckUpdates":false,"telemetry.telemetryLevel":"off","workbench.startupEditor":"none"}}' | Set-Content -LiteralPath "$dir\mixed.code-workspace" -Encoding utf8
@'
const v=require('vscode'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
exports.run=async()=>{
 const caseDir=path.dirname(__dirname),log=s=>fs.appendFileSync(path.join(caseDir,'smoke.log'),s+'\n');
 try{
 const names=JSON.parse(fs.readFileSync(path.join(caseDir,'case.json'),'utf8'));
 const ext=k=>v.extensions.getExtension('lidranger.'+k+'-assistant');
 const shell=await ext('mcu').activate();assert.equal(shell.api,2);
 for(const id of ['stc','stm']){
   assert.equal(!!ext(id),names.includes(id),id);
   if(ext(id)){await ext(id).activate();log('activated '+id)}
 }
 await shell.scan();
 const commands=await v.commands.getCommands(true);
 // VS Code registers extensions view actions after its first startup phase.
 for(let i=0;i<60;i++){
   if((await v.commands.getCommands(false)).includes('workbench.extensions.action.installVSIX'))break;
   await new Promise(r=>setTimeout(r,150));
 }
 assert((await v.commands.getCommands(false)).includes('workbench.extensions.action.installVSIX'),'VSIX installation command');
 for(const name of ['mcuAssistant.build','mcuAssistant.serialMonitor','mcuAssistant.components','mcuAssistant.debug'])assert(commands.includes(name),name);
 assert.equal(commands.includes('stmAssistant.probe'),names.includes('stm'));
 assert.equal(commands.includes('stcAssistant.resources'),names.includes('stc'));
 for(const old of ['stcClass.build','stcAssistant.build','stcAssistant.linkDebug','stcAssistant.stm32Probe','stcAssistant.serialMonitor'])
   assert(!commands.includes(old),'unexpected old command '+old);
 assert.equal(shell.restoreLegacy,undefined);
 assert.equal(typeof shell.environment,'function');
 await v.commands.executeCommand('mcuAssistant.components');
 for(let i=0;i<40&&!v.window.tabGroups.all.flatMap(g=>g.tabs).some(t=>t.label==='开发环境管理中心');i++)
   await new Promise(r=>setTimeout(r,100));
 assert(v.window.tabGroups.all.flatMap(g=>g.tabs).some(t=>t.label==='开发环境管理中心'),'environment panel');
 log('commands and development center OK');
 for(const f of v.workspace.workspaceFolders||[]){
   const dir=f.uri.fsPath;
   const expected=names.includes(f.name.startsWith('stm')?'stm':f.name);
   const uri=v.Uri.file(path.join(dir,f.name==='stm32'?'Core/Src/main.c':'src/main.c'));
   assert.equal(shell.locate(uri),expected?dir:undefined,dir);
   if(!expected)continue;
   await v.window.showTextDocument(uri);
   await shell.active(true);assert.equal(shell.toolbar.current(),dir);
   log('route '+f.name);
   if(f.name==='stc'){
      const result=await v.commands.executeCommand('mcuAssistant.build',uri);
      assert.equal(result?.target,'STC8A8K64D4');log('built STC '+result.bytes);
   }
   if(f.name==='stm32'){
      const result=await v.commands.executeCommand('mcuAssistant.build',uri);
      assert.equal(result?.target,'STM32F103C8T6');log('built '+result.bytes);
      await v.commands.executeCommand('mcuAssistant.manage',uri);
      for(let i=0;i<30&&!v.window.tabGroups.all.some(g=>g.activeTab?.label==='STM32 · 工程管理');i++)await new Promise(r=>setTimeout(r,100));
      assert(v.window.tabGroups.all.some(g=>g.activeTab?.label==='STM32 · 工程管理'),'STM32 project manager');
      log('STM32 manager OK');
      const cfg=v.workspace.getConfiguration('stmAssistant');
      await cfg.update('openocd',path.join(caseDir,'missing','openocd.exe'),v.ConfigurationTarget.Global);
      // No hardware operation. Check the missing-tool redirect before even enumerating a probe.
      await v.commands.executeCommand('stmAssistant.probe',uri);
      assert(v.window.tabGroups.all.some(g=>g.activeTab?.label==='开发环境管理中心'),'missing OpenOCD redirect');
      await cfg.update('openocd',undefined,v.ConfigurationTarget.Global);
      log('missing OpenOCD redirect OK');
   }
 }
 if(names.includes('stm'))await v.commands.executeCommand('stmAssistant.resources');
 await v.commands.executeCommand('mcuAssistant.toolbar.focus');
 await v.commands.executeCommand('mcuAssistant.log');
 await v.commands.executeCommand('mcuAssistant.serialMonitor');
 await new Promise(r=>setTimeout(r,500));
 log('PASS');
 }catch(e){log(e.stack);throw e;}
};
'@ | Set-Content -LiteralPath "$run\run.cjs" -Encoding utf8
 foreach($id in (@('mcu')+$names)){
   $file=@(Get-ChildItem -LiteralPath $dist -Filter "$id-Assistant-*.vsix")
   if ($file.Count -ne 1) { throw "Expected exactly one $id VSIX" }
   & .\tools\check-release.ps1 -Vsix $file[0].FullName
   & $cli @isolation --user-data-dir $user --extensions-dir $ext --install-extension $file[0].FullName
   if($LASTEXITCODE){throw "installation $id"}
 }
 if ($names -contains 'stc'){
   $store=Join-Path $user 'User\globalStorage\lidranger.stc-assistant'
   $null=[IO.Directory]::CreateDirectory($store)
   foreach($component in 'include','toolchains'){
      Copy-Item -LiteralPath "$StcResources\$component" -Destination $store -Recurse
   }
 }
 $a=@("--user-data-dir=$user","--extensions-dir=$ext","--extensionDevelopmentPath=$run","--extensionTestsPath=$run\run.cjs",'--disable-workspace-trust','--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry','--disable-gpu','--new-window',"$dir\mixed.code-workspace")
 $app=Start-Process -FilePath $code -ArgumentList (($isolation+$a) |ForEach-Object {'"'+$_+'"'}) -WindowStyle Hidden -PassThru
 if (!$app.WaitForExit(90000)) { throw "Timeout $dir" }
 Assert-AssistantTestProfile $user
 $result=Get-Content -LiteralPath "$dir\smoke.log" -Encoding UTF8
 $result
 if ($app.ExitCode -or @($result)[-1] -cne 'PASS') { throw "Smoke test failed $dir" }
}
