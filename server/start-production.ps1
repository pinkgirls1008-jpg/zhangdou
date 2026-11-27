param(
    [int]$Port = 8080
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

if (-not $env:GOOGLE_VISION_API_KEY) {
    throw "Set GOOGLE_VISION_API_KEY before starting the public beta service."
}
if (-not $env:OCR_ACCESS_TOKEN) {
    throw "Set OCR_ACCESS_TOKEN to the invite code used by beta testers."
}
if (-not $env:APP_ENV) {
    $env:APP_ENV = "production"
}
if (-not $env:OCR_PROVIDER) {
    $env:OCR_PROVIDER = "google"
}

python -m waitress --call "--host=0.0.0.0" "--port=$Port" "server.app:create_app"
