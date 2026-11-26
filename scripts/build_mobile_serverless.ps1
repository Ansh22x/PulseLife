# PulseLife Serverless Standalone Mobile Build Script

$projectDir = "E:\Projects\pulse-life-web"
Set-Location $projectDir

Write-Host "===================================================="
Write-Host " Building PulseLife Serverless Standalone Mobile App "
Write-Host "===================================================="

# 1. Temporarily isolate backend API routes for clean static client export
if (Test-Path "$projectDir\app\api") {
    Write-Host "Staging API routes outside client bundle for static export..."
    Move-Item -Path "$projectDir\app\api" -Destination "$projectDir\api_routes_backup" -Force
}

try {
    # 2. Run static export build
    Write-Host "Building Next.js static client export into out/..."
    $env:BUILD_TARGET = "mobile"
    $buildResult = npx.cmd next build
    Write-Host $buildResult
} finally {
    $env:BUILD_TARGET = $null
    # 3. Always restore API routes back to app/api
    if (Test-Path "$projectDir\api_routes_backup") {
        Write-Host "Restoring API routes to app/api..."
        Move-Item -Path "$projectDir\api_routes_backup" -Destination "$projectDir\app\api" -Force
    }
}

if (-not (Test-Path "$projectDir\out\index.html")) {
    Write-Error "Static export failed: out/index.html not found!"
    exit 1
}

Write-Host "Static export succeeded! Syncing Capacitor native bundles..."

# 4. Sync assets into Android and iOS projects
npx.cmd cap sync

Write-Host "Compiling Android debug APK..."

# 5. Set Android build environment
$env:ANDROID_HOME = "C:\Users\moure\AppData\Local\Android\Sdk"
$env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-21.0.13.102-hotspot"
$env:Path = "C:\Program Files\Microsoft\jdk-21.0.13.102-hotspot\bin;" + $env:Path

# 6. Assemble APK
Set-Location "$projectDir\android"
.\gradlew.bat assembleDebug

Set-Location $projectDir

# 7. Copy APK to dist-mobile
$apkSource = "$projectDir\android\app\build\outputs\apk\debug\app-debug.apk"
$apkDest = "$projectDir\dist-mobile\PulseLife-debug.apk"
if (Test-Path $apkSource) {
    Copy-Item $apkSource $apkDest -Force
    $fileSize = (Get-Item $apkDest).Length / 1MB
    Write-Host "SUCCESS: Standalone Serverless APK built at $apkDest ($([Math]::Round($fileSize, 2)) MB)"
} else {
    Write-Error "APK file was not created!"
    exit 1
}

Write-Host "All done! PulseLife is 100% serverless, standalone, and ready for Android & iOS."
