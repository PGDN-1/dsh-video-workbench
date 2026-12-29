param([string]$Root = $(if ($env:H3_ROOT) { $env:H3_ROOT } else { Split-Path -Parent $PSScriptRoot }))
$ErrorActionPreference = 'Continue'
$OutputEncoding = [Console]::OutputEncoding = [Text.Encoding]::UTF8
$logDir = Join-Path $Root 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'download-models.log'
function Log([string]$m) {
    $line = '[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $m
    Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}
$items = @(
    @{ Rel='diffusion_models\MiniMax-H3-FL2VA-Pruned-Q3_K_M.gguf'; Url='https://hf-mirror.com/Abiray/MiniMax-H3-Pruned-GGUF/resolve/main/MiniMax-H3-FL2VA-Pruned-Q3_K_M.gguf'; Min=8490MB },
    @{ Rel='diffusion_models\MiniMax-H3-Ref2VA-Pruned-Q3_K_M.gguf'; Url='https://hf-mirror.com/Abiray/MiniMax-H3-Pruned-GGUF/resolve/main/MiniMax-H3-Ref2VA-Pruned-Q3_K_M.gguf'; Min=8490MB },
    @{ Rel='loras\minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors'; Url='https://hf-mirror.com/lightx2v/Minimax-h3-Turbo/resolve/main/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors'; Min=1865MB },
    @{ Rel='loras\minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors'; Url='https://hf-mirror.com/lightx2v/Minimax-h3-Turbo/resolve/main/minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors'; Min=1865MB },
    @{ Rel='text_encoders\qwen3vl_4b_fp8_scaled.safetensors'; Url='https://hf-mirror.com/ChrisColeTech/minimax-h3-turbo-GGUF/resolve/main/split/text_encoders/qwen3vl_4b_fp8_scaled.safetensors'; Min=4999MB },
    @{ Rel='vae\minimax_h3_video_vae_fp16.safetensors'; Url='https://hf-mirror.com/ChrisColeTech/minimax-h3-turbo-GGUF/resolve/main/split/vae/minimax_h3_video_vae_fp16.safetensors'; Min=4966MB },
    @{ Rel='vae\minimax_h3_audio_vae_fp32.safetensors'; Url='https://hf-mirror.com/ChrisColeTech/minimax-h3-turbo-GGUF/resolve/main/split/vae/minimax_h3_audio_vae_fp32.safetensors'; Min=577MB }
)
Log "download batch start pid=$PID; root=$Root"
foreach ($it in $items) {
    $out = Join-Path $Root ('models\' + $it.Rel)
    New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
    $ok = $false
    for ($try = 1; $try -le 40; $try++) {
        if (Test-Path -LiteralPath $out) {
            $len = (Get-Item -LiteralPath $out).Length
            if ($len -ge $it.Min) { $ok = $true; break }
            if ($len -eq 0) { Remove-Item -LiteralPath $out -Force }
        }
        $before = if (Test-Path -LiteralPath $out) { (Get-Item -LiteralPath $out).Length } else { 0 }
        Log ("START try={0} {1} have={2:N1}MB" -f $try, $it.Rel, ($before/1MB))
        $res = & curl.exe -L --fail --show-error --connect-timeout 25 --speed-time 30 --speed-limit 50000 --max-time 1200 -A 'Mozilla/5.0' -C - ($it.Url + '?download=true') -o $out -w 'curl_http=%{http_code} this=%{size_download} speed=%{speed_download}' 2>> (Join-Path $logDir 'curl-errors.log')
        $code = $LASTEXITCODE
        $after = if (Test-Path -LiteralPath $out) { (Get-Item -LiteralPath $out).Length } else { 0 }
        Log ("END   try={0} exit={1} got={2:N1}MB after={3:N1}MB {4}" -f $try, $code, ($after/1MB), ($after/1MB), ($res -join ' '))
        if ($after -ge $it.Min) { $ok = $true; break }
        if ($code -eq 33 -or $code -eq 416) { Remove-Item -LiteralPath $out -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Seconds 2
    }
    if (-not $ok) { Log ("FAILED {0}" -f $it.Rel); exit 2 }
}
Log 'download batch complete'
