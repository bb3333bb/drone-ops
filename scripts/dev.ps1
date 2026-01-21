param(
  [string]$MongoUri = "mongodb://localhost:27017",
  [string]$MongoDb  = "droneops",
  [string]$NatsUrl  = "nats://localhost:4222",
  [string]$TZ       = "Asia/Bangkok",

  [string]$AssetAddr    = ":8081",
  [string]$PlanningAddr = ":8082",
  [string]$MissionAddr  = ":8083",
  [string]$AlertAddr    = ":8084"
)

$ErrorActionPreference = "Stop"

function Start-PSWindow([string]$Title, [string]$Cmd) {
  $arg = "-NoExit", "-Command", "`$host.ui.RawUI.WindowTitle='$Title'; $Cmd"
  Start-Process powershell -ArgumentList $arg | Out-Null
}

# Root path
$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
Set-Location $root

Write-Host "== Drone Ops MVP Dev ==" -ForegroundColor Cyan
Write-Host "Root: $root"
Write-Host ""

# 1) Infra
Write-Host "Starting docker compose (mongo + nats)..." -ForegroundColor Yellow
docker compose up -d | Out-Null

# 2) Go services
$commonEnv = @"
`$env:MONGO_URI='$MongoUri';
`$env:MONGO_DB='$MongoDb';
`$env:NATS_URL='$NatsUrl';
`$env:TZ='$TZ';
"@

Start-PSWindow "asset-service" @"
$commonEnv
`$env:HTTP_ADDR='$AssetAddr';
cd '$root';
go run ./cmd/asset-service
"@

Start-PSWindow "planning-service" @"
$commonEnv
`$env:HTTP_ADDR='$PlanningAddr';
cd '$root';
go run ./cmd/planning-service
"@

Start-PSWindow "mission-service" @"
$commonEnv
`$env:HTTP_ADDR='$MissionAddr';
cd '$root';
go run ./cmd/mission-service
"@

Start-PSWindow "alert-service" @"
$commonEnv
`$env:HTTP_ADDR='$AlertAddr';
cd '$root';
go run ./cmd/alert-service
"@

# 3) Mock adapter
Start-PSWindow "mock-adapter" @"
`$env:NATS_URL='$NatsUrl';
cd '$root';
go run ./cmd/mock-adapter
"@

# 4) Web
$webPath = Join-Path $root "web"
if (Test-Path $webPath) {
  Start-PSWindow "web (vite)" @"
cd '$webPath';
npm run dev
"@
} else {
  Write-Host "WARN: web/ not found, skip running frontend" -ForegroundColor DarkYellow
}

Write-Host ""
Write-Host "Done. Open web at: http://localhost:5173" -ForegroundColor Green
Write-Host "Health checks:" -ForegroundColor Green
Write-Host "  asset   : http://localhost$AssetAddr/healthz"
Write-Host "  planning: http://localhost$PlanningAddr/healthz"
Write-Host "  mission : http://localhost$MissionAddr/healthz"
Write-Host "  alert   : http://localhost$AlertAddr/healthz"
