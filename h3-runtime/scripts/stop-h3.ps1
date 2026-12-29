#requires -Version 5.1
param()
$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $Root 'logs'

function Test-Port {
    param([int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(600)) { return $false }
        $client.EndConnect($iar)
        return $true
    } catch { return $false } finally { $client.Close() }
}

function Stop-FromPidFile {
    param([string]$PidFile, [string]$Label, [string]$MustMatch)
    if (-not (Test-Path -LiteralPath $PidFile)) {
        Write-Host "[--] $Label PID file not found; leaving processes untouched."
        return
    }
    $raw = (Get-Content -LiteralPath $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    $procId = 0
    if (-not [int]::TryParse([string]$raw, [ref]$procId) -or $procId -le 0) {
        Write-Host "[WARN] $Label PID file is invalid; removing it."
        Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
        return
    }
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    if (-not $proc) {
        Write-Host "[--] $Label PID $procId is not running; removing stale PID file."
        Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
        return
    }
    $cmd = [string]$proc.CommandLine
    if ($cmd -notmatch $MustMatch) {
        Write-Host "[WARN] PID $procId no longer matches $Label; refusing to stop it." -ForegroundColor Yellow
        Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
        return
    }
    try {
        Stop-Process -Id $procId -Force -ErrorAction Stop
        Write-Host "[OK] Stopped $Label (PID $procId)."
    } catch {
        Write-Host "[FAIL] Could not stop $Label PID $procId : $($_.Exception.Message)" -ForegroundColor Red
    }
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
}

Write-Host '=== MiniMax H3 Studio stopper ===' -ForegroundColor Cyan
# Only stops the H3 Studio and ComfyUI processes recorded by start-h3.ps1.
# DSH, browsers, model downloaders and the video workbench are left running.
Stop-FromPidFile -PidFile (Join-Path $LogDir 'h3-studio.pid') -Label 'H3 Studio' -MustMatch 'h3_studio[\\/]+server\.py'
Stop-FromPidFile -PidFile (Join-Path $LogDir 'comfyui.pid') -Label 'ComfyUI' -MustMatch 'ComfyUI[\\/]+main\.py'
Start-Sleep -Milliseconds 800
if (Test-Port 8790) { Write-Host '[INFO] Port 8790 is still in use by another process.' -ForegroundColor Yellow }
if (Test-Port 8188) { Write-Host '[INFO] Port 8188 is still in use by another process.' -ForegroundColor Yellow }
Write-Host 'Done.'
