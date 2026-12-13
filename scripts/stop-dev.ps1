param(
  [switch]$DryRun
)

# 一键停止：先关 API / Vite 窗口，再用 fast 模式正常关闭 PostgreSQL（下次启动不用做崩溃恢复）
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Read-EnvValue([string]$key) {
  if (-not (Test-Path ".env")) { return $null }
  $pattern = "^\s*" + [regex]::Escape($key) + "\s*="
  $line = Get-Content ".env" -ErrorAction SilentlyContinue |
    Where-Object { $_ -match $pattern } |
    Select-Object -First 1
  if (-not $line) { return $null }
  return ($line -replace $pattern, "").Trim().Trim([char]34).Trim([char]39)
}

function Get-Port([string]$value, [int]$fallback) {
  if (-not $value) { return $fallback }
  try {
    $uri = [uri]$value
    if ($uri.Port -gt 0 -and $uri.Port -ne 80 -and $uri.Port -ne 443) { return $uri.Port }
  } catch {}
  return $fallback
}

$webPort = Get-Port (Read-EnvValue "WEB_BASE_URL") 6767
$apiBase = Read-EnvValue "API_BASE_URL"
$apiPort = Get-Port $apiBase 6768
if (-not $apiBase) {
  $portValue = Read-EnvValue "PORT"
  if ($portValue -match "^\d+$") { $apiPort = [int]$portValue }
}

# 监听端口的 node 进程往上找，直到最外层的 cmd /k 窗口（pnpm -> tsx watch -> node 都是 node.exe）
function Get-WindowRootPid([int]$listenPid) {
  $current = $listenPid
  while ($true) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$current" -ErrorAction SilentlyContinue
    if (-not $proc) { return $current }
    $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)" -ErrorAction SilentlyContinue
    if (-not $parent) { return $current }
    if ($parent.Name -eq "cmd.exe") { return $parent.ProcessId }
    if ($parent.Name -ne "node.exe") { return $current }
    $current = $parent.ProcessId
  }
}

function Stop-ByPort([string]$label, [int]$port) {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if (-not $conns) {
    Write-Host "[$label] 端口 $port 没有在监听，跳过。"
    return
  }
  foreach ($listenPid in ($conns | Select-Object -ExpandProperty OwningProcess -Unique)) {
    $target = Get-WindowRootPid $listenPid
    if ($DryRun) {
      Write-Host "[$label] （演练）会结束进程树 pid=$target（监听端口 $port 的是 pid=$listenPid）"
    } else {
      Write-Host "[$label] 结束进程树 pid=$target（端口 $port）..."
      & taskkill.exe /PID $target /T /F | Out-Null
    }
  }
}

# 三合一启动器（dev.mjs）本身：连同它拉起的 API / Vite 一起结束
$launchers = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match 'scripts[\\/]dev\.mjs' }
foreach ($launcher in $launchers) {
  if ($DryRun) {
    Write-Host "[Dev] （演练）会结束三合一启动器 pid=$($launcher.ProcessId) 及其子进程"
  } else {
    Write-Host "[Dev] 结束三合一启动器 pid=$($launcher.ProcessId) ..."
    & taskkill.exe /PID $launcher.ProcessId /T /F | Out-Null
  }
}

Stop-ByPort "API" $apiPort
Stop-ByPort "Web" $webPort

if ($DryRun) {
  Write-Host "[PostgreSQL] （演练）会执行 postgres.ps1 stop"
} else {
  & "$PSScriptRoot\postgres.ps1" stop
}
Write-Host ""
Write-Host "[Choke!] 已停止。"
