param([string]$Root = $(if ($env:H3_ROOT) { $env:H3_ROOT } else { Split-Path -Parent $PSScriptRoot }))
$ErrorActionPreference = 'Continue'
$OutputEncoding = [Console]::OutputEncoding = [Text.Encoding]::UTF8
$logDir = Join-Path $Root 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'download-parallel.log'
function Log([string]$m) { Add-Content -LiteralPath $log -Value ('[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $m) -Encoding UTF8 }
$items = @(
    @{ Key='fl2va'; Rel='diffusion_models\MiniMax-H3-FL2VA-Pruned-Q3_K_M.gguf'; Url='https://hf-mirror.com/Abiray/MiniMax-H3-Pruned-GGUF/resolve/main/MiniMax-H3-FL2VA-Pruned-Q3_K_M.gguf'; Min=8490.0 },
    @{ Key='ref2va'; Rel='diffusion_models\MiniMax-H3-Ref2VA-Pruned-Q3_K_M.gguf'; Url='https://hf-mirror.com/Abiray/MiniMax-H3-Pruned-GGUF/resolve/main/MiniMax-H3-Ref2VA-Pruned-Q3_K_M.gguf'; Min=8490.0 },
    @{ Key='lora_fl2v'; Rel='loras\minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors'; Url='https://hf-mirror.com/lightx2v/Minimax-h3-Turbo/resolve/main/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors'; Min=1865.0 },
    @{ Key='lora_ref2v'; Rel='loras\minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors'; Url='https://hf-mirror.com/lightx2v/Minimax-h3-Turbo/resolve/main/minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors'; Min=1865.0 },
    @{ Key='text_encoder'; Rel='text_encoders\qwen3vl_4b_fp8_scaled.safetensors'; Url='https://hf-mirror.com/ChrisColeTech/minimax-h3-turbo-GGUF/resolve/main/split/text_encoders/qwen3vl_4b_fp8_scaled.safetensors'; Min=4999.0 },
    @{ Key='video_vae'; Rel='vae\minimax_h3_video_vae_fp16.safetensors'; Url='https://hf-mirror.com/ChrisColeTech/minimax-h3-turbo-GGUF/resolve/main/split/vae/minimax_h3_video_vae_fp16.safetensors'; Min=4966.0 },
    @{ Key='audio_vae'; Rel='vae\minimax_h3_audio_vae_fp32.safetensors'; Url='https://hf-mirror.com/ChrisColeTech/minimax-h3-turbo-GGUF/resolve/main/split/vae/minimax_h3_audio_vae_fp32.safetensors'; Min=577.0 }
)
Log "parallel batch start pid=$PID"
$procs = @{}
foreach ($it in $items) {
    $out = Join-Path $Root ('models\' + $it.Rel)
    New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
    $it.Out = $out
    if ((Test-Path -LiteralPath $out) -and ((Get-Item -LiteralPath $out).Length / 1MB -ge $it.Min)) { Log ("SKIP complete {0}" -f $it.Key); continue }
    if ((Test-Path -LiteralPath $out) -and (Get-Item -LiteralPath $out).Length -eq 0) { Remove-Item -LiteralPath $out -Force }
    $err = Join-Path $logDir ("curl-$($it.Key).log")
    $args = @('-L','--fail','--silent','--show-error','--connect-timeout','25','--speed-time','60','--speed-limit','30000','--max-time','2400','-A','Mozilla/5.0','-C','-',($it.Url + '?download=true'),'-o',$out)
    $p = Start-Process -FilePath 'curl.exe' -ArgumentList $args -WindowStyle Hidden -RedirectStandardError $err -PassThru
    $procs[$it.Key] = $p
    Log ("START {0} pid={1}" -f $it.Key, $p.Id)
}
while ($procs.Count -gt 0) {
    Start-Sleep -Seconds 5
    foreach ($key in @($procs.Keys)) {
        $it = $items | Where-Object { $_.Key -eq $key } | Select-Object -First 1
        $p = $procs[$key]
        $p.Refresh()
        if (-not $p.HasExited) { continue }
        $len = if (Test-Path -LiteralPath $it.Out) { (Get-Item -LiteralPath $it.Out).Length / 1MB } else { 0 }
        if ($len -ge $it.Min) { Log ("DONE {0} {1:N1}MB" -f $key, $len); $procs.Remove($key); continue }
        Log ("RETRY {0} got={1:N1}MB exit={2}" -f $key, $len, $p.ExitCode)
        if ($p.ExitCode -eq 33 -or $p.ExitCode -eq 416) {
            if ($len -ge ($it.Min - 20)) { Log ("DONE-416 {0} {1:N1}MB" -f $key, $len); $procs.Remove($key); continue }
            Remove-Item -LiteralPath $it.Out -Force -ErrorAction SilentlyContinue
        }
        Start-Sleep -Seconds 2
        $err = Join-Path $logDir ("curl-$key.log")
        $args = @('-L','--fail','--silent','--show-error','--connect-timeout','25','--speed-time','60','--speed-limit','30000','--max-time','2400','-A','Mozilla/5.0','-C','-',($it.Url + '?download=true'),'-o',$it.Out)
        $np = Start-Process -FilePath 'curl.exe' -ArgumentList $args -WindowStyle Hidden -RedirectStandardError $err -PassThru
        $procs[$key] = $np
        Log ("RESTART {0} pid={1}" -f $key, $np.Id)
    }
}
Log 'parallel batch complete'
