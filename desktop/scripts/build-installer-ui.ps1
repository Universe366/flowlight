param(
  [string]$Version = ''
)
$ErrorActionPreference = 'Stop'
$desktop = Split-Path -Parent $PSScriptRoot
if (-not $Version) {
  $Version = (Get-Content (Join-Path $desktop 'package.json') -Raw | ConvertFrom-Json).version
}
$repo = Split-Path -Parent $desktop
$winUnpacked = Join-Path $desktop 'release\win-unpacked'
if (-not (Test-Path -LiteralPath (Join-Path $winUnpacked 'resources\app.asar'))) {
  throw "Packaged app not found: $winUnpacked. Run npm run pack first."
}
$uninstaller = Join-Path $desktop 'build\flowlight-uninstaller.exe'
if (-not (Test-Path -LiteralPath $uninstaller)) {
  throw "Custom uninstaller not found: $uninstaller. Run npm run build:uninstaller-ui first."
}
$appZip = Join-Path $desktop "release\flowlight-app-$Version.zip"
if (Test-Path -LiteralPath $appZip) { Remove-Item -LiteralPath $appZip -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($winUnpacked, $appZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
$icon = Join-Path $desktop 'build\icon.ico'
$appIcon = Join-Path $repo 'docs\assets\brand\icon-512.png'
$source = Join-Path $PSScriptRoot 'installer-ui\Program.cs'
$out = Join-Path $desktop "release\flowlight-installer-$Version.exe"
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $fw 'csc.exe'
$refs = @(
  (Join-Path $fw 'WPF\PresentationFramework.dll'),
  (Join-Path $fw 'WPF\PresentationCore.dll'),
  (Join-Path $fw 'WPF\WindowsBase.dll'),
  (Join-Path $fw 'System.Xaml.dll'),
  (Join-Path $fw 'System.Core.dll'),
  (Join-Path $fw 'System.Windows.Forms.dll'),
  (Join-Path $fw 'System.Drawing.dll'),
  (Join-Path $fw 'System.IO.Compression.dll'),
  (Join-Path $fw 'System.IO.Compression.FileSystem.dll')
)
$versionSource = Join-Path $desktop 'release\installer-version.g.cs'
$safeVersion = ($Version -replace '[^0-9.]', '')
if (-not $safeVersion) { $safeVersion = '0.0.0' }
Set-Content -LiteralPath $versionSource -Encoding UTF8 -Value @"
using System.Reflection;
[assembly: AssemblyVersion("$safeVersion")]
[assembly: AssemblyInformationalVersion("$safeVersion")]
"@
$cscArgs = @(
  '/nologo',
  '/target:winexe',
  '/optimize+',
  ('/out:' + $out),
  ('/win32icon:' + $icon),
  ('/resource:' + $appZip + ',flowlight-app.zip'),
  ('/resource:' + $uninstaller + ',flowlight-uninstaller.exe'),
  ('/resource:' + $appIcon + ',app-icon.png'),
  $versionSource,
  $source
)
foreach ($ref in $refs) { $cscArgs += ('/r:' + $ref) }
& $csc @cscArgs
$code = $LASTEXITCODE
Remove-Item -LiteralPath $versionSource -Force -ErrorAction SilentlyContinue
if ($code -ne 0) { throw "csc failed with exit code $code" }
Write-Output "built $out (payload: $appZip)"
