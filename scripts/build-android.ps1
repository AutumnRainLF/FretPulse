# FretPulse Android Debug APK Build Script
# Routes all Gradle/Java/Android caches and temp files to E:\Agy\Environment to protect C: drive.

$ErrorActionPreference = 'Stop'

. "E:\Agy\Environment\guitar-env.ps1" | Out-Null

$env:GRADLE_OPTS = '-Djava.io.tmpdir=E:\Agy\Environment\tmp'
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

Write-Host '[1/3] Building web production bundle (dist/)...' -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[2/3] Syncing web bundle with Capacitor Android...' -ForegroundColor Cyan
npx cap sync android
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[3/3] Building Android Debug APK via Gradle wrapper...' -ForegroundColor Cyan
Set-Location (Join-Path $repoRoot 'android')
.\gradlew.bat assembleDebug --no-daemon
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$apkPath = Join-Path $repoRoot 'android\app\build\outputs\apk\debug\app-debug.apk'
if (-not (Test-Path $apkPath)) {
    throw "Debug APK not found at $apkPath"
}
$sizeMb = [math]::Round((Get-Item $apkPath).Length / 1MB, 2)
Write-Host ""
Write-Host "BUILD OK: $apkPath ($sizeMb MB)" -ForegroundColor Green
