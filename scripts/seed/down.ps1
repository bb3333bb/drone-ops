$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
Set-Location $root

docker compose down
Write-Host "docker compose down done." -ForegroundColor Green
