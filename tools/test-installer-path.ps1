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
