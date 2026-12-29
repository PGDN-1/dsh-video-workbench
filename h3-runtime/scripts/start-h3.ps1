#requires -Version 5.1
param(
    [int]$ComfyPort = 8188,
    [int]$StudioPort = 8790
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $Root 'logs'
$ComfyRoot = if ($env:H3_COMFY_ROOT) { $env:H3_COMFY_ROOT } else { Join-Path $HOME 'ComfyUI_windows_portable' }
$ComfyPython = Join-Path $ComfyRoot 'python_embeded\python.exe'
$ComfyMain = Join-Path $ComfyRoot 'ComfyUI\main.py'
$ExtraTemplate = Join-Path $Root 'config\extra_model_paths.yaml'
$StudioDir = Join-Path $Root 'h3_studio'
$StudioPy = Join-Path $StudioDir 'server.py'
$Python = if ($env:H3_PYTHON) {
    $env:H3_PYTHON
} else {
    $cmd = Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { $cmd.Source } else { '' }
}
$DshPort = if ($env:DSH_PORT) { [int]$env:DSH_PORT } else { 11096 }
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
# Models can live on another drive. Resolve the template to a runtime YAML so
# no machine-specific absolute path has to be committed to the repository.
$ModelDir = if ($env:H3_MODEL_DIR) { $env:H3_MODEL_DIR } else { Join-Path $Root 'models' }
$ExtraYaml = Join-Path $LogDir 'extra_model_paths.runtime.yaml'
if (-not (Test-Path -LiteralPath $ExtraTemplate)) { throw "Required path is missing: $ExtraTemplate" }
$yaml = Get-Content -LiteralPath $ExtraTemplate -Raw
$modelBase = ($ModelDir -replace '\\', '/')
Set-Content -LiteralPath $ExtraYaml -Value $yaml.Replace('__H3_MODELS_DIR__', $modelBase) -Encoding UTF8
$ComfyPidFile = Join-Path $LogDir 'comfyui.pid'
$StudioPidFile = Join-Path $LogDir 'h3-studio.pid'

function Test-Port {
    param([int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(600)) { return $false }
        $client.EndConnect($iar)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Test-Url {
    param([string]$Url, [int]$TimeoutSec = 2)
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Wait-Http {
    param([string]$Url, [int]$Seconds, [string]$Label)
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-Url $Url 2) { return $true }
        Start-Sleep -Milliseconds 1200
    }
    Write-Host "[FAIL] $Label did not become ready within $Seconds seconds." -ForegroundColor Red
    return $false
}

Write-Host '=== MiniMax H3 Studio launcher ===' -ForegroundColor Cyan

# Tela on the 16 GB host: keep a modest explicit RAM budget so the decode
# headroom check still passes when Windows + ComfyUI already use most RAM.
if (-not $env:TELA_RAM_BUDGET) { $env:TELA_RAM_BUDGET = '10gb' }
if (-not $env:TELA_PRELOAD_CODECS) { $env:TELA_PRELOAD_CODECS = 'off' }
if (-not $env:TELA_CACHE) {
    $telaCache = Join-Path $Root 'cache\tela'
    New-Item -ItemType Directory -Force -Path $telaCache | Out-Null
    $env:TELA_CACHE = $telaCache
}
# Tela's image-to-video reference preprocessing invokes ffprobe to inspect
# the first/last frame. The drawai FFmpeg bundle ships ffmpeg.exe only, so
# keep a standalone ffprobe in tools and point Tela at it explicitly.
if (-not $env:TELA_FFPROBE) {
    $ffprobe = Join-Path $Root 'tools\ffprobe.exe'
    if (Test-Path $ffprobe) { $env:TELA_FFPROBE = $ffprobe }
}
if (-not $env:TELA_FFMPEG) {
    $ffmpeg = Join-Path $Root 'tools\ffmpeg.exe'
    if (Test-Path $ffmpeg) { $env:TELA_FFMPEG = $ffmpeg }
}

# 1. ComfyUI (H3 engine)
if (Test-Port $ComfyPort) {
    Write-Host "[OK] ComfyUI is already listening on port $ComfyPort."
} else {
    foreach ($p in @($ComfyPython, $ComfyMain, $ExtraYaml)) {
        if (-not (Test-Path $p)) { throw "Required path is missing: $p" }
    }
    $comfyArgs = @(
        '-u', '-s', '.\ComfyUI\main.py',
        '--windows-standalone-build',
        '--listen', '127.0.0.1',
        '--port', "$ComfyPort",
        '--disable-auto-launch',
        '--disable-comfy-compiler',
        '--extra-model-paths-config', $ExtraYaml
    )
    $comfyOut = Join-Path $LogDir 'comfyui.out.log'
    $comfyErr = Join-Path $LogDir 'comfyui.err.log'
    Write-Host 'Starting ComfyUI...'
    $comfy = Start-Process -FilePath $ComfyPython -ArgumentList $comfyArgs -WorkingDirectory $ComfyRoot -RedirectStandardOutput $comfyOut -RedirectStandardError $comfyErr -WindowStyle Hidden -PassThru
    Set-Content -Path $ComfyPidFile -Value $comfy.Id -Encoding ASCII
    if (-not (Wait-Http "http://127.0.0.1:$ComfyPort/system_stats" 180 'ComfyUI')) {
        if (Test-Path $comfyErr) { Get-Content $comfyErr -Tail 15 }
        exit 1
    }
    Write-Host "[OK] ComfyUI started (PID $($comfy.Id))."
}

# 2. H3 Studio backend + static UI
if (Test-Port $StudioPort) {
    Write-Host "[OK] H3 Studio is already listening on port $StudioPort."
} else {
    if (-not (Test-Path $StudioPy)) { throw "Required path is missing: $StudioPy" }
    if (-not (Test-Path $Python)) { throw "Python is missing: $Python" }
    $studioOut = Join-Path $LogDir 'h3-studio.out.log'
    $studioErr = Join-Path $LogDir 'h3-studio.err.log'
    Write-Host 'Starting H3 Studio...'
    $studio = Start-Process -FilePath $Python -ArgumentList @($StudioPy) -WorkingDirectory $StudioDir -RedirectStandardOutput $studioOut -RedirectStandardError $studioErr -WindowStyle Hidden -PassThru
    Set-Content -Path $StudioPidFile -Value $studio.Id -Encoding ASCII
    if (-not (Wait-Http "http://127.0.0.1:$StudioPort/api/health" 40 'H3 Studio')) {
        if (Test-Path $studioErr) { Get-Content $studioErr -Tail 20 }
        exit 1
    }
    Write-Host "[OK] H3 Studio started (PID $($studio.Id))."
}

# 3. Report readiness
try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:$StudioPort/api/health" -UseBasicParsing -TimeoutSec 5
    $loraCount = @($health.loras).Count
    Write-Host ("Models ready: {0}; complete LoRAs: {1}" -f $health.models_ready, $loraCount)
    if ($health.mode_status) {
        $health.mode_status.PSObject.Properties | ForEach-Object {
            Write-Host ("  mode {0}: ready={1}" -f $_.Name, $_.Value.ready)
        }
    }
} catch {
    Write-Host "[WARN] Could not read /api/health: $($_.Exception.Message)" -ForegroundColor Yellow
}

if (Test-Port $DshPort) {
    Write-Host "[OK] DSH is running at http://127.0.0.1:$DshPort"
    Write-Host 'Open DSH -> Video Workbench -> H3 Studio. Use Import/Post-process buttons there.'
} else {
    Write-Host "[WARN] DSH is not listening on $DshPort (override with DSH_PORT). Start DSH Desktop, then open Video Workbench -> H3 Studio." -ForegroundColor Yellow
}
Write-Host "Standalone UI (generate + drafts only): http://127.0.0.1:$StudioPort/"
Write-Host 'Done.'
