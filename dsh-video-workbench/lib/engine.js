// Media engine for 视频工作台: ffprobe metadata, frame extraction, RIFE
// interpolation, Real-ESRGAN super-resolution and final FFmpeg encoding.
// Everything runs locally through the bundled portable executables.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const BRIDGE_PREFIX = '/api/video-workbench'

const f = (name) => process.env[name] || ''
const homeDir = os.homedir()
const toolsRoot = f('DSH_VW_TOOLS') || path.join(homeDir, 'VideoWorkbench', 'tools')
const upscaleRoot = path.join(toolsRoot, 'upscale')

export const TOOL_PATHS = {
  ffmpeg: f('DSH_VW_FFMPEG') || path.join(toolsRoot, 'ffmpeg', 'ffmpeg.exe'),
  ffprobe: f('DSH_VW_FFPROBE') || path.join(toolsRoot, 'ffmpeg', 'ffprobe.exe'),
  realesrgan: path.join(upscaleRoot, 'realesrgan-ncnn-vulkan', 'realesrgan-ncnn-vulkan.exe'),
  realesrganModels: path.join(upscaleRoot, 'realesrgan-ncnn-vulkan', 'models'),
  rife: path.join(upscaleRoot, 'rife-ncnn-vulkan', 'rife-ncnn-vulkan.exe'),
  rifeModels: path.join(upscaleRoot, 'rife-ncnn-vulkan'),
  dataDir: f('DSH_VW_DATA_DIR') || path.join(homeDir, 'VideoWorkbench', 'data'),
  gpuId: f('DSH_VW_GPU_ID') || '0',
}
// All tool locations can be overridden independently.  DSH_VW_TOOLS relocates
// the whole tools folder; DSH_VW_DATA_DIR relocates the asset library.
TOOL_PATHS.realesrgan = f('DSH_VW_REALESRGAN') || TOOL_PATHS.realesrgan
TOOL_PATHS.realesrganModels = f('DSH_VW_REALESRGAN_MODELS') || TOOL_PATHS.realesrganModels
TOOL_PATHS.rife = f('DSH_VW_RIFE') || TOOL_PATHS.rife
TOOL_PATHS.rifeModels = f('DSH_VW_RIFE_MODELS') || TOOL_PATHS.rifeModels

export const SR_MODELS = ['realesr-animevideov3', 'realesrgan-x4plus', 'realesrgan-x4plus-anime']
// Only RIFE v4 checkpoints accept the `-n <target frame count>` option this
// pipeline uses; older model folders in the bundle reject that flag.
export const RIFE_MODELS = ['rife-v4.6']
export const RESOLUTIONS = ['auto', '1080p', '1440p', '2160p']
export const ENCODERS = ['libx264', 'libx265', 'h264_nvenc']

const TIER_LONG_SIDE = { '1080p': 1920, '1440p': 2560, '2160p': 3840 }

export const DEFAULT_OPTIONS = {
  superRes: { enabled: true, model: 'realesr-animevideov3', scale: 4, tile: 0 },
  interpolate: { enabled: false, factor: 2, model: 'rife-v4.6' },
  filters: {
    enabled: false,
    brightness: 0,
    contrast: 1,
    saturation: 1,
    gamma: 1,
    sharpen: 0,
    temperature: 0,
  },
  resolution: '1080p',
  encoder: 'libx264',
  crf: 16,
}

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'UserError'
    this.status = status
  }
}

export class CancelledError extends Error {
  constructor(message = '已取消') {
    super(message)
    this.name = 'CancelledError'
  }
}

