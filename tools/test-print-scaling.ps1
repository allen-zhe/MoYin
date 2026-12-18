$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$helper = Join-Path $PSScriptRoot '..\build\MoPrint.PrintJob.exe'
$assembly = [Reflection.Assembly]::LoadFile((Resolve-Path -LiteralPath $helper).Path)
$method = $assembly.GetType('PrintJob').GetMethod('ImageBounds', [Reflection.BindingFlags]'Static, NonPublic')
$area = [Drawing.RectangleF]::new(10,20,800,1000)
$source = [Drawing.Size]::new(1200,600)
foreach ($case in @(
    @{mode='fit'; x=10; y=320; w=800; h=400},
    @{mode='fill'; x=-590; y=20; w=2000; h=1000},
    @{mode='actual'; x=310; y=470; w=200; h=100}
)) {
    $rect = $method.Invoke($null, @($area, $source, $case.mode, [single]144))
    if ($rect.X -ne $case.x -or $rect.Y -ne $case.y -or $rect.Width -ne $case.w -or $rect.Height -ne $case.h) {
        throw "Incorrect scaling $($case.mode) $rect"
    }
}
Write-Output 'PrintJob aspect ratio, centering, crop and actual size passed.'
