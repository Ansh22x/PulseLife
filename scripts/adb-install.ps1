param(
  [string]$ApkPath = "",
  [string]$Repo = "Ansh22x/PulseLife",
  [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command adb -ErrorAction SilentlyContinue)) {
  Write-Error "adb not found on PATH. Install Android Platform-Tools and add adb to PATH."
  exit 1
}

$devices = (adb devices) -split "`r?`n" | Where-Object { $_ -match "^\S+\s+device$" }
if (-not $devices -or $devices.Count -eq 0) {
  Write-Host "No authorized Android device detected via adb." -ForegroundColor Yellow
  Write-Host "1. Enable Developer Options & USB Debugging on your phone (or connect via Wireless Debugging: adb pair / adb connect)."
  Write-Host "2. Accept the 'Allow USB debugging' prompt on the phone."
  Write-Host "3. Re-run: pnpm adb:install"
  exit 1
}

if ([string]::IsNullOrWhiteSpace($ApkPath)) {
  Write-Host "Fetching latest release APK from https://github.com/$Repo/releases ..." -ForegroundColor Cyan
  $releases = Invoke-RestMethod "https://api.github.com/repos/$Repo/releases?per_page=5"
  $asset = $null
  $releaseTag = ""
  foreach ($rel in $releases) {
    $found = $rel.assets | Where-Object { $_.name -like "*.apk" } | Select-Object -First 1
    if ($found) {
      $asset = $found
      $releaseTag = $rel.tag_name
      break
    }
  }
  if (-not $asset) {
    Write-Error "No .apk asset found in GitHub Releases for $Repo."
    exit 1
  }

  $outDir = Join-Path $PSScriptRoot "..\apps\mobile\dist"
  New-Item -ItemType Directory -Force -Path $outDir | Out-Null
  $ApkPath = Join-Path $outDir $asset.name
  Write-Host "Downloading $releaseTag ($($asset.name)) -> $ApkPath" -ForegroundColor Cyan
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $ApkPath
}

if (-not (Test-Path $ApkPath)) {
  Write-Error "APK file not found: $ApkPath"
  exit 1
}

Write-Host "Installing $ApkPath via adb install -r ..." -ForegroundColor Cyan
adb install -r "$ApkPath"
if ($LASTEXITCODE -ne 0) {
  Write-Error "adb install failed with exit code $LASTEXITCODE."
  exit $LASTEXITCODE
}

if (-not $NoLaunch) {
  Write-Host "Launching ai.pulselife.app ..." -ForegroundColor Green
  adb shell monkey -p ai.pulselife.app -c android.intent.category.LAUNCHER 1 | Out-Null
}

Write-Host "Done! PulseLife installed successfully." -ForegroundColor Green