function clamp(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

export function normalizeOptions(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const sr = src.superRes && typeof src.superRes === 'object' ? src.superRes : {}
  const ip = src.interpolate && typeof src.interpolate === 'object' ? src.interpolate : {}
  const fl = src.filters && typeof src.filters === 'object' ? src.filters : {}

  const srModel = SR_MODELS.includes(sr.model) ? sr.model : 'realesr-animevideov3'
  let srScale = [2, 3, 4].includes(Number(sr.scale)) ? Number(sr.scale) : 4
  if (srModel !== 'realesr-animevideov3') srScale = 4
  const tile = [0, 128, 256, 400].includes(Number(sr.tile)) ? Number(sr.tile) : 0

  return {
    superRes: {
      enabled: Boolean(sr.enabled),
      model: srModel,
      scale: srScale,
      tile,
    },
    interpolate: {
      enabled: Boolean(ip.enabled),
      factor: [2, 3, 4].includes(Number(ip.factor)) ? Number(ip.factor) : 2,
      model: RIFE_MODELS.includes(ip.model) ? ip.model : 'rife-v4.6',
    },
    filters: {
      enabled: Boolean(fl.enabled),
      brightness: clamp(fl.brightness, -1, 1, 0),
      contrast: clamp(fl.contrast, 0.5, 2, 1),
      saturation: clamp(fl.saturation, 0, 3, 1),
      gamma: clamp(fl.gamma, 0.3, 3, 1),
      sharpen: clamp(fl.sharpen, 0, 2, 0),
      temperature: clamp(fl.temperature, -1, 1, 0),
    },
    resolution: RESOLUTIONS.includes(src.resolution) ? src.resolution : 'auto',
    encoder: ENCODERS.includes(src.encoder) ? src.encoder : 'libx264',
    crf: Math.round(clamp(src.crf, 12, 28, 16)),
  }
}

function roundEven(value) {
  return Math.max(2, 2 * Math.round(value / 2))
}

export function targetDims(meta, tier) {
  const long = TIER_LONG_SIDE[tier]
  if (!long) return null
  const short = long * 9 / 16
  const w = Math.max(1, meta.width)
  const h = Math.max(1, meta.height)
  const aspect = w / h
  // 16:9 footage snaps to the exact standard raster (1920x1080, 2560x1440,
  // 3840x2160) instead of losing a row or two to rounding.
  if (Math.abs(aspect - 16 / 9) / (16 / 9) < 0.02) return { w: long, h: roundEven(short) }
  const scale = Math.min(long / Math.max(w, h), short / Math.min(w, h))
  return { w: roundEven(w * scale), h: roundEven(h * scale) }
}

function preScaleDims(target, scale) {
  const up4 = (v) => Math.max(4, Math.ceil(v / 4) * 4)
  return { w: up4(target.w / scale), h: up4(target.h / scale) }
}

function num(v) {
  return String(Number(Number(v).toFixed(4)))
}

export function buildFilterChain(options, scaleTo) {
  const parts = []
  if (scaleTo) parts.push(`scale=${scaleTo.w}:${scaleTo.h}:flags=lanczos`)
  const flt = options.filters
  if (flt.enabled) {
    const t = flt.temperature
    if (Math.abs(t) > 0.002) {
      parts.push(
        `colorbalance=rs=${num(t * 0.10)}:gs=${num(t * 0.02)}:bs=${num(-t * 0.10)}` +
        `:rm=${num(t * 0.06)}:gm=0:bm=${num(-t * 0.06)}` +
        `:rh=${num(t * 0.03)}:gh=0:bh=${num(-t * 0.03)}`,
      )
    }
    parts.push(
      `eq=brightness=${num(flt.brightness)}:contrast=${num(flt.contrast)}` +
      `:saturation=${num(flt.saturation)}:gamma=${num(flt.gamma)}`,
    )
    if (flt.sharpen > 0.002) parts.push(`unsharp=5:5:${num(flt.sharpen)}:5:5:0`)
  }
  parts.push('format=yuv420p')
  return parts.join(',')
}

function encoderArgs(encoder, crf) {
  if (encoder === 'libx265') {
    return [
      '-c:v', 'libx265', '-preset', 'medium', '-crf', String(crf),
      '-tag:v', 'hvc1', '-x265-params', 'log-level=error',
    ]
  }
  if (encoder === 'h264_nvenc') {
    return [
      '-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq',
      '-rc', 'vbr', '-cq', String(crf), '-b:v', '0',
      '-profile:v', 'high', '-spatial-aq', '1',
    ]
  }
  return ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-profile:v', 'high']
}

function formatFps(fps) {
  return String(Math.round(fps * 1e6) / 1e6)
}

function exists(file) {
  try {
    return fs.existsSync(file)
  } catch {
    return false
  }
}

function parseRate(rate) {
  if (typeof rate !== 'string' || !rate) return 0
  const m = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(rate)
  if (m) {
    const den = Number(m[2])
    return den > 0 ? Number(m[1]) / den : 0
  }
  const n = Number(rate)
  return Number.isFinite(n) ? n : 0
}

export function runCapture(exe, args, { timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    let done = false
    let timer = null
    let tmpDir = ''
    let outFile = ''
    let errFile = ''
    let child = null
    const finish = (code) => {
      if (done) return
      done = true
      if (timer) clearTimeout(timer)
      let stdout = ''
      let stderr = ''
      try { stdout = fs.readFileSync(outFile, 'utf8').slice(0, 400000) } catch {}
      try { stderr = fs.readFileSync(errFile, 'utf8').slice(0, 400000) } catch {}
      try { if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
      resolve({ code, stdout, stderr })
    }
    try {
      // Redirect to files instead of pipes: Node cannot always create anonymous
      // pipes on Windows sandboxed hosts (spawn EPERM), while file descriptors work.
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-vw-cap-'))
      outFile = path.join(tmpDir, 'stdout.log')
      errFile = path.join(tmpDir, 'stderr.log')
      const outFd = fs.openSync(outFile, 'w')
      let errFd = -1
      try {
        errFd = fs.openSync(errFile, 'w')
        child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', outFd, errFd] })
      } finally {
        try { fs.closeSync(outFd) } catch {}
        try { if (errFd >= 0) fs.closeSync(errFd) } catch {}
      }
    } catch (err) {
      try { if (errFile) fs.writeFileSync(errFile, String(err?.message || err)) } catch {}
      finish(-1)
      return
    }
    child.on('error', (err) => {
      try { fs.appendFileSync(errFile, `\n${String(err?.message || err)}`) } catch {}
      finish(-1)
    })
    child.on('close', (code) => finish(code ?? -1))
    timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch {}
      setTimeout(() => finish(-1), 800)
    }, timeoutMs)
  })
}

