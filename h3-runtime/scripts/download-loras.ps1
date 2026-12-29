param([string]$Root = $(if ($env:H3_ROOT) { $env:H3_ROOT } else { Split-Path -Parent $PSScriptRoot }))
$ErrorActionPreference = 'Continue'
$OutputEncoding = [Console]::OutputEncoding = [Text.Encoding]::UTF8
$logDir = Join-Path $Root 'logs'
$dir = Join-Path $Root 'models\loras'
New-Item -ItemType Directory -Force -Path $logDir, $dir | Out-Null
$aria = Join-Path $Root 'tools\aria2\aria2-1.37.0-win-64bit-build1\aria2c.exe'
$log = Join-Path $logDir 'download-loras.log'
function Log([string]$m) { Add-Content -LiteralPath $log -Value ('[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $m) -Encoding UTF8 }

if (-not (Test-Path -LiteralPath $aria)) { Log "ERROR aria2 missing: $aria"; exit 1 }

$items = @(
    @{ Key='realism'; File='h3-realism-people-t2v-i2v-r2v.safetensors'; Url='https://hf-mirror.com/fal/MiniMax-H3-Realism-People-LoRA/resolve/main/h3-realism-people-t2v-i2v-r2v.safetensors'; Min=124.0 },
    @{ Key='motion'; File='minimax_h3_motion_adapter_pilot_r16.safetensors'; Url='https://hf-mirror.com/MATLOWAI/MiniMax-H3-Motion-Adapter/resolve/main/minimax_h3_motion_adapter_pilot_r16.safetensors'; Min=59.0 },
    @{ Key='spatial'; File='wushu_spatial_physics_clean_3000_pruned.safetensors'; Url='https://hf-mirror.com/Jojocodex/minimax-h3-spatial-physics-lora/resolve/main/wushu_spatial_physics_clean_3000_pruned.safetensors'; Min=147.0 },
    @{ Key='camera'; File='camera_motion_h3_lora_v1_3000_pruned.safetensors'; Url='https://hf-mirror.com/Jojocodex/minimax-h3-Camera-Motion-lora/resolve/main/camera_motion_h3_lora_v1_3000_pruned.safetensors'; Min=147.0 },
    # Local filename uses an underscore: aria2 receives --out via Start-Process,
    # whose argument array is space-joined and cannot carry a bare filename with spaces.
    @{ Key='astro'; File='Astro_nsfw.safetensors'; Url='https://hf-mirror.com/RunningHubAI/rh-minimax-h3-astro-nsfw-lora/resolve/main/Astro%20nsfw.safetensors'; Min=283.0 },
    @{ Key='singularity'; File='H3_Singularity_V3_Enhance_R32_BF16.safetensors'; Url='https://hf-mirror.com/t8star/Minimax-h3_Singularity_V3_Loras/resolve/main/H3_Singularity_V3_Enhance_R32_BF16.safetensors'; Min=294.0 },
    @{ Key='aftermidnight'; File='AfterMidnight_ref2va_h3_sexytime_rank64-v1.2.safetensors'; Url='https://hf-mirror.com/SexGod1979/AfterMidnight-MiniMax-H3-NSFW/resolve/main/AfterMidnight_ref2va_h3_sexytime_rank64-v1.2.safetensors'; Min=1135.0 }
)

Log "LoRA batch start pid=$PID"
foreach ($it in $items) {
    $out = Join-Path $dir $it.File
    $ctrl = $out + '.aria2'
    if ((Test-Path -LiteralPath $out) -and ((Get-Item -LiteralPath $out).Length / 1MB -ge $it.Min)) {
        Log ("SKIP complete {0}" -f $it.Key)
        continue
    }
    # A partial file without aria2 control data cannot be resumed reliably.
    if ((Test-Path -LiteralPath $out) -and -not (Test-Path -LiteralPath $ctrl)) {
        Remove-Item -LiteralPath $out -Force -ErrorAction SilentlyContinue
    }
    $ok = $false
    for ($try = 1; $try -le 5; $try++) {
        $errLog = Join-Path $logDir ("aria2-lora-$($it.Key).log")
        $args = @(
            '--continue=true', '--max-connection-per-server=4', '--split=8', '--min-split-size=1M',
            '--max-tries=8', '--retry-wait=3', '--connect-timeout=20', '--timeout=60',
            '--lowest-speed-limit=10K', '--file-allocation=none', '--auto-file-renaming=false',
            '--allow-overwrite=true', '--console-log-level=warn', '--summary-interval=30',
            '--dir', $dir, '--out', $it.File, $it.Url
        )
        Log ("START {0} try={1}" -f $it.Key, $try)
        $p = Start-Process -FilePath $aria -ArgumentList $args -WindowStyle Hidden -RedirectStandardOutput $errLog -RedirectStandardError ($errLog + '.err') -PassThru -Wait
        $len = if (Test-Path -LiteralPath $out) { (Get-Item -LiteralPath $out).Length / 1MB } else { 0 }
        Log ("END {0} try={1} exit={2} size={3:N1}MB" -f $it.Key, $try, $p.ExitCode, $len)
        if ($len -ge $it.Min) { $ok = $true; break }
        Start-Sleep -Seconds 3
    }
    if (-not $ok) { Log ("FAILED {0}" -f $it.Key); exit 2 }
    Log ("DONE {0} {1:N1}MB" -f $it.Key, ((Get-Item -LiteralPath $out).Length / 1MB))
}
Log 'LoRA batch complete'
