param(
  [string]$DatabaseUrl = "",
  [string]$PgBin = "",
  [switch]$Force,
  [switch]$SkipInstall,
  [switch]$Run
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
Set-Location $root

function Step([string]$text) { Write-Host "`n[Choke!] $text" -ForegroundColor Cyan }
function Fail([string]$text) { Write-Host "[Choke!] $text" -ForegroundColor Red; exit 1 }

function Read-EnvValue([string]$key) {
  $file = Join-Path $root ".env"
  if (-not (Test-Path $file)) { return $null }
  $pattern = "^\s*" + [regex]::Escape($key) + "\s*="
  $line = Get-Content $file -ErrorAction SilentlyContinue |
    Where-Object { $_ -match $pattern } |
    Select-Object -First 1
  if (-not $line) { return $null }
  return (($line -replace $pattern, "") -replace '^["'']|["'']$', "").Trim()
}

function Set-EnvValue([string]$key, [string]$value) {
  $file = Join-Path $root ".env"
  $lines = @(Get-Content $file -ErrorAction SilentlyContinue)
  $pattern = "^\s*" + [regex]::Escape($key) + "\s*="
  $found = $false
  $next = foreach ($line in $lines) {
    if ($line -match $pattern) {
      $found = $true
      "$key=$value"
    } else {
      $line
    }
  }
  if (-not $found) { $next = @($next) + "$key=$value" }
  [System.IO.File]::WriteAllLines($file, [string[]]$next, (New-Object System.Text.UTF8Encoding($false)))
}

function New-Secret {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return (($bytes | ForEach-Object { $_.ToString("x2") }) -join "")
}

# ---------- 1. .env ----------
$envPath = Join-Path $root ".env"
$examplePath = Join-Path $root ".env.example"
if (-not (Test-Path $envPath)) {
  if (-not (Test-Path $examplePath)) { Fail ".env.example is missing." }
  Copy-Item $examplePath $envPath
  Step "Created .env from .env.example"
}

if (-not $DatabaseUrl) { $DatabaseUrl = Read-EnvValue "DATABASE_URL" }
if (-not $DatabaseUrl -or $DatabaseUrl -match "replace") {
  $DatabaseUrl = "postgres://postgres@127.0.0.1:5432/choke"
}

try { $uri = [Uri]$DatabaseUrl } catch { Fail "Invalid DatabaseUrl: $DatabaseUrl" }
if ($uri.Scheme -notin @("postgres", "postgresql")) { Fail "DatabaseUrl must start with postgres://" }
$dbName = $uri.AbsolutePath.Trim("/")
if (-not $dbName) { Fail "DatabaseUrl must include a database name, e.g. postgres://postgres@127.0.0.1:5432/choke" }
$dbHost = $uri.Host
$dbPort = if ($uri.Port -gt 0) { $uri.Port } else { 5432 }
$dbUser = "postgres"
$dbPass = ""
if ($uri.UserInfo) {
  $parts = $uri.UserInfo.Split(":", 2)
  $dbUser = [Uri]::UnescapeDataString($parts[0])
  if ($parts.Count -gt 1) { $dbPass = [Uri]::UnescapeDataString($parts[1]) }
}
if ($dbPass) { $env:PGPASSWORD = $dbPass }

# ---------- 2. PostgreSQL tools ----------
if (-not $PgBin) {
  $cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
  if (-not $cmd) { $cmd = Get-Command psql -ErrorAction SilentlyContinue }
  if ($cmd) {
    $PgBin = Split-Path $cmd.Source
  } elseif (Test-Path "E:\pgsql\bin\psql.exe") {
    $PgBin = "E:\pgsql\bin"
  }
}

$psql = Join-Path $PgBin "psql.exe"
$pgRestore = Join-Path $PgBin "pg_restore.exe"
if (-not (Test-Path $psql)) { $psql = Join-Path $PgBin "psql" }
if (-not (Test-Path $pgRestore)) { $pgRestore = Join-Path $PgBin "pg_restore" }
if (-not (Test-Path $psql) -or -not (Test-Path $pgRestore)) {
  Fail "PostgreSQL tools not found. Install PostgreSQL 16, or pass -PgBin 'C:\path\to\pgsql\bin'."
}

Step "PostgreSQL: $psql"
& $psql -h $dbHost -p $dbPort -U $dbUser -d postgres -tAc "SELECT 1" | Out-Null
if ($LASTEXITCODE -ne 0) {
  Fail "Cannot connect to PostgreSQL at ${dbHost}:${dbPort}. Check the service, port, user and password."
}

# ---------- 3. database ----------
$quotedDb = $dbName.Replace('"', '""')
$escapedDb = $dbName.Replace("'", "''")
$exists = (& $psql -h $dbHost -p $dbPort -U $dbUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$escapedDb'") -join ""
if ($exists.Trim() -eq "1" -and -not $Force) {
  Write-Host "[Choke!] Database '$dbName' already exists. It will be dropped and replaced by the clean demo data." -ForegroundColor Yellow
  $answer = Read-Host "Type yes to continue"
  if ($answer -ne "yes") { Fail "Cancelled." }
}

Step "Recreating database '$dbName'..."
& $psql -h $dbHost -p $dbPort -U $dbUser -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS `"$quotedDb`" WITH (FORCE);"
if ($LASTEXITCODE -ne 0) { Fail "DROP DATABASE failed." }
& $psql -h $dbHost -p $dbPort -U $dbUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE `"$quotedDb`";"
if ($LASTEXITCODE -ne 0) { Fail "CREATE DATABASE failed." }

$dump = Join-Path $root "data\choke-demo.dump"
if (-not (Test-Path $dump)) { Fail "data\choke-demo.dump is missing. Extract the full deployment package first." }

Step "Restoring clean demo database (schema + card pool, no user accounts)..."
& $pgRestore -h $dbHost -p $dbPort -U $dbUser -d $dbName --no-owner --no-privileges --clean --if-exists $dump
if ($LASTEXITCODE -ne 0) { Fail "pg_restore failed." }

$cardCount = (& $psql -h $dbHost -p $dbPort -U $dbUser -d $dbName -tAc "SELECT count(*) FROM cards") -join ""
$userCount = (& $psql -h $dbHost -p $dbPort -U $dbUser -d $dbName -tAc "SELECT count(*) FROM users") -join ""
Step "Cards: $($cardCount.Trim()) / Users: $($userCount.Trim())"

# ---------- 4. .env ----------
Set-EnvValue "DATABASE_URL" $DatabaseUrl
$secret = Read-EnvValue "SESSION_SECRET"
if (-not $secret -or $secret -match "replace") {
  Set-EnvValue "SESSION_SECRET" (New-Secret)
  Step "Generated a new SESSION_SECRET"
}
$apiBase = Read-EnvValue "API_BASE_URL"
if (-not $apiBase -or $apiBase -match "replace") { Set-EnvValue "API_BASE_URL" "http://localhost:6768" }
$webBase = Read-EnvValue "WEB_BASE_URL"
if (-not $webBase -or $webBase -match "replace") { Set-EnvValue "WEB_BASE_URL" "http://localhost:6767" }
Step "Updated .env"

# ---------- 5. dependencies ----------
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Step "pnpm not found, trying corepack..."
  try {
    & corepack enable
    & corepack prepare pnpm@9 --activate
  } catch {}
}
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Fail "pnpm 9+ is required. Install Node.js 22.12+ and run: corepack enable"
}

if (-not $SkipInstall) {
  Step "Installing dependencies..."
  & pnpm install --frozen-lockfile
  if ($LASTEXITCODE -ne 0) { Fail "pnpm install failed." }
}

# ---------- 6. done ----------
Step "Done."
Write-Host "[Choke!] API : http://localhost:6768/health"
Write-Host "[Choke!] Web : http://localhost:6767/"
Write-Host "[Choke!] Start later with: .\start-choke.bat"
if ($Run) {
  Step "Starting API and Web..."
  Start-Process -FilePath (Join-Path $root "start-choke.bat") -WorkingDirectory $root
}
