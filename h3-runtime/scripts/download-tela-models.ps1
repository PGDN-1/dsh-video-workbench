param(
  [int]$Jobs = 2,
  [int]$Connections = 12,
  [switch]$Foreground,
  [string]$Root = $(if ($env:H3_ROOT) { $env:H3_ROOT } else { Split-Path -Parent $PSScriptRoot })
)
$ErrorActionPreference = 'Stop'
$root = $Root
$models = Join-Path $root 'models'
$aria = Join-Path $root 'tools\aria2\aria2-1.37.0-win-64bit-build1\aria2c.exe'
$logDir = Join-Path $root 'logs\tela-models'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# filenames follow Tela's recommended names; targets are under the shared ComfyUI model paths.
$manifest = @(
  [ordered]@{ key='fl2va';        target='diffusion_models\MiniMax-H3\tela-minimax-h3-fl2va-int4.safetensors';  size=11773627872; url='https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-fl2va-int4.safetensors' }
  [ordered]@{ key='ref2va';       target='diffusion_models\MiniMax-H3\tela-minimax-h3-ref2va-int4.safetensors'; size=11773627872; url='https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-ref2va-int4.safetensors' }
  [ordered]@{ key='text32b';      target='text_encoders\tela-qwen3vl_32b_minimax_h3_int4.safetensors';         size=14725124160; url='https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors' }
  [ordered]@{ key='video_vae';    target='vae\minimax_h3_video_vae_int8_convrot.safetensors';                 size=2811065184;  url='https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors' }
  # Tela's examples and the Comfy-Org H3 package use the *_v1_bf16 Pika adapters
  # (NOT the separate Pika-Labs comfy_bf16 conversion meant for native Comfy H3 nodes).
  [ordered]@{ key='pika_fl2va';   target='loras\MiniMax-H3\pika_h3_flex_fl2va_v1_bf16.safetensors';          size=1956172304;  url='https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_fl2va_v1_bf16.safetensors' }
  [ordered]@{ key='pika_ref2va';  target='loras\MiniMax-H3\pika_h3_flex_ref2va_v1_bf16.safetensors';         size=1956172304;  url='https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_ref2va_v1_bf16.safetensors' }
  # h3_character_swap_v1.5.safetensors is already complete at models\loras\ (flat), reused by Tela as-is.
  [ordered]@{ key='upscaler';     target='latent_upscale_models\h3_upscaler_lms_v0.1.safetensors';              size=690000000;   url='https://hf-mirror.com/Alissonerdx/Minimax-H3-ComfyUI/resolve/main/latent_upscaler/h3_upscaler_lms_v0.1.safetensors' }
)

$inputFile = Join-Path $logDir 'aria-input.txt'
$lines = New-Object System.Collections.Generic.List[string]
foreach ($m in $manifest) {
  $dest = Join-Path $models $m.target
  New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
  $lines.Add("$($m.url)")
  $lines.Add("  dir=$(Split-Path $dest)")
  $lines.Add("  out=$(Split-Path $dest -Leaf)")
  $lines.Add("  continue=true")
}
Set-Content -LiteralPath $inputFile -Value $lines -Encoding UTF8

$logOut = Join-Path $logDir 'aria2.out.log'
$logErr = Join-Path $logDir 'aria2.err.log'
$args = @(
  "-i", "`"$inputFile`"", "-j", "$Jobs", "-x", "$Connections", "-s", "$Connections", "-k", '1M',
  '--min-split-size=1M', '--max-connection-per-server=16', '--max-concurrent-downloads=2',
  '--continue=true', '--allow-overwrite=false', '--auto-file-renaming=false',
  '--file-allocation=none', '--remote-time=true', '--summary-interval=20',
  '--console-log-level=notice', '--user-agent=Mozilla/5.0', '--retry-wait=8', '--max-tries=8'
)
$proc = Start-Process -FilePath $aria -ArgumentList $args -PassThru -WindowStyle Hidden -RedirectStandardOutput $logOut -RedirectStandardError $logErr
Set-Content -LiteralPath (Join-Path $logDir 'aria.pid') -Value $proc.Id
$started = Get-Date
Write-Output "aria2 started pid=$($proc.Id) at $($started.ToString('s'))"

if (-not $Foreground) {
  $statusPath = Join-Path $logDir 'status.json'
  while (-not $proc.HasExited) {
    Start-Sleep -Seconds 8
    $rows = foreach ($m in $manifest) {
      $dest = Join-Path $models $m.target
      $bytes = if (Test-Path -LiteralPath $dest) { (Get-Item -LiteralPath $dest).Length } else { 0 }
      $ctrl = Test-Path -LiteralPath ($dest + '.aria2')
      $done = (-not $ctrl) -and ($bytes -ge [double]$m.size * 0.97)
      # aria2 preallocates the final sparse file; bytes is the advertised size, not downloaded bytes.
      [ordered]@{ key=$m.key; target=$m.target; bytes=[double]$bytes; targetSize=[double]$m.size; active=$ctrl; done=$done }
    }
    $state = [ordered]@{ pid=$proc.Id; updated=(Get-Date).ToString('s'); elapsedSec=[math]::Round(((Get-Date)-$started).TotalSeconds,0); items=$rows }
    Set-Content -LiteralPath $statusPath -Value ($state | ConvertTo-Json -Depth 6) -Encoding UTF8
  }
  $code = $proc.ExitCode
  $rows = foreach ($m in $manifest) {
    $dest = Join-Path $models $m.target
    $bytes = if (Test-Path -LiteralPath $dest) { (Get-Item -LiteralPath $dest).Length } else { 0 }
    $done = (-not (Test-Path -LiteralPath ($dest + '.aria2'))) -and ($bytes -ge [double]$m.size * 0.97)
    [ordered]@{ key=$m.key; target=$m.target; bytes=[double]$bytes; targetSize=[double]$m.size; active=$false; done=$done }
  }
  $state = [ordered]@{ pid=$proc.Id; finished=$true; exitCode=$code; updated=(Get-Date).ToString('s'); elapsedSec=[math]::Round(((Get-Date)-$started).TotalSeconds,0); items=$rows }
  Set-Content -LiteralPath $statusPath -Value ($state | ConvertTo-Json -Depth 6) -Encoding UTF8
  Write-Output "aria2 finished exit=$code elapsed=$($state.elapsedSec)s"
}