function readParam(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

export async function detectTools() {
  const [ffmpegVer, ffprobeVer] = await Promise.all([
    exists(TOOL_PATHS.ffmpeg) ? runCapture(TOOL_PATHS.ffmpeg, ['-hide_banner', '-version'], { timeoutMs: 12000 }) : null,
    exists(TOOL_PATHS.ffprobe) ? runCapture(TOOL_PATHS.ffprobe, ['-hide_banner', '-version'], { timeoutMs: 12000 }) : null,
  ])
  const ffmpegOk = Boolean(ffmpegVer && ffmpegVer.code === 0)
  const ffprobeOk = Boolean(ffprobeVer && ffprobeVer.code === 0)

  const rifeModels = {}
  for (const name of RIFE_MODELS) {
    const dir = path.join(TOOL_PATHS.rifeModels, name)
    rifeModels[name] = exists(path.join(dir, 'flownet.param')) || exists(path.join(dir, 'contextnet.param'))
  }
  const rifeMissing = RIFE_MODELS.filter((name) => !rifeModels[name])
  const rifeExe = exists(TOOL_PATHS.rife)

  const srModels = {}
  for (const name of SR_MODELS) {
    let ok
    if (name === 'realesr-animevideov3') {
      ok = ['x2', 'x3', 'x4'].every((s) => exists(path.join(TOOL_PATHS.realesrganModels, `${name}-${s}.param`)))
    } else {
      ok = exists(path.join(TOOL_PATHS.realesrganModels, `${name}.param`)) && exists(path.join(TOOL_PATHS.realesrganModels, `${name}.bin`))
    }
    srModels[name] = ok
  }
  const srMissing = SR_MODELS.filter((name) => !srModels[name])
  const srExe = exists(TOOL_PATHS.realesrgan)

  let gpu = { ok: false, name: '', memoryTotalMB: 0, memoryUsedMB: 0 }
  const smiArgs = ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits']
  let smi = await runCapture('nvidia-smi', smiArgs, { timeoutMs: 8000 })
  if (!smi || smi.code !== 0) {
    smi = await runCapture('C:\\Windows\\System32\\nvidia-smi.exe', smiArgs, { timeoutMs: 8000 })
  }
  if (smi && smi.code === 0) {
    const line = smi.stdout.split(/\r?\n/).map((x) => x.trim()).find(Boolean)
    if (line) {
      const parts = line.split(',').map((x) => x.trim())
      gpu = {
        ok: true,
        name: parts[0] || '',
        memoryTotalMB: Number(parts[1]) || 0,
        memoryUsedMB: Number(parts[2]) || 0,
      }
    }
  }

  return {
    ffmpeg: {
      ok: ffmpegOk,
      path: TOOL_PATHS.ffmpeg,
      version: ffmpegOk ? (ffmpegVer.stdout.split(/\r?\n/)[0] || '').trim() : '',
    },
    ffprobe: {
      ok: ffprobeOk,
      path: TOOL_PATHS.ffprobe,
      version: ffprobeOk ? (ffprobeVer.stdout.split(/\r?\n/)[0] || '').trim() : '',
    },
    realesrgan: {
      ok: srExe && srMissing.length === 0,
      path: TOOL_PATHS.realesrgan,
      modelsPath: TOOL_PATHS.realesrganModels,
      models: srModels,
      missing: srMissing,
    },
    rife: {
      ok: rifeExe && rifeMissing.length === 0,
      path: TOOL_PATHS.rife,
      modelsPath: TOOL_PATHS.rifeModels,
      models: rifeModels,
      missing: rifeMissing,
    },
    gpu,
  }
}

export function checkRequirements(options, tools) {
  if (!tools.ffmpeg.ok || !tools.ffprobe.ok) throw new UserError('FFmpeg / FFprobe 不可用，请检查工具路径。', 503)
  if (options.superRes.enabled) {
    if (!tools.realesrgan.ok || !tools.realesrgan.models[options.superRes.model]) {
      throw new UserError(`Real-ESRGAN 模型不可用：${options.superRes.model}`, 503)
    }
  }
  if (options.interpolate.enabled) {
    if (!tools.rife.ok || !tools.rife.models[options.interpolate.model]) {
      throw new UserError(`RIFE 模型不可用：${options.interpolate.model}`, 503)
    }
  }
}

export async function probeVideo(file, tools) {
  const res = await runCapture(
    tools.ffprobe.path,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { timeoutMs: 30000 },
  )
  if (res.code !== 0) {
    const why = res.stderr.trim().split(/\r?\n/).slice(-2).join(' ')
    throw new UserError(`无法识别视频文件${why ? `：${why}` : ''}`)
  }
  let info
  try {
    info = JSON.parse(res.stdout)
  } catch {
    throw new UserError('视频探测结果解析失败')
  }
  const streams = Array.isArray(info.streams) ? info.streams : []
  const v = streams.find((s) => s.codec_type === 'video')
  if (!v || !v.width || !v.height) throw new UserError('文件中没有可用的视频画面')
  const fmt = info.format || {}
  let fps = parseRate(v.avg_frame_rate)
  if (!(fps > 0 && fps < 1000)) fps = parseRate(v.r_frame_rate)
  if (!(fps > 0 && fps < 1000)) fps = 24

  let rotation = 0
  if (Array.isArray(v.side_data_list)) {
    const item = v.side_data_list.find((s) => s && s.rotation !== undefined)
    if (item) rotation = Number(item.rotation) || 0
  }
  if (!rotation && v.tags && v.tags.rotate !== undefined) rotation = Number(v.tags.rotate) || 0

  let width = Number(v.width)
  let height = Number(v.height)
  if (Math.abs(Math.round(rotation)) % 180 === 90) {
    width = Number(v.height)
    height = Number(v.width)
  }

  let duration = Number(fmt.duration) || Number(v.duration) || 0
  let nbFrames = Number(v.nb_frames)
  if (!Number.isFinite(nbFrames) || nbFrames <= 0) nbFrames = Math.max(1, Math.round(duration * fps))
  if (!(duration > 0)) duration = nbFrames / fps

  return {
    width,
    height,
    fps: Math.round(fps * 10000) / 10000,
    nbFrames: Math.round(nbFrames),
    duration: Math.round(duration * 10000) / 10000,
    codec: v.codec_name || '',
    codecLong: v.codec_long_name || '',
    pixFmt: v.pix_fmt || '',
    bitrate: Number(fmt.bit_rate) || 0,
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
    audioCodec: (streams.find((s) => s.codec_type === 'audio') || {}).codec_name || '',
    rotation,
    container: fmt.format_name || '',
    size: Number(fmt.size) || 0,
  }
}

export async function makeThumbnail(source, outJpg, meta, tools) {
  const seek = Math.min(0.5, Math.max(0, (meta.duration || 1) * 0.1))
  const res = await runCapture(tools.ffmpeg.path, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-ss', seek.toFixed(3),
    '-i', source,
    '-frames:v', '1',
    '-vf', 'scale=480:-2:force_original_aspect_ratio=decrease:flags=lanczos',
    '-q:v', '5',
    outJpg,
  ], { timeoutMs: 25000 })
  return res.code === 0 && exists(outJpg)
}

