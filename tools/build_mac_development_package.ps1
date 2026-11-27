$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$distRoot = Join-Path $root "dist"
$stage = Join-Path $distRoot "Zhangdou-Mac-Developer-Handoff-v0.4.3"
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
    "start-local.command",
    ".gitignore",
    ".dockerignore"
)
foreach ($file in $rootFiles) {
    Copy-Item -LiteralPath (Join-Path $root $file) -Destination $stage -Force
}

Copy-Item -LiteralPath (Join-Path $root "js") -Destination $stage -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root "icons") -Destination $stage -Recurse -Force

New-Item -ItemType Directory -Force -Path (Join-Path $stage "tests\js"),(Join-Path $stage "tests\e2e"),(Join-Path $stage "tools"),(Join-Path $stage "docs\specs"),(Join-Path $stage "docs\superpowers\plans"),(Join-Path $stage "presentation") | Out-Null
Copy-Item -Path (Join-Path $root "tests\js\*.mjs") -Destination (Join-Path $stage "tests\js") -Force
Copy-Item -Path (Join-Path $root "tests\e2e\*.py") -Destination (Join-Path $stage "tests\e2e") -Force
Copy-Item -Path (Join-Path $root "tools\*.py") -Destination (Join-Path $stage "tools") -Force
Copy-Item -Path (Join-Path $root "tools\*.mjs") -Destination (Join-Path $stage "tools") -Force
Copy-Item -Path (Join-Path $root "tools\*.ps1") -Destination (Join-Path $stage "tools") -Force
Copy-Item -LiteralPath (Join-Path $root "docs\MAC-DEVELOPMENT-AND-NATIVE-IOS.md") -Destination (Join-Path $stage "docs") -Force
Copy-Item -Path (Join-Path $root "docs\specs\*.md") -Destination (Join-Path $stage "docs\specs") -Force
Copy-Item -Path (Join-Path $root "docs\superpowers\plans\*.md") -Destination (Join-Path $stage "docs\superpowers\plans") -Force
Copy-Item -LiteralPath (Join-Path $root "presentation\zhangdou-demo-backup.json") -Destination (Join-Path $stage "presentation") -Force
Copy-Item -LiteralPath (Join-Path $root "presentation\sample-receipt.png") -Destination (Join-Path $stage "presentation") -Force

New-Item -ItemType Directory -Force -Path (Join-Path $stage "server\providers") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $stage "server\tests") | Out-Null
Copy-Item -Path (Join-Path $root "server\*.py") -Destination (Join-Path $stage "server") -Force
Copy-Item -Path (Join-Path $root "server\*.txt") -Destination (Join-Path $stage "server") -Force
Copy-Item -Path (Join-Path $root "server\*.ps1") -Destination (Join-Path $stage "server") -Force
Copy-Item -LiteralPath (Join-Path $root "server\Dockerfile") -Destination (Join-Path $stage "server") -Force
Copy-Item -LiteralPath (Join-Path $root "server\.env.example") -Destination (Join-Path $stage "server") -Force
Copy-Item -Path (Join-Path $root "server\providers\*.py") -Destination (Join-Path $stage "server\providers") -Force
Copy-Item -Path (Join-Path $root "server\tests\*.py") -Destination (Join-Path $stage "server\tests") -Force

Copy-Item -LiteralPath (Join-Path $root "MAC-HANDOFF-README.txt") -Destination (Join-Path $stage "README-FIRST.txt") -Force

$zip = Join-Path $distRoot "Zhangdou-Mac-Developer-Handoff-v0.4.3.zip"
Compress-Archive -LiteralPath $stage -DestinationPath $zip -CompressionLevel Optimal -Force
$hash = Get-FileHash -LiteralPath $zip -Algorithm SHA256
@{
    file = (Split-Path -Leaf $zip)
    sha256 = $hash.Hash
    generatedAt = (Get-Date).ToString("o")
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $distRoot "Zhangdou-Mac-Developer-Handoff-v0.4.3.sha256.json") -Encoding utf8

Get-Item -LiteralPath $zip | Select-Object FullName, Length
Write-Output "SHA256: $($hash.Hash)"
