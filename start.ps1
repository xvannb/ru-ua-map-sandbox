param(
  [int]$Port = 4173,
  [switch]$NoBrowser,
  [int]$AutoExitSeconds = 0
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

Write-Host '============================================================' -ForegroundColor DarkGray
Write-Host '  俄乌冲突历史态势地图沙盘 (ru-ua-map-sandbox v2.0) 本地启动器' -ForegroundColor Yellow
Write-Host '============================================================' -ForegroundColor DarkGray

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[错误] 未检测到 Node.js，请先安装 Node.js 18+ 后重试。' -ForegroundColor Red
  exit 1
}

# Lightweight non-blocking startup sync check (strict <= 7s budget, skips silently offline or when dirty)
function Invoke-GitWithTimeout([string[]]$GitArgs, [int]$TimeoutMs = 4500) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = 'git'
  $psi.Arguments = ($GitArgs -join ' ')
  $psi.WorkingDirectory = $RootDir
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo = $psi
  try {
    [void]$proc.Start()
    if (-not $proc.WaitForExit($TimeoutMs)) {
      try { $proc.Kill() } catch {}
      return @{ Ok = $false; TimedOut = $true; Stdout = '' }
    }
    $out = $proc.StandardOutput.ReadToEnd()
    return @{ Ok = ($proc.ExitCode -eq 0); TimedOut = $false; Stdout = $out.Trim() }
  } catch {
    return @{ Ok = $false; TimedOut = $false; Stdout = '' }
  } finally {
    $proc.Dispose()
  }
}

function Try-FastStartupSync {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { return }
  if (-not (Test-Path (Join-Path $RootDir '.git'))) { return }

  $statusRes = Invoke-GitWithTimeout @('status', '--porcelain') 1500
  if (-not $statusRes.Ok -or $statusRes.Stdout.Length -gt 0) {
    Write-Host '[追更] 本地工作区有未提交改动，跳过启动自动拉取。' -ForegroundColor DarkGray
    return
  }

  $fetchRes = Invoke-GitWithTimeout @('fetch', 'origin', 'main', '--quiet') 4000
  if (-not $fetchRes.Ok) {
    Write-Host '[追更] 远端探测超时或离线，直接使用本地离线数据启动。' -ForegroundColor DarkGray
    return
  }

  $aheadRes = Invoke-GitWithTimeout @('rev-list', '--count', 'HEAD..origin/main') 1500
  $aheadCount = 0
  if ($aheadRes.Ok) { [void][int]::TryParse($aheadRes.Stdout, [ref]$aheadCount) }

  if ($aheadCount -gt 0) {
    Write-Host "[追更] 发现远端有 $aheadCount 条更新，正在快速同步 (git pull --ff-only)..." -ForegroundColor Cyan
    $pullRes = Invoke-GitWithTimeout @('pull', '--ff-only', 'origin', 'main') 3500
    if ($pullRes.Ok) {
      # Refresh dist/data/ from public/data/ immediately so served bundle reflects latest frontline
      $pubData = Join-Path $RootDir 'public\data'
      $distData = Join-Path $RootDir 'dist\data'
      if ((Test-Path $pubData) -and (Test-Path (Join-Path $RootDir 'dist'))) {
        if (-not (Test-Path $distData)) { New-Item -ItemType Directory -Path $distData -Force | Out-Null }
        Copy-Item -Path (Join-Path $pubData '*.json') -Destination $distData -Force -ErrorAction SilentlyContinue
        if (Test-Path (Join-Path $pubData 'geo')) {
          $distGeo = Join-Path $distData 'geo'
          if (-not (Test-Path $distGeo)) { New-Item -ItemType Directory -Path $distGeo -Force | Out-Null }
          Copy-Item -Path (Join-Path $pubData 'geo\*.geojson') -Destination $distGeo -Force -ErrorAction SilentlyContinue
        }
      }
      Write-Host '[追更] 已自动同步至云端最新战线快照。' -ForegroundColor Green
    } else {
      Write-Host '[追更] 自动快进拉取未完成，继续使用本地缓存启动。' -ForegroundColor DarkYellow
    }
  }
}

Try-FastStartupSync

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
