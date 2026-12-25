#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Deploys the BabelCart PocketBase backend (migrations + hooks) to the
  Windows server where PocketBase runs as the NSSM service "PocketBase".

.DESCRIPTION
  Run from a clone of the repo, in an elevated PowerShell:

    .\pocketbase\deploy-server.ps1            # update: replace migrations + hooks, restart
    .\pocketbase\deploy-server.ps1 -Reset     # first install: also wipes pb_data (ALL DATA)

  Steps:
    1. nssm stop PocketBase, then copy pb_data to
       <repo>\Copias\pb_data-YYYYMMDD-HHMMSS (nothing is replaced if the copy fails)
    2. Replace <repo>\Servidor\pb_migrations and <repo>\Servidor\pb_hooks with
       the repo copies (both folders are emptied first)
    3. -Reset only: delete <repo>\Servidor\pb_data
    4. nssm start PocketBase and wait for http://127.0.0.1:8090/api/health
  PocketBase applies pending migrations automatically when it starts.

.PARAMETER Reset
  Delete pb_data (database + uploaded files). Needed for the first install
  over the earlier prototype. You must recreate the superuser afterwards.

.PARAMETER Force
  With -Reset: don't ask for confirmation.
#>
param(
  [switch]$Reset,
  [switch]$Force,
  # The server lives in the project: <repo>\Servidor (moved from C:\pocketbase, peticion 030).
  [string]$PbDir = (Join-Path (Split-Path $PSScriptRoot -Parent) "Servidor"),
  [string]$Service = "PocketBase",
  [string]$HealthUrl = "http://127.0.0.1:8090/api/health"
)

$ErrorActionPreference = "Stop"

$src = $PSScriptRoot  # <repo>\pocketbase
$srcMigrations = Join-Path $src "pb_migrations"
$srcHooks = Join-Path $src "pb_hooks"
$dstMigrations = Join-Path $PbDir "pb_migrations"
$dstHooks = Join-Path $PbDir "pb_hooks"
$dstData = Join-Path $PbDir "pb_data"
$exe = Join-Path $PbDir "pocketbase.exe"

function Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

# -- Sanity checks ----------------------------------------------------------
# nssm: from PATH, else the copy next to the server (<PbDir>\nssm.exe, the one
# the service runs from since the WinGet Links folder disappeared, 2026-11-09).
if (-not (Get-Command nssm -ErrorAction SilentlyContinue)) {
  $localNssm = Join-Path $PbDir "nssm.exe"
  if (-not (Test-Path $localNssm)) { throw "nssm not found in PATH nor at $localNssm." }
  Set-Alias -Name nssm -Value $localNssm -Scope Script
}

# nssm prints progress (e.g. "SERVICE_START_PENDING") on stderr. Under
# PowerShell 5.1 with ErrorActionPreference=Stop that text becomes a
# terminating error and used to stop the script half way, after the hooks
# were replaced and before the health check. Run it with Continue and show
# its output as plain text; the health check below says whether it worked.
function Invoke-Nssm {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & nssm @args 2>&1 | ForEach-Object { "$_" } | Out-Host } finally { $ErrorActionPreference = $prev }
}
if (-not (Test-Path $exe)) { throw "$exe not found." }
if (-not (Test-Path $srcMigrations) -or -not (Test-Path $srcHooks)) {
  throw "Run this script from a clone of the repo (expected $srcMigrations and $srcHooks)."
}

# The earlier prototype's schema conflicts with these migrations (same
# collection names, different fields): it can only be replaced with -Reset.
$prototype = Join-Path $dstMigrations "1792516000_babelcart_schema.js"
if ((Test-Path $prototype) -and -not $Reset) {
  throw "The prototype migration ($prototype) is installed. The first deploy needs -Reset (wipes pb_data)."
}

if ($Reset -and -not $Force) {
  $answer = Read-Host "This deletes $dstData (database and uploaded files). Type RESET to continue"
  if ($answer -ne "RESET") { Write-Host "Aborted."; exit 1 }
}

# -- 1. Stop ----------------------------------------------------------------
Step "Stopping service $Service"
Invoke-Nssm stop $Service
$deadline = (Get-Date).AddSeconds(30)
while ((Get-Service $Service).Status -ne "Stopped") {
  if ((Get-Date) -gt $deadline) { throw "Service $Service did not stop within 30s." }
  Start-Sleep -Milliseconds 500
}

# -- 1b. Backup -------------------------------------------------------------
# With the service stopped, so the copy is complete. If anything is wrong the
# service is started again as it was and nothing is replaced.
if (Test-Path $dstData) {
  $backup = Join-Path (Split-Path $PbDir -Parent) ("Copias\pb_data-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
  Step "Backing up pb_data to $backup"
  try {
    New-Item -ItemType Directory -Force (Split-Path $backup -Parent) | Out-Null
    Copy-Item -Recurse -Force $dstData $backup
    $a = Get-ChildItem -Recurse -File -Force $dstData | Measure-Object Length -Sum
    $b = Get-ChildItem -Recurse -File -Force $backup | Measure-Object Length -Sum
    if ($a.Count -ne $b.Count -or $a.Sum -ne $b.Sum) { throw "the copy is not identical ($($a.Count) files / $($b.Count))" }
  } catch {
    Write-Host "Backup FAILED: $_. Nothing was replaced; starting the service again." -ForegroundColor Red
    Invoke-Nssm start $Service
    exit 1
  }
  Write-Host "Backup OK: $($b.Count) files, $([math]::Round($b.Sum / 1MB, 1)) MB" -ForegroundColor Green
}

# -- 2. Copy migrations + hooks ---------------------------------------------
foreach ($pair in @(@($srcMigrations, $dstMigrations), @($srcHooks, $dstHooks))) {
  $from, $to = $pair
  Step "Replacing $to"
  if (Test-Path $to) { Get-ChildItem -Force $to | Remove-Item -Recurse -Force }
  else { New-Item -ItemType Directory -Force $to | Out-Null }
  Copy-Item -Recurse -Force (Join-Path $from "*") $to
}

# -- 3. Reset data ----------------------------------------------------------
if ($Reset) {
  Step "Deleting $dstData"
  if (Test-Path $dstData) { Remove-Item -Recurse -Force $dstData }
}

# -- 4. Start + health check ------------------------------------------------
Step "Starting service $Service"
Invoke-Nssm start $Service

$deadline = (Get-Date).AddSeconds(60)
$healthy = $false
while ((Get-Date) -lt $deadline) {
  try {
    $res = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 $HealthUrl
    if ($res.StatusCode -eq 200) { $healthy = $true; break }
  } catch { Start-Sleep -Seconds 1 }
}

if (-not $healthy) {
  Write-Host "Health check FAILED: $HealthUrl did not answer 200 within 60s." -ForegroundColor Red
  Write-Host "Check the service logs (nssm get $Service AppStdout / AppStderr)." -ForegroundColor Red
  exit 1
}
Write-Host "Health check OK: $HealthUrl" -ForegroundColor Green

if ($Reset) {
  Write-Host ""
  Write-Host "pb_data was wiped: recreate the superuser now, e.g.:" -ForegroundColor Yellow
  Write-Host "  & `"$exe`" superuser upsert you@example.com 'a-long-password' --dir `"$dstData`"" -ForegroundColor Yellow
  Write-Host "Then log in to the dashboard: https://server-pc.tail3b4002.ts.net:8445/_/ (over Tailscale)" -ForegroundColor Yellow
  Write-Host "or http://127.0.0.1:8090/_/ on this server." -ForegroundColor Yellow
}