async function countFrames(dir) {
  try {
    const names = await fsp.readdir(dir)
    let n = 0
    for (const name of names) if (name.toLowerCase().endsWith('.png')) n += 1
    return n
  } catch {
    return 0
  }
}

async function rmSafe(target) {
  try {
    await fsp.rm(target, { recursive: true, force: true })
  } catch {}
}

function lastLines(lines, n = 3) {
  const clean = (lines || []).map((x) => String(x).trim()).filter(Boolean)
  return clean.slice(-n).join(' | ').slice(0, 700)
}

function runStreaming(exe, args, opts = {}) {
  return new Promise((resolve) => {
    let child
    let finished = false
    let timer = null
    let ticking = false
    const stdoutTail = []
    const stderrTail = []
    let tmpDir = ''
    let outFile = ''
    let errFile = ''
    let outLineCount = 0
    let errLineCount = 0

    const pushTail = (arr, line) => {
      const text = String(line).trim()
      if (!text) return
      arr.push(text.slice(0, 600))
      if (arr.length > 40) arr.shift()
    }
    // Child output goes to plain files (no anonymous pipes). Poll the files to
    // forward new lines, which also survives sandboxed Windows spawn rules.
    const drain = (file, which, final) => {
      let text
      try { text = fs.readFileSync(file, 'utf8') } catch { return }
      if (text.length > 4194304) text = text.slice(-4194304)
      const parts = text.split(/\r?\n/)
      const trailing = parts.pop() ?? ''
      const lines = final && trailing ? [...parts, trailing] : parts
      const count = which === 'out' ? outLineCount : errLineCount
      if (lines.length <= count) return
      const fresh = lines.slice(count)
      if (which === 'out') outLineCount = lines.length
      else errLineCount = lines.length
      for (const line of fresh) {
        if (which === 'out') {
          pushTail(stdoutTail, line)
          try { opts.onStdoutLine?.(line) } catch {}
        } else {
          pushTail(stderrTail, line)
          try { opts.onStderrLine?.(line) } catch {}
        }
      }
    }
    const finish = (code, spawnError) => {
      if (finished) return
      finished = true
      if (timer) clearInterval(timer)
      if (outFile) {
        drain(outFile, 'out', true)
        drain(errFile, 'err', true)
      }
      if (spawnError) pushTail(stderrTail, spawnError)
      try { if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
      try { opts.registerChild?.(null) } catch {}
      resolve({ code, stdoutTail, stderrTail })
    }

    try {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-vw-run-'))
      outFile = path.join(tmpDir, 'stdout.log')
      errFile = path.join(tmpDir, 'stderr.log')
      const outFd = fs.openSync(outFile, 'w')
      let errFd = -1
      try {
        errFd = fs.openSync(errFile, 'w')
        child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', outFd, errFd] })
      } finally {
        try { fs.closeSync(outFd) } catch {}
        try { if (errFd >= 0) fs.closeSync(errFd) } catch {}
      }
    } catch (err) {
      finish(-1, String(err?.message || err))
      return
    }
    try { opts.registerChild?.(child) } catch {}
    child.on('error', (err) => finish(-1, String(err?.message || err)))
    child.on('close', (code) => finish(code ?? -1))
    timer = setInterval(async () => {
      if (ticking || finished) return
      ticking = true
      try {
        drain(outFile, 'out')
        drain(errFile, 'err')
        if (typeof opts.onTick === 'function') await opts.onTick()
      } catch {} finally { ticking = false }
    }, 300)
  })
}

function makeOutput(file, info) {
  let size = 0
  try { size = fs.statSync(file).size } catch {}
  return {
    path: file,
    size,
    width: info.width,
    height: info.height,
    fps: info.fps,
    duration: info.duration,
    nbFrames: info.nbFrames,
    codec: info.codec,
    hasAudio: info.hasAudio,
  }
}

function joinLog(res) {
  const msg = lastLines([...(res.stderrTail || []), ...(res.stdoutTail || [])], 4)
  return msg ? `：${msg}` : ''
}

function parseFfmpegTime(line) {
  const m = /^out_time_(?:us|ms)=(\d+)/.exec(line)
  if (m) return Number(m[1]) / 1e6
  const t = /^out_time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line)
  if (t) return Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3])
  return null
}

