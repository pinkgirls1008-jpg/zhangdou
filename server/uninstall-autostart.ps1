$ErrorActionPreference = "Stop"

$startupFolder = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startupFolder "Zhangdou OCR.lnk"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$statusPath = Join-Path $root "tmp\zhangdou-service-status.json"

if (Test-Path -LiteralPath $shortcutPath) {
    Remove-Item -LiteralPath $shortcutPath -Force
}

if (Test-Path -LiteralPath $statusPath) {
    try {
        $status = Get-Content -LiteralPath $statusPath -Raw | ConvertFrom-Json
        if ($status.supervisorPid) {
            Stop-Process -Id $status.supervisorPid -Force -ErrorAction SilentlyContinue
        }
    }
    catch {
        # Continue with the port-owner cleanup below.
    }
}

$connections = Get-NetTCPConnection -State Listen -LocalPort 8765 -ErrorAction SilentlyContinue
foreach ($connection in $connections) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($connection.OwningProcess)" -ErrorAction SilentlyContinue
    if ($process -and $process.CommandLine -match "server\.app|server\\app\.py|server/app\.py") {
        Stop-Process -Id $process.ProcessId -Force
    }
}

Write-Host "Zhangdou autostart disabled and its background service was stopped."
