# Builds the zip to upload to the Microsoft Edge Add-ons store (or the Chrome Web Store).
# Only the files the extension needs at runtime are included.
#
#   ./scripts/package.ps1

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json
$runtime = @('manifest.json', 'newtab.html', 'styles.css', 'icons', 'js')

$dist = Join-Path $root 'dist'
New-Item $dist -ItemType Directory -Force | Out-Null
$zipPath = Join-Path $dist "ascii-homescreen-$($manifest.version).zip"
Remove-Item $zipPath -Force -ErrorAction SilentlyContinue

$zip = [IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
  foreach ($item in $runtime) {
    Get-ChildItem (Join-Path $root $item) -File -Recurse | ForEach-Object {
      # Store uploads expect forward slashes inside the archive.
      $entry = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entry, 'Optimal') | Out-Null
    }
  }
} finally {
  $zip.Dispose()
}

Write-Host "Created dist/$(Split-Path $zipPath -Leaf)"
