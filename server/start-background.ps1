$ErrorActionPreference = "Continue"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

$mutex = [System.Threading.Mutex]::new($false, "Local\ZhangdouOcrBackground")
if (-not $mutex.WaitOne(0)) {
    exit 0
}

$logDir = Join-Path $root "tmp\logs"
$qrDir = Join-Path $root "tmp\iphone"
New-Item -ItemType Directory -Force -Path $logDir, $qrDir | Out-Null
$logPath = Join-Path $logDir ("zhangdou-" + (Get-Date -Format "yyyyMMdd") + ".log")
$statusPath = Join-Path $root "tmp\zhangdou-service-status.json"

function Write-ServiceLog([string]$message) {
    Add-Content -LiteralPath $logPath -Encoding utf8 -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $message)
}

try {
    $python = (Get-Command python.exe -ErrorAction Stop).Source
    & $python -c "import rapidocr_onnxruntime" *>> $logPath
    if ($LASTEXITCODE -ne 0) {
        Write-ServiceLog "RapidOCR is not installed. Run the setup command before enabling autostart."
        exit 1
    }

    $env:APP_ENV = "development"
    $env:OCR_PROVIDER = "rapidocr"
    $env:PORT = "8765"

    $activeConfig = Get-NetIPConfiguration |
        Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" } |
        Sort-Object { $_.NetIPv4Interface.InterfaceMetric } |
        Select-Object -First 1
    $lanAddress = $activeConfig.IPv4Address.IPAddress
    if (-not $lanAddress) {
        $lanAddress = [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
            Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork } |
            Select-Object -First 1
        $lanAddress = $lanAddress.IPAddressToString
    }
    $url = if ($lanAddress) {
        "http://{0}:{1}/" -f $lanAddress, $env:PORT
    } else {
        "http://127.0.0.1:$($env:PORT)/"
    }

    $env:ZHANGDOU_QR_URL = $url
    $env:ZHANGDOU_QR_PATH = Join-Path $qrDir "zhangdou-access-qr.png"
    & $python -c "import os, segno; segno.make(os.environ['ZHANGDOU_QR_URL'], error='m').save(os.environ['ZHANGDOU_QR_PATH'], scale=10, border=4, dark='#12664f', light='#f3f4ee')" *>> $logPath

    @{
        status = "starting"
        supervisorPid = $PID
        port = 8765
        url = $url
        startedAt = (Get-Date).ToString("o")
    } | ConvertTo-Json | Set-Content -LiteralPath $statusPath -Encoding utf8

    while ($true) {
        Write-ServiceLog "Starting Zhangdou OCR service at $url"
        $serviceProcess = Start-Process `
            -FilePath $python `
            -ArgumentList @("-m", "waitress", "--call", "--listen=0.0.0.0:$($env:PORT)", "server.app:create_app") `
            -WorkingDirectory $root `
            -WindowStyle Hidden `
            -PassThru
        $ready = $false
        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            Start-Sleep -Milliseconds 500
            try {
                $health = Invoke-RestMethod "http://127.0.0.1:$($env:PORT)/api/health" -TimeoutSec 2
                if ($health.status -eq "ready") {
                    $ready = $true
                    break
                }
            }
            catch {
                # The child is still warming up the OCR model.
            }
        }
        @{
            status = if ($ready) { "running" } else { "starting" }
            supervisorPid = $PID
            servicePid = $serviceProcess.Id
            port = 8765
            url = $url
            startedAt = (Get-Date).ToString("o")
        } | ConvertTo-Json | Set-Content -LiteralPath $statusPath -Encoding utf8
        Write-ServiceLog "Zhangdou service process started (PID $($serviceProcess.Id), ready=$ready)."
        $serviceProcess.WaitForExit()
        $exitCode = $serviceProcess.ExitCode
        Write-ServiceLog "Zhangdou OCR service exited with code $exitCode. Restarting in 5 seconds."
        @{
            status = "restarting"
            supervisorPid = $PID
            port = 8765
            url = $url
            lastExitCode = $exitCode
            updatedAt = (Get-Date).ToString("o")
        } | ConvertTo-Json | Set-Content -LiteralPath $statusPath -Encoding utf8
        Start-Sleep -Seconds 5
    }
}
catch {
    Write-ServiceLog "Background startup failed: $($_.Exception.Message)"
    exit 1
}
finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
