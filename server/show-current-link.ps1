$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

$port = 8765
$activeConfig = Get-NetIPConfiguration |
    Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" } |
    Sort-Object { $_.NetIPv4Interface.InterfaceMetric } |
    Select-Object -First 1
$address = $activeConfig.IPv4Address.IPAddress

if (-not $address) {
    throw "Could not find an active local network address."
}

$url = "http://{0}:{1}/" -f $address, $port
$qrDir = Join-Path $root "tmp\iphone"
$qrPath = Join-Path $qrDir "zhangdou-access-qr.png"
New-Item -ItemType Directory -Force -Path $qrDir | Out-Null

$env:ZHANGDOU_QR_URL = $url
$env:ZHANGDOU_QR_PATH = $qrPath
python -c "import os, segno; segno.make(os.environ['ZHANGDOU_QR_URL'], error='m').save(os.environ['ZHANGDOU_QR_PATH'], scale=10, border=4, dark='#12664f', light='#f3f4ee')"

Write-Host "Zhangdou iPhone link:"
Write-Host "  $url"
Write-Host "QR code:"
Write-Host "  $qrPath"
