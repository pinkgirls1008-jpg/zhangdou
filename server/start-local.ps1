$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

try {
    $health = Invoke-RestMethod "http://127.0.0.1:8765/api/health" -TimeoutSec 2
    if ($health.status -eq "ready") {
        Write-Host "Zhangdou is already running in the background."
        & (Join-Path $root "server\show-current-link.ps1")
        exit 0
    }
}
catch {
    # No background service is running yet.
}

try {
    python -c "import rapidocr_onnxruntime" | Out-Null
}
catch {
    throw "Install local OCR first: python -m pip install -r server\requirements-local-ocr.txt"
}

$env:APP_ENV = "development"
$env:OCR_PROVIDER = "rapidocr"
if (-not $env:PORT) {
    $env:PORT = "8765"
}

$activeConfig = Get-NetIPConfiguration |
    Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" } |
    Sort-Object { $_.NetIPv4Interface.InterfaceMetric } |
    Select-Object -First 1
$addresses = if ($activeConfig.IPv4Address.IPAddress) {
    @([System.Net.IPAddress]::Parse($activeConfig.IPv4Address.IPAddress))
} else {
    [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
        Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork }
}

Write-Host "Zhangdou local preview:"
Write-Host "  http://127.0.0.1:$($env:PORT)/"
Write-Host "Phone on the same Wi-Fi:"
foreach ($address in $addresses) {
    Write-Host ("  http://{0}:{1}/" -f $address.IPAddressToString, $env:PORT)
}

$firstAddress = $addresses | Select-Object -First 1
if ($firstAddress) {
    $qrDir = Join-Path $root "tmp\iphone"
    $qrPath = Join-Path $qrDir "zhangdou-access-qr.png"
    New-Item -ItemType Directory -Force -Path $qrDir | Out-Null
    $url = "http://{0}:{1}/" -f $firstAddress.IPAddressToString, $env:PORT
    try {
        python -c "import segno; segno.make(r'$url', error='m').save(r'$qrPath', scale=10, border=4, dark='#12664f', light='#f3f4ee')"
        Write-Host "iPhone QR code:"
        Write-Host "  $qrPath"
    }
    catch {
        Write-Host "Optional QR helper is unavailable. Open the URL above directly on iPhone."
    }
}

python -m server.app