/**
 * Process one job. hooks: { onUpdate({stage,label,ratio,detail}), registerChild, isCancelled }
 */
export async function processJob({ job, asset, tools, paths, hooks }) {
  const o = job.options
  const meta = asset.meta
  const workRoot = path.join(paths.workDir, job.id)
  const outputDir = path.join(paths.outputsDir, asset.id)
  const finalPath = path.join(outputDir, `${job.id}.mp4`)
  const tempPath = path.join(outputDir, `${job.id}.part.mp4`)
  await rmSafe(workRoot)
  await fsp.mkdir(workRoot, { recursive: true })
  await fsp.mkdir(outputDir, { recursive: true })
  await rmSafe(tempPath)

  const check = () => {
    if (hooks.isCancelled()) throw new CancelledError()
  }
  const emit = (stage, label, ratio, detail = '') => {
    hooks.onUpdate({ stage, label, ratio: Math.min(1, Math.max(0, ratio)), detail })
  }

  try {
    if (!o.superRes.enabled && !o.interpolate.enabled) {
      if (o.resolution === 'auto' && !o.filters.enabled) {
        throw new UserError('至少启用 AI 超分、AI 补帧或滤镜中的一项效果')
      }
      check()
      const tier = o.resolution === 'auto' ? null : targetDims(meta, o.resolution)
      const vf = buildFilterChain(o, tier)
      emit('encode', '编码成片', 0, '正在准备 FFmpeg')
      const args = [
        '-y', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
        '-i', asset.sourcePath,
        '-map', '0:v:0', '-map', '0:a:0?',
        '-vf', vf,
        ...encoderArgs(o.encoder, o.crf),
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
        '-c:a', 'aac', '-b:a', '192k', '-shortest',
        tempPath,
      ]
      const totalDuration = Math.max(0.01, meta.duration)
      const res = await runStreaming(tools.ffmpeg.path, args, {
        registerChild: hooks.registerChild,
        onStdoutLine: (line) => {
          const t = parseFfmpegTime(line)
          if (t !== null) {
            const r = Math.min(1, t / totalDuration)
            emit('encode', '编码成片', 0.06 + r * 0.88, `${t.toFixed(1)} / ${totalDuration.toFixed(1)} 秒`)
          }
        },
      })
      if (hooks.isCancelled()) throw new CancelledError()
      if (res.code !== 0) throw new UserError(`FFmpeg 编码失败（退出码 ${res.code}）${joinLog(res)}`)
      check()
      emit('finalize', '整理输出', 0.96, '正在校验成片')
      const probed = await probeVideo(tempPath, tools)
      await fsp.rename(tempPath, finalPath)
      emit('finalize', '整理输出', 1, '完成')
      return makeOutput(finalPath, probed)
    }

    // Frame pipeline. Order: extract (optionally pre-scale) → RIFE → Real-ESRGAN → encode.
    const tier = o.resolution === 'auto' ? null : targetDims(meta, o.resolution)
    const sr = o.superRes
    const ip = o.interpolate
    const extractDir = path.join(workRoot, 'extract')
    const rifeDir = path.join(workRoot, 'rife')
    const srDir = path.join(workRoot, 'sr')
    await fsp.mkdir(extractDir, { recursive: true })

    const pre = sr.enabled && tier ? preScaleDims(tier, sr.scale) : null
    const weights = {
      extract: 0.04,
      rife: ip.enabled ? (sr.enabled ? 0.12 : 0.80) : 0,
      sr: sr.enabled ? (ip.enabled ? 0.68 : 0.80) : 0,
      encode: 0.13,
      finalize: 0.03,
    }
    let cursor = 0

    // ---- 1. Extract frames (and optional resize to target/modelScale) ----
    const expectedExtract = Math.max(1, Number(meta.nbFrames) || Math.round(meta.duration * meta.fps))
    emit('extract', '拆分画面帧', 0, `约 ${expectedExtract} 帧`)
    const extractArgs = [
      '-y', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
      '-i', asset.sourcePath,
      '-map', '0:v:0', '-fps_mode', 'passthrough', '-start_number', '1',
    ]
    if (pre) extractArgs.push('-vf', `scale=${pre.w}:${pre.h}:flags=lanczos`)
    extractArgs.push(path.join(extractDir, '%08d.png'))
    let lastExtract = 0
    let exRes
    try {
      exRes = await runStreaming(tools.ffmpeg.path, extractArgs, {
        registerChild: hooks.registerChild,
        onStdoutLine: (line) => {
          const m = /^frame=\s*(\d+)/.exec(line)
          if (m) {
            lastExtract = Number(m[1])
            const r = Math.min(0.99, lastExtract / expectedExtract)
            emit('extract', '拆分画面帧', cursor + weights.extract * r, `${lastExtract} 帧`)
          }
        },
      })
    } catch (err) {
      throw err
    }
    if (hooks.isCancelled()) throw new CancelledError()
    if (exRes.code !== 0) throw new UserError(`FFmpeg 拆分画面帧失败（退出码 ${exRes.code}）${joinLog(exRes)}`)
    let inDir = extractDir
    let frameCount = await countFrames(extractDir)
    if (frameCount <= 0) throw new UserError('未能从素材中拆出任何画面帧')
    cursor += weights.extract
    emit('extract', '拆分画面帧', cursor, `${frameCount} 帧`)
    check()

    const fpsOut = meta.fps * (ip.enabled ? ip.factor : 1)
    let curW = pre ? pre.w : meta.width
    let curH = pre ? pre.h : meta.height

    // ---- 2. RIFE interpolation (on the smaller frames, before SR) ----
    if (ip.enabled) {
      if (frameCount < 2) throw new UserError('素材帧数不足，无法补帧')
      const rifeOut = rifeDir
      await fsp.mkdir(rifeOut, { recursive: true })
      const targetCount = frameCount * ip.factor
      const modelDir = path.join(tools.rife.modelsPath, ip.model)
      const args = [
        '-i', inDir, '-o', rifeOut,
        '-m', modelDir,
        '-n', String(targetCount),
        '-g', TOOL_PATHS.gpuId,
      ]
      if (curW * curH >= 1920 * 1080) args.push('-u')
      emit('rife', 'AI 补帧 · RIFE', cursor, `0 / ${targetCount} 帧`)
      let seen = -1
      const startCursor = cursor
      const res = await runStreaming(tools.rife.path, args, {
        registerChild: hooks.registerChild,
        onTick: async () => {
          const n = await countFrames(rifeOut)
          if (n !== seen) {
            seen = n
            const r = Math.min(1, n / targetCount)
            emit('rife', 'AI 补帧 · RIFE', startCursor + weights.rife * r, `${Math.min(n, targetCount)} / ${targetCount} 帧 · ${ip.factor}×`)
          }
        },
      })
      if (hooks.isCancelled()) throw new CancelledError()
      if (res.code !== 0) throw new UserError(`RIFE 补帧失败（退出码 ${res.code}）${joinLog(res)}`)
      const produced = await countFrames(rifeOut)
      if (produced < targetCount) throw new UserError(`RIFE 只生成了 ${produced}/${targetCount} 帧`)
      await rmSafe(extractDir)
      inDir = rifeOut
      frameCount = produced
      cursor += weights.rife
      emit('rife', 'AI 补帧 · RIFE', cursor, `${produced} 帧完成`)
      check()
    }

    // ---- 3. Real-ESRGAN super-resolution ----
    if (sr.enabled) {
      await fsp.mkdir(srDir, { recursive: true })
      const args = [
        '-i', inDir, '-o', srDir,
        '-n', sr.model,
        '-s', String(sr.scale),
        '-m', tools.realesrgan.modelsPath,
        '-f', 'png',
        '-g', TOOL_PATHS.gpuId,
      ]
      if (sr.tile > 0) args.push('-t', String(sr.tile))
      emit('sr', `AI 超分 · Real-ESRGAN ${sr.scale}×`, cursor, `0 / ${frameCount} 帧`)
      let seen = -1
      const startCursor = cursor
      const res = await runStreaming(tools.realesrgan.path, args, {
        registerChild: hooks.registerChild,
        onTick: async () => {
          const n = await countFrames(srDir)
          if (n !== seen) {
            seen = n
            const r = Math.min(1, n / frameCount)
            emit('sr', `AI 超分 · Real-ESRGAN ${sr.scale}×`, startCursor + weights.sr * r, `${Math.min(n, frameCount)} / ${frameCount} 帧`)
          }
        },
      })
      if (hooks.isCancelled()) throw new CancelledError()
      if (res.code !== 0) throw new UserError(`Real-ESRGAN 超分失败（退出码 ${res.code}）${joinLog(res)}`)
      const produced = await countFrames(srDir)
      if (produced !== frameCount) throw new UserError(`Real-ESRGAN 输出帧数异常：${produced}/${frameCount}`)
      if (inDir !== extractDir) await rmSafe(inDir)
      inDir = srDir
      cursor += weights.sr
      emit('sr', `AI 超分 · Real-ESRGAN ${sr.scale}×`, cursor, `${produced} 帧完成`)
      check()
    }

    // ---- 4. Final encode with filters, scaling and audio ----
    const vf = buildFilterChain(o, tier)
    const totalDuration = Math.max(0.01, frameCount / fpsOut)
    const encodeArgs = [
      '-y', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
      '-framerate', formatFps(fpsOut), '-start_number', '1',
      '-i', path.join(inDir, '%08d.png'),
      '-i', asset.sourcePath,
      '-map', '0:v:0', '-map', '1:a:0?',
      '-vf', vf,
      ...encoderArgs(o.encoder, o.crf),
      '-pix_fmt', 'yuv420p', '-fps_mode', 'cfr', '-movflags', '+faststart',
      '-c:a', 'aac', '-b:a', '192k', '-shortest',
      tempPath,
    ]
    emit('encode', '调色与编码', cursor, `0 / ${totalDuration.toFixed(1)} 秒`)
    const encRes = await runStreaming(tools.ffmpeg.path, encodeArgs, {
      registerChild: hooks.registerChild,
      onStdoutLine: (line) => {
        const t = parseFfmpegTime(line)
        if (t !== null) {
          const r = Math.min(1, t / totalDuration)
          emit('encode', '调色与编码', cursor + weights.encode * r, `${Math.min(t, totalDuration).toFixed(1)} / ${totalDuration.toFixed(1)} 秒 · ${frameCount} 帧 @ ${formatFps(fpsOut)} fps`)
        }
      },
    })
    if (hooks.isCancelled()) throw new CancelledError()
    if (encRes.code !== 0) throw new UserError(`FFmpeg 编码失败（退出码 ${encRes.code}）${joinLog(encRes)}`)
    cursor += weights.encode
    emit('finalize', '整理输出', cursor, '正在校验成片')
    check()
    const probed = await probeVideo(tempPath, tools)
    await fsp.rename(tempPath, finalPath)
    emit('finalize', '整理输出', 1, '完成')
    return makeOutput(finalPath, probed)
  } catch (err) {
    await rmSafe(tempPath)
    if (hooks.isCancelled() && !(err instanceof CancelledError)) throw new CancelledError()
    throw err
  } finally {
    try { hooks.registerChild?.(null) } catch {}
    await rmSafe(workRoot)
  }
}
