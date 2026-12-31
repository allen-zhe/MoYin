param([string]$UiExe)

# Guards the path validation used by the native installer window. It runs on
# Windows PowerShell 5.1 so the .NET Framework UI assembly can be loaded.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

if (-not $UiExe) {
  $UiExe = Join-Path (Split-Path -Parent $PSScriptRoot) 'build\MoPrint.InstallerUI.exe'
}
$UiExe = (Resolve-Path -LiteralPath $UiExe).Path

$asm = [Reflection.Assembly]::LoadFrom($UiExe)
$type = $asm.GetType('MoPrintInstaller.InstallerForm')
$modeType = $asm.GetType('MoPrintInstaller.InstallMode')
$obj = [System.Runtime.Serialization.FormatterServices]::GetUninitializedObject($type)
$flags = [Reflection.BindingFlags]'NonPublic,Instance'
$modeField = $type.GetField('_mode', $flags)
$pathField = $type.GetField('_installPath', $flags)
$method = $type.GetMethod('ValidateInstallPath', $flags)

function Test-PathRule([string]$path, [string]$mode, [bool]$expected) {
  $modeField.SetValue($obj, [Enum]::Parse($modeType, $mode))
  $pathField.SetValue($obj, $path)
  $invokeArgs = New-Object object[] 1
  $invokeArgs[0] = $null
  $ok = [bool]$method.Invoke($obj, $invokeArgs)
  $message = [string]$invokeArgs[0]
  $normalized = [string]$pathField.GetValue($obj)
  Write-Host ("{0} [{1}] => {2} | {3} | normalized={4}" -f $path, $mode, $ok, $message, $normalized)
  if ($ok -ne $expected) { throw "unexpected result for $path" }
}

Test-PathRule 'D:\moprint' 'CurrentUser' $true
Test-PathRule 'D:\moprint' 'AllUsers' $true
Test-PathRule 'D:\moprint\' 'CurrentUser' $true
Test-PathRule 'D:\' 'CurrentUser' $false
Test-PathRule 'D:\moprint:bad' 'CurrentUser' $false
Test-PathRule 'C:\Program Files\moprint' 'CurrentUser' $false
Test-PathRule 'C:\Program Files\moprint' 'AllUsers' $true
Test-PathRule 'C:\Windows\moprint' 'CurrentUser' $false

Write-Host 'All installer path checks passed.'

# Exercise the same state updates the installer runs after Process.Start.
$running = $type.GetMethod('ShowRunningStatus', $flags)
function Test-InstallerProgress([long]$total,[long]$bytes,[bool]$uninstall,[bool]$moving,[double]$fraction) {
  $type.GetField('_progressTotal',$flags).SetValue($obj,$total)
  $type.GetField('_statusText',$flags).SetValue($obj,'pending')
  $running.Invoke($obj,@($uninstall,$bytes))
  $message = $type.GetField('_statusText',$flags).GetValue($obj)
  if (!$message -or $message -eq 'pending') { throw 'Stale authorization text' }
  if ($type.GetField('_progressIndeterminate',$flags).GetValue($obj) -ne $moving) { throw 'Wrong progress mode' }
  if (!$moving -and $type.GetField('_progress',$flags).GetValue($obj) -ne $fraction) { throw 'Wrong percentage' }
  Write-Host $message
}
Test-InstallerProgress 0 -1 $false $true 0
Test-InstallerProgress 100 -1 $false $true 0
Test-InstallerProgress 100 0 $false $true 0
Test-InstallerProgress 100 40 $false $false 0.4
Test-InstallerProgress 100 112 $false $false 0.97
Test-InstallerProgress 0 -1 $true $true 0
Test-InstallerProgress 100 60 $true $false 0.4
