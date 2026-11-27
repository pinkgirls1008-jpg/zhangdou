$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$stage = Join-Path $root "presentation\Zhangdou-Presentation-Kit-v2"
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$rootFiles = @(
    "index.html",
    "styles.css",
    "app.js",
    "sw.js",
    "manifest.webmanifest",
    "package.json",
    "README.md",
    "PRESENTATION.md",
    "START-HERE.txt",
    "start-local.cmd",
    "start-production.cmd",
    "install-autostart.cmd",
    "uninstall-autostart.cmd",
    "show-link.cmd",
    "setup-macos.command",
    "start-local.command"
)
foreach ($file in $rootFiles) {
    Copy-Item -LiteralPath (Join-Path $root $file) -Destination $stage -Force
}

Copy-Item -LiteralPath (Join-Path $root "js") -Destination $stage -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root "icons") -Destination $stage -Recurse -Force

New-Item -ItemType Directory -Force -Path (Join-Path $stage "server") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $stage "server\providers") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $stage "server\tests") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $stage "docs\specs") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $stage "docs\superpowers\plans") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $stage "presentation") | Out-Null

Copy-Item -Path (Join-Path $root "server\*.py") -Destination (Join-Path $stage "server") -Force
Copy-Item -Path (Join-Path $root "server\*.txt") -Destination (Join-Path $stage "server") -Force
Copy-Item -Path (Join-Path $root "server\*.ps1") -Destination (Join-Path $stage "server") -Force
Copy-Item -LiteralPath (Join-Path $root "server\Dockerfile") -Destination (Join-Path $stage "server") -Force
Copy-Item -LiteralPath (Join-Path $root "server\.env.example") -Destination (Join-Path $stage "server") -Force
Copy-Item -Path (Join-Path $root "server\providers\*.py") -Destination (Join-Path $stage "server\providers") -Force
Copy-Item -Path (Join-Path $root "server\tests\*.py") -Destination (Join-Path $stage "server\tests") -Force
Copy-Item -LiteralPath (Join-Path $root "docs\specs\2026-11-19-zhangdou-design.md") -Destination (Join-Path $stage "docs\specs") -Force
Copy-Item -LiteralPath (Join-Path $root "docs\superpowers\plans\2026-11-19-zhangdou-public-beta.md") -Destination (Join-Path $stage "docs\superpowers\plans") -Force
Copy-Item -LiteralPath (Join-Path $root "presentation\zhangdou-demo-backup.json") -Destination (Join-Path $stage "presentation") -Force
Copy-Item -LiteralPath (Join-Path $root "presentation\sample-receipt.png") -Destination (Join-Path $stage "presentation") -Force

$zip = Join-Path $root "presentation\Zhangdou-Presentation-Kit.zip"
Compress-Archive -LiteralPath $stage -DestinationPath $zip -CompressionLevel Optimal -Force
Get-Item -LiteralPath $zip | Select-Object FullName, Length
