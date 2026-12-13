param(
  [ValidateSet("start", "stop", "restart", "status")]
  [string]$Action = "status",
  [string]$Data = "E:\pgdata",
  [int]$Port = 6769,
  [int]$TimeoutSec = 180,
  # 不输出进度和状态，只用退出码表示结果（scripts/dev.mjs 自己负责排版）
  [switch]$Quiet
)

# 本地 PostgreSQL 16（便携版，非 Windows 服务）
# 二进制：E:\pgsql    数据目录：E:\pgdata    端口：6769
$bin = "E:\pgsql\bin"
$data = $Data
$port = $Port

if (-not (Test-Path "$bin\pg_ctl.exe")) {
  Write-Error "找不到 $bin\pg_ctl.exe；请先解压 PostgreSQL 便携版到 E:\pgsql"
  exit 1
}

# 恢复期间端口已经在监听但还不接受连接，所以不能只测端口，要用 pg_isready
function Test-Ready {
  # 不带 -U 会用 Windows 用户名去连，每次探测都在 PG 日志里留一条 role does not exist
  & "$bin\pg_isready.exe" -h 127.0.0.1 -p $port -U postgres -q
  return $LASTEXITCODE -eq 0
}

function Write-Status([string]$tag, [string]$color, [string]$text) {
  if ($Quiet) { return }
  Write-Host "    $tag " -NoNewline -ForegroundColor $color
  Write-Host $text
}

function Start-Pg {
  if (Test-Ready) {
    Write-Status "[ OK ]" "Green" "PostgreSQL 已在运行（127.0.0.1:$port）"
    return
  }
  # 必须放进独立的隐藏进程：直接在当前窗口里 pg_ctl start，postgres 会挂在这个控制台上，
  # 关窗口就把数据库杀了，下次启动要做 30 多秒的崩溃恢复。
  $pgArgs = "-D `"$data`" -l `"$data\server.log`" -o `"-p $port`" -w -t $TimeoutSec start"
  $proc = Start-Process -FilePath "$bin\pg_ctl.exe" -ArgumentList $pgArgs -WindowStyle Hidden -PassThru
  $begin = Get-Date
  while (-not (Test-Ready)) {
    $elapsed = [int]((Get-Date) - $begin).TotalSeconds
    if ($proc.HasExited -and $proc.ExitCode -ne 0) {
      Write-Error "pg_ctl 启动失败（退出码 $($proc.ExitCode)），详见 $data\server.log"
      exit 1
    }
    if ($elapsed -gt $TimeoutSec) {
      Write-Error "等待 PostgreSQL 就绪超过 ${TimeoutSec}s，详见 $data\server.log"
      exit 1
    }
    if (-not $Quiet) {
      Write-Host -NoNewline ("`r    [ .. ] 等待 PostgreSQL 就绪（崩溃恢复可能要 30 多秒）... {0}s" -f $elapsed) -ForegroundColor DarkGray
    }
    Start-Sleep -Milliseconds 500
  }
  if (-not $Quiet) {
    $width = 100
    try { $width = $Host.UI.RawUI.WindowSize.Width - 1 } catch {}
    Write-Host ("`r" + (" " * $width) + "`r") -NoNewline
  }
  Write-Status "[ OK ]" "Green" ("PostgreSQL 已就绪（127.0.0.1:{0}，用时 {1}s）" -f $port, [int]((Get-Date) - $begin).TotalSeconds)
}

function Stop-Pg {
  if ($Quiet) {
    # 和 start 一样放进独立的隐藏进程：窗口被强关、调用方被杀时，pg_ctl 仍然能把库正常关完
    $proc = Start-Process -FilePath "$bin\pg_ctl.exe" -ArgumentList "-D `"$data`" -m fast -w stop" -WindowStyle Hidden -Wait -PassThru
    # 数据库本来就没在运行时 pg_ctl 返回非 0，对「停止」来说算成功
    if ($proc.ExitCode -ne 0 -and (Test-Ready)) { exit 1 }
    exit 0
  }
  & "$bin\pg_ctl.exe" -D $data stop -m fast
}

switch ($Action) {
  "start" { Start-Pg }
  "stop" { Stop-Pg }
  "restart" {
    Stop-Pg
    Start-Pg
  }
  "status" {
    & "$bin\pg_ctl.exe" -D $data status
  }
}
