$ErrorActionPreference = 'Stop'
$desktop = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $desktop
$icon = Join-Path $desktop 'build\icon.ico'
$appIcon = Join-Path $repo 'docs\assets\brand\icon-512.png'
$source = Join-Path $PSScriptRoot 'uninstaller-ui\Program.cs'
$out = Join-Path $desktop 'build\flowlight-uninstaller.exe'
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $fw 'csc.exe'
$refs = @(
  (Join-Path $fw 'WPF\PresentationFramework.dll'),
  (Join-Path $fw 'WPF\PresentationCore.dll'),
  (Join-Path $fw 'WPF\WindowsBase.dll'),
  (Join-Path $fw 'System.Xaml.dll'),
  (Join-Path $fw 'System.Core.dll'),
  (Join-Path $fw 'System.Windows.Forms.dll'),
  (Join-Path $fw 'System.Drawing.dll')
)
$cscArgs = @(
  '/nologo',
  '/target:winexe',
  '/optimize+',
  ('/out:' + $out),
  ('/win32icon:' + $icon),
  ('/resource:' + $appIcon + ',app-icon.png'),
  $source
)
foreach ($ref in $refs) { $cscArgs += ('/r:' + $ref) }
& $csc @cscArgs
if ($LASTEXITCODE -ne 0) { throw "csc failed with exit code $LASTEXITCODE" }
Write-Output "built $out"
