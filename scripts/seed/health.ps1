param(
  [string]$Asset    = "http://localhost:8081/healthz",
  [string]$Planning = "http://localhost:8082/healthz",
  [string]$Mission  = "http://localhost:8083/healthz",
  [string]$Alert    = "http://localhost:8084/healthz"
)

$ErrorActionPreference = "Continue"

function Check([string]$name, [string]$url) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri $url
    Write-Host ("{0,-9} OK   {1}" -f $name, $url) -ForegroundColor Green
  } catch {
    Write-Host ("{0,-9} FAIL {1}" -f $name, $url) -ForegroundColor Red
  }
}

Check "asset" $Asset
Check "planning" $Planning
Check "mission" $Mission
Check "alert" $Alert
