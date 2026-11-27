$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$backgroundScript = Join-Path $root "server\start-background.ps1"
$startupFolder = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startupFolder "Zhangdou OCR.lnk"
$powershellPath = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"

if (-not (Test-Path -LiteralPath $backgroundScript)) {
    throw "Missing background startup script: $backgroundScript"
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $powershellPath
$shortcut.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$backgroundScript`""
$shortcut.WorkingDirectory = $root
$shortcut.WindowStyle = 7
$shortcut.Description = "Start Zhangdou OCR after Windows sign-in"
$shortcut.Save()

Start-Process -FilePath $powershellPath `
    -ArgumentList @("-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", "`"$backgroundScript`"") `
    -WindowStyle Hidden `
    -WorkingDirectory $root

Write-Host "Zhangdou autostart enabled."
Write-Host "Shortcut: $shortcutPath"
Write-Host "The service is starting in the background. Reopen Zhangdou on your iPhone in a few seconds."
