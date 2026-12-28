param(
  [int]$Port = 4173,
  [switch]$NoBrowser,
  [int]$AutoExitSeconds = 0
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

Write-Host '============================================================' -ForegroundColor DarkGray
Write-Host '  俄乌冲突历史态势地图沙盘 (ru-ua-map-sandbox) 本地启动器' -ForegroundColor Yellow
Write-Host '============================================================' -ForegroundColor DarkGray

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[错误] 未检测到 Node.js，请先安装 Node.js 18+ 后重试。' -ForegroundColor Red
  exit 1
}

if (-not (Test-Path (Join-Path $RootDir 'node_modules'))) {
  Write-Host '[准备] 未检测到 node_modules，正在安装依赖...' -ForegroundColor Cyan
  & npm install
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

if (-not (Test-Path (Join-Path $RootDir 'dist\index.html'))) {
  Write-Host '[构建] 首次启动，正在构建生产预览包 (npm run build)...' -ForegroundColor Cyan
  & npm run build
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

# Find free port starting from requested $Port
function Find-FreePort([int]$StartPort) {
  for ($p = $StartPort; $p -lt ($StartPort + 30); $p++) {
    $listener = $null
    try {
      $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $p)
      $listener.Start()
      $listener.Stop()
      return $p
    } catch {
      if ($listener) { try { $listener.Stop() } catch {} }
    }
  }
  throw "无法在 $StartPort..$($StartPort + 29) 范围内找到可用端口"
}

$BoundPort = Find-FreePort $Port
$Url = "http://127.0.0.1:$BoundPort/"
$ServeScript = Join-Path $RootDir 'scripts\serve-dist.mjs'

Write-Host "[启动] 正在启动本地离线服务 -> $Url" -ForegroundColor Green

$ServerProc = Start-Process -FilePath 'node' `
  -ArgumentList @("`"$ServeScript`"", '--port', "$BoundPort") `
  -WorkingDirectory $RootDir `
  -NoNewWindow `
  -PassThru

try {
  # Wait until server responds HTTP 200 (max 15s)
  $Ready = $false
  $Deadline = (Get-Date).AddSeconds(15)
  while ((Get-Date) -lt $Deadline) {
    if ($ServerProc.HasExited) {
      throw "本地预览进程异常退出（退出码：$($ServerProc.ExitCode)）"
    }
    try {
      $Resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
      if ($Resp.StatusCode -eq 200) {
        $Ready = $true
        break
      }
    } catch {
      Start-Sleep -Milliseconds 250
    }
  }

  if (-not $Ready) {
    throw "本地服务在 15 秒内未就绪：$Url"
  }

  Write-Host "[就绪] 服务已运行（PID: $($ServerProc.Id)）：$Url" -ForegroundColor Green

  if (-not $NoBrowser) {
    Write-Host '[打开] 正在调用系统默认浏览器打开沙盘...' -ForegroundColor Cyan
    Start-Process $Url
  }

  if ($AutoExitSeconds -gt 0) {
    Write-Host "[自动测试] 将在 $AutoExitSeconds 秒后优雅关闭服务..." -ForegroundColor DarkYellow
    Start-Sleep -Seconds $AutoExitSeconds
  } else {
    Write-Host ''
    Write-Host '提示：按 Ctrl+C 或直接关闭本窗口即可立即停止服务并释放端口（无残留进程）。' -ForegroundColor Gray
    Wait-Process -Id $ServerProc.Id
  }
} finally {
  if ($ServerProc -and (-not $ServerProc.HasExited)) {
    Write-Host "[清理] 正在停止本地服务进程 (PID: $($ServerProc.Id))..." -ForegroundColor Yellow
    Stop-Process -Id $ServerProc.Id -Force -ErrorAction SilentlyContinue
    $ServerProc.WaitForExit(3000) | Out-Null
  }
  Write-Host '[完成] 本地服务已干净退出，端口已释放。' -ForegroundColor Green
}
