// HTTP bridge + local library/queue for 视频工作台.
// Routes live under BRIDGE_PREFIX and are registered by index.js with
// auth:'required', so every request here has already passed DSH admission.

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  BRIDGE_PREFIX,
  CancelledError,
  TOOL_PATHS,
  UserError,
  checkRequirements,
  detectTools,
  makeThumbnail,
  normalizeOptions,
  probeVideo,
  processJob,
} from './engine.js'

const ALLOWED_EXT = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi', '.ts', '.mts', '.m2ts', '.flv', '.wmv'])
const MIME_BY_EXT = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
}
const MAX_UPLOAD_MB = Math.max(64, Number(process.env.DSH_VW_MAX_UPLOAD_MB) || 8192)
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
const MAX_PROCESS_FRAMES = 300000

function sendJson(res, status, payload) {
  if (res.headersSent || res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

async function readJson(req, limit = 256 * 1024) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new UserError('请求体过大', 413)
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new UserError('请求体不是合法 JSON')
  }
}

function safeName(name) {
  return String(name || '').split(/[\\/]/).pop().trim().slice(0, 240)
}

function humanSize(bytes) {
  const n = Number(bytes) || 0
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${n} B`
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim())
  if (!m) return null
  if (m[1] === '' && m[2] === '') return null
  let start
  let end
  if (m[1] === '') {
    const suffix = Number(m[2])
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]))
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= size) return null
  return { start, end }
}

export class Workbench {
  constructor({ logger } = {}) {
    this.logger = logger
    this.dataDir = TOOL_PATHS.dataDir
    this.uploadsDir = path.join(this.dataDir, 'uploads')
    this.outputsDir = path.join(this.dataDir, 'outputs')
    this.workDir = path.join(this.dataDir, 'work')
    this.thumbsDir = path.join(this.dataDir, 'thumbs')
    this.stateFile = path.join(this.dataDir, 'library.json')
    this.assets = new Map()
    this.jobs = new Map()
    this.queue = []
    this.active = null
    this.tools = null
    this.initPromise = null
    this.disposed = false
    this.persistChain = Promise.resolve()
    this.handle = this.handle.bind(this)
  }

  init() {
    if (!this.initPromise) this.initPromise = this.initOnce()
    return this.initPromise
  }

  async initOnce() {
    for (const dir of [this.dataDir, this.uploadsDir, this.outputsDir, this.thumbsDir]) {
      await fsp.mkdir(dir, { recursive: true })
    }
    // Any leftover work directory belongs to an interrupted previous session.
    try {
      for (const name of await fsp.readdir(this.workDir).catch(() => [])) {
        await fsp.rm(path.join(this.workDir, name), { recursive: true, force: true }).catch(() => {})
      }
    } catch {}
    try {
      const raw = JSON.parse(await fsp.readFile(this.stateFile, 'utf8'))
      for (const asset of Array.isArray(raw.assets) ? raw.assets : []) {
        if (!asset || !asset.id || !asset.sourcePath) continue
        if (!fs.existsSync(asset.sourcePath)) continue
        const outputs = Array.isArray(asset.outputs) ? asset.outputs : []
        asset.outputs = outputs.filter((out) => {
          if (!out || !out.jobId) return false
          const ok = fs.existsSync(path.join(this.outputsDir, asset.id, `${out.jobId}.mp4`))
          return ok
        })
        this.assets.set(asset.id, asset)
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') this.logger?.warn?.('[video-workbench] library.json 读取失败，将以空素材库启动：' + String(err?.message || err))
    }
    this.tools = await detectTools()
  }

  persist() {
    this.persistChain = this.persistChain
      .then(async () => {
        const tmp = `${this.stateFile}.tmp`
        const data = JSON.stringify({ version: 1, assets: [...this.assets.values()] }, null, 2)
        await fsp.writeFile(tmp, data, 'utf8')
        await fsp.rename(tmp, this.stateFile)
      })
      .catch((err) => {
        this.logger?.warn?.('[video-workbench] library.json 保存失败：' + String(err?.message || err))
      })
    return this.persistChain
  }

  dispose() {
    this.disposed = true
    for (const job of this.jobs.values()) {
      if (job.status === 'queued' || job.status === 'running') {
        job.cancelRequested = true
        if (job.status === 'queued') {
          job.status = 'cancelled'
          job.finishedAt = Date.now()
          job.error = 'DSH 已停止'
        }
      }
    }
    this.queue = []
    try { this.active?.child?.kill() } catch {}
  }

  publicAsset(asset) {
    const outputs = (asset.outputs || []).map((out) => ({
      jobId: out.jobId,
      createdAt: out.createdAt,
      size: out.size,
      width: out.width,
      height: out.height,
      fps: out.fps,
      duration: out.duration,
      nbFrames: out.nbFrames,
      codec: out.codec,
      hasAudio: out.hasAudio,
      options: out.options,
      url: `${BRIDGE_PREFIX}/result/${asset.id}/${out.jobId}`,
    }))
    return {
      id: asset.id,
      title: asset.title,
      fileName: asset.fileName,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt || asset.createdAt,
      size: asset.size || asset.meta?.size || 0,
      meta: asset.meta,
      sourceUrl: `${BRIDGE_PREFIX}/assets/${asset.id}/media`,
      thumbUrl: asset.hasThumb ? `${BRIDGE_PREFIX}/assets/${asset.id}/thumb?v=${asset.updatedAt || asset.createdAt}` : null,
      outputs,
    }
  }

  publicJob(job) {
    return {
      id: job.id,
      assetId: job.assetId,
      status: job.status,
      stage: job.stage || 'queued',
      label: job.label || '',
      progress: Number.isFinite(job.progress) ? job.progress : 0,
      detail: job.detail || '',
      options: job.options,
      summary: job.summary || '',
      createdAt: job.createdAt,
      startedAt: job.startedAt || null,
      finishedAt: job.finishedAt || null,
      error: job.error || null,
      output: job.output
        ? { ...job.output, url: `${BRIDGE_PREFIX}/result/${job.assetId}/${job.id}` }
        : null,
    }
  }

  publicState() {
    return {
      now: Date.now(),
      tools: this.tools,
      dataDir: this.dataDir,
      outputsDir: this.outputsDir,
      maxUploadMB: MAX_UPLOAD_MB,
      activeJobId: this.active?.id || null,
      assets: [...this.assets.values()]
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .map((a) => this.publicAsset(a)),
      jobs: [...this.jobs.values()]
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 80)
        .map((j) => this.publicJob(j)),
    }
  }

  async serveMedia(req, res, file, contentType) {
    let stat
    try {
      stat = await fsp.stat(file)
    } catch {
      throw new UserError('媒体文件不存在', 404)
    }
    if (!stat.isFile() || stat.size <= 0) throw new UserError('媒体文件不可用', 404)
    const baseHeaders = {
      'content-type': contentType,
      'accept-ranges': 'bytes',
      'cache-control': 'private, no-cache',
      'cross-origin-resource-policy': 'same-origin',
    }
    const rangeHeader = req.headers.range
    let range = null
    if (rangeHeader) {
      range = parseRange(rangeHeader, stat.size)
      if (!range) {
        res.writeHead(416, { 'content-range': `bytes */${stat.size}`, 'accept-ranges': 'bytes' })
        res.end()
        return
      }
    }
    if (range) {
      res.writeHead(206, {
        ...baseHeaders,
        'content-range': `bytes ${range.start}-${range.end}/${stat.size}`,
        'content-length': range.end - range.start + 1,
      })
    } else {
      res.writeHead(200, { ...baseHeaders, 'content-length': stat.size })
    }
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const stream = fs.createReadStream(file, range || {})
    stream.on('error', () => {
      try { res.destroy() } catch {}
    })
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  }

  async uploadAsset(req, res, url) {
    const fileName = safeName(url.searchParams.get('name'))
    if (!fileName) throw new UserError('缺少文件名参数')
    const ext = path.extname(fileName).toLowerCase()
    if (!ALLOWED_EXT.has(ext)) {
      throw new UserError(`不支持的文件类型 ${ext || '(无扩展名)'}，请上传 MP4 / MOV / MKV / WebM 等常见视频格式`, 415)
    }
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
      throw new UserError(`文件超过 ${MAX_UPLOAD_MB} MB 上限`, 413)
    }
    const id = randomUUID()
    const dir = path.join(this.uploadsDir, id)
    await fsp.mkdir(dir, { recursive: true })
    const tmp = path.join(dir, 'source.part')
    const finalPath = path.join(dir, `source${ext}`)
    let size = 0
    try {
      const counter = new Transform({
        transform(chunk, _enc, cb) {
          size += chunk.length
          if (size > MAX_UPLOAD_BYTES) {
            cb(new UserError(`文件超过 ${MAX_UPLOAD_MB} MB 上限`, 413))
            return
          }
          cb(null, chunk)
        },
      })
      await pipeline(req, counter, fs.createWriteStream(tmp, { flags: 'wx' }))
      if (size <= 0) throw new UserError('没有接收到视频数据')
      await fsp.rename(tmp, finalPath)
    } catch (err) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
      if (err instanceof UserError) throw err
      throw new UserError('上传中断或写入失败，请重试', 400)
    }

    let meta
    try {
      meta = await probeVideo(finalPath, this.tools)
    } catch (err) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
      if (err instanceof UserError) throw err
      throw new UserError('视频探测失败：' + String(err?.message || err), 400)
    }
    const now = Date.now()
    const title = path.basename(fileName, ext).slice(0, 120) || '未命名视频'
    const asset = {
      id,
      title,
      fileName,
      ext,
      sourcePath: finalPath,
      size: meta.size || size,
      createdAt: now,
      updatedAt: now,
      hasThumb: false,
      meta,
      outputs: [],
    }
    try {
      const thumb = path.join(this.thumbsDir, `${id}.jpg`)
      asset.hasThumb = await makeThumbnail(finalPath, thumb, meta, this.tools)
    } catch {}
    this.assets.set(id, asset)
    await this.persist()
    this.logger?.info?.(`[video-workbench] 已导入 ${fileName} (${humanSize(size)})`)
    sendJson(res, 201, { asset: this.publicAsset(asset) })
  }

  // Import a video that already exists on this machine (for example a draft
  // produced by the local MiniMax H3 Studio) into the normal asset library.
  async importLocalFile(sourcePath, title) {
    const ext = path.extname(sourcePath).toLowerCase()
    if (!ALLOWED_EXT.has(ext)) throw new UserError(`不支持的文件类型 ${ext || '(无扩展名)'}`, 415)
    let stat
    try { stat = await fsp.stat(sourcePath) } catch { throw new UserError('H3 草稿视频文件不存在', 404) }
    if (!stat.isFile() || stat.size <= 0) throw new UserError('H3 草稿视频文件为空', 400)
    const id = randomUUID()
    const dir = path.join(this.uploadsDir, id)
    await fsp.mkdir(dir, { recursive: true })
    const finalPath = path.join(dir, `source${ext}`)
    await fsp.copyFile(sourcePath, finalPath)
    let meta
    try {
      meta = await probeVideo(finalPath, this.tools)
    } catch (err) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
      if (err instanceof UserError) throw err
      throw new UserError('视频探测失败：' + String(err?.message || err), 400)
    }
    const now = Date.now()
    const asset = {
      id,
      title: String(title || path.basename(sourcePath, ext) || 'H3 草稿').slice(0, 120),
      fileName: path.basename(sourcePath),
      ext,
      sourcePath: finalPath,
      size: meta.size || stat.size,
      createdAt: now,
      updatedAt: now,
      hasThumb: false,
      meta,
      outputs: [],
    }
    try {
      const thumb = path.join(this.thumbsDir, `${id}.jpg`)
      asset.hasThumb = await makeThumbnail(finalPath, thumb, meta, this.tools)
    } catch {}
    this.assets.set(id, asset)
    await this.persist()
    this.logger?.info?.(`[video-workbench] 已导入 H3 草稿 ${asset.title} (${humanSize(stat.size)})`)
    return asset
  }

  // Same-origin reverse proxy to the local MiniMax H3 Studio service.
  async proxyH3(req, res, url, subPath) {
    const targetPath = subPath === '/' ? '/' : subPath.replace(/^\/h3/, '') || '/'
    const target = new URL('http://127.0.0.1:8790')
    target.pathname = targetPath
    target.search = url.search
    const headers = { ...req.headers }
    delete headers.host
    delete headers.cookie
    delete headers.authorization
    await new Promise((resolve) => {
      const up = http.request(target, { method: req.method, headers }, (upRes) => {
        if (!res.headersSent) {
          const outHeaders = { ...upRes.headers }
          delete outHeaders['set-cookie']
          res.writeHead(upRes.statusCode || 502, outHeaders)
        }
        upRes.pipe(res)
        upRes.on('end', resolve)
        upRes.on('error', resolve)
      })
      up.on('error', (err) => {
        if (!res.headersSent) sendJson(res, 502, { error: 'H3 Studio 未启动或无法连接：' + String(err?.message || err) })
        resolve()
      })
      req.on('aborted', () => { try { up.destroy() } catch {}; resolve() })
      req.pipe(up)
    })
  }

  async deleteAsset(id) {
    const asset = this.assets.get(id)
    if (!asset) throw new UserError('素材不存在', 404)
    if (this.active?.assetId === id || this.queue.some((j) => j.assetId === id)) {
      throw new UserError('该素材正在处理中，请先取消任务再删除', 409)
    }
    this.assets.delete(id)
    for (const dir of [path.dirname(asset.sourcePath), path.join(this.outputsDir, id)]) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
    }
    await fsp.rm(path.join(this.thumbsDir, `${id}.jpg`), { force: true }).catch(() => {})
    await this.persist()
    for (const [jobId, job] of this.jobs) {
      if (job.assetId === id) this.jobs.delete(jobId)
    }
  }

  describeOptions(o) {
    const parts = []
    if (o.superRes.enabled) parts.push(`超分 ${o.superRes.model} ${o.superRes.scale}×`)
    if (o.interpolate.enabled) parts.push(`补帧 RIFE ${o.interpolate.factor}×`)
    if (o.filters.enabled) parts.push('滤镜调色')
    if (o.resolution !== 'auto') parts.push(o.resolution)
    if (!parts.length) parts.push('视频编码')
    return parts.join(' + ')
  }

  createJob(body) {
    const asset = this.assets.get(String(body?.assetId || ''))
    if (!asset) throw new UserError('素材不存在，请重新导入', 404)
    const options = normalizeOptions(body?.options)
    checkRequirements(options, this.tools)
    const o = options
    if (!o.superRes.enabled && !o.interpolate.enabled && !o.filters.enabled && o.resolution === 'auto') {
      throw new UserError('至少启用 AI 超分、AI 补帧、滤镜或选择输出分辨率中的一项')
    }
    const meta = asset.meta
    const factor = o.interpolate.enabled ? o.interpolate.factor : 1
    const fpsOut = meta.fps * factor
    if (fpsOut > 121) throw new UserError(`补帧后帧率将达到 ${fpsOut.toFixed(1)} fps，超过 120 fps 上限`, 400)
    const estFrames = (meta.nbFrames || Math.round(meta.duration * meta.fps)) * factor
    if (estFrames > MAX_PROCESS_FRAMES) throw new UserError(`预计处理 ${estFrames} 帧，超过单任务 ${MAX_PROCESS_FRAMES} 帧上限`, 400)
    if (this.queue.length >= 20) throw new UserError('排队任务过多，请稍后再试', 429)

    const job = {
      id: randomUUID(),
      assetId: asset.id,
      status: 'queued',
      stage: 'queued',
      label: '排队中',
      progress: 0,
      detail: '',
      options,
      summary: this.describeOptions(options),
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      error: null,
      output: null,
      child: null,
      cancelRequested: false,
    }
    this.jobs.set(job.id, job)
    this.queue.push(job)
    this.pump()
    return job
  }

  pump() {
    if (this.active || this.disposed) return
    const job = this.queue.shift()
    if (!job) return
    if (job.status !== 'queued') {
      this.pump()
      return
    }
    const asset = this.assets.get(job.assetId)
    if (!asset) {
      job.status = 'error'
      job.error = '素材已被删除'
      job.finishedAt = Date.now()
      this.pump()
      return
    }
    this.active = job
    job.status = 'running'
    job.startedAt = Date.now()
    job.stage = 'extract'
    job.label = '准备中'
    const hooks = {
      isCancelled: () => job.cancelRequested === true || this.disposed,
      registerChild: (child) => {
        job.child = child
        if (child && job.cancelRequested) {
          try { child.kill() } catch {}
        }
      },
      onUpdate: ({ stage, label, ratio, detail }) => {
        if (job.cancelRequested) return
        job.stage = stage
        job.label = label
        job.progress = Math.round(Math.min(1, Math.max(0, ratio)) * 1000) / 10
        job.detail = detail || ''
      },
    }
    processJob({ job, asset, tools: this.tools, paths: { workDir: this.workDir, outputsDir: this.outputsDir }, hooks })
      .then((output) => {
        if (job.cancelRequested || this.disposed) {
          // A cancel arrived just as encoding finished; do not publish the result.
          fs.rmSync(output.path, { force: true })
          job.status = 'cancelled'
          job.finishedAt = Date.now()
          return
        }
        const record = {
          jobId: job.id,
          createdAt: Date.now(),
          size: output.size,
          width: output.width,
          height: output.height,
          fps: output.fps,
          duration: output.duration,
          nbFrames: output.nbFrames,
          codec: output.codec,
          hasAudio: output.hasAudio,
          options: job.options,
        }
        asset.outputs = [record, ...(asset.outputs || []).filter((x) => x.jobId !== job.id)]
        asset.updatedAt = Date.now()
        job.output = record
        job.status = 'done'
        job.stage = 'done'
        job.label = '处理完成'
        job.progress = 100
        job.detail = `${record.width}×${record.height} · ${Number(record.fps).toFixed(2)} fps`
        job.finishedAt = Date.now()
        this.persist()
        this.logger?.info?.(`[video-workbench] 完成 ${job.id} (${job.summary})`)
      })
      .catch((err) => {
        if (err instanceof CancelledError || job.cancelRequested || this.disposed) {
          job.status = 'cancelled'
          job.label = '已取消'
          job.error = null
        } else {
          job.status = 'error'
          job.stage = 'error'
          job.label = '处理失败'
          job.error = String(err?.message || err)
          this.logger?.warn?.(`[video-workbench] 任务失败 ${job.id}: ${job.error}`)
        }
        job.finishedAt = Date.now()
      })
      .finally(() => {
        job.child = null
        if (this.active === job) this.active = null
        this.pump()
      })
  }

  cancelJob(id) {
    const job = this.jobs.get(id)
    if (!job) throw new UserError('任务不存在', 404)
    if (job.status === 'queued') {
      job.cancelRequested = true
      this.queue = this.queue.filter((j) => j !== job)
      job.status = 'cancelled'
      job.label = '已取消'
      job.finishedAt = Date.now()
    } else if (job.status === 'running') {
      job.cancelRequested = true
      job.label = '正在取消…'
      if (job.child) {
        try { job.child.kill() } catch {}
      }
    }
    return job
  }

  openFolder(body) {
    if (process.platform !== 'win32') throw new UserError('仅支持 Windows 资源管理器', 400)
    let target = this.outputsDir
    let select = null
    const assetId = body?.assetId ? String(body.assetId) : ''
    const jobId = body?.jobId ? String(body.jobId) : ''
    if (assetId) {
      const asset = this.assets.get(assetId)
      if (!asset) throw new UserError('素材不存在', 404)
      target = path.join(this.outputsDir, asset.id)
      if (jobId) {
        const out = (asset.outputs || []).find((x) => x.jobId === jobId)
        if (!out) throw new UserError('成片不存在', 404)
        select = path.join(target, `${jobId}.mp4`)
      }
    }
    if (select) {
      if (!fs.existsSync(select)) throw new UserError('成片文件不存在', 404)
      spawn('explorer.exe', ['/select,', select], { detached: true, stdio: 'ignore' }).unref()
    } else {
      fs.mkdirSync(target, { recursive: true })
      spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref()
    }
    return { ok: true }
  }

  async handle(req, res, peer) {
    try {
      await this.init()
      if (peer?.principal?.kind !== 'owner') {
        sendJson(res, 403, { error: '仅会话所有者可使用视频工作台' })
        return
      }
      const method = String(req.method || 'GET').toUpperCase()
      const url = new URL(req.url || '/', 'http://localhost')
      let p = url.pathname
      const at = p.indexOf(BRIDGE_PREFIX)
      if (at >= 0) p = p.slice(at + BRIDGE_PREFIX.length)
      if (!p.startsWith('/')) p = '/' + p
      // Preserve the trailing slash of `/h3/`: the embedded H3 Studio loads
      // `style.css` and `app.js` relative to that directory. Redirecting the
      // already-slashed URL back to `/h3/` would loop forever and leave the
      // workbench modal as a blank dark iframe.
      if (p.length > 1 && !p.endsWith('/h3/')) p = p.replace(/\/+$/, '')

      // MiniMax H3 Studio is a separate local service on 127.0.0.1:8790.
      // Expose it under the same authenticated bridge so the workbench page can
      // embed it in an iframe and import finished drafts without CORS/auth issues.
      if (p === '/h3' && (method === 'GET' || method === 'HEAD')) {
        const qs = url.search || ''
        res.writeHead(302, { location: `${BRIDGE_PREFIX}/h3/${qs}` })
        res.end()
        return
      }
      if (p === '/h3/import-draft' && method === 'POST') {
        const body = await readJson(req)
        const draftId = String(body?.draftId || '')
        if (!/^d_[A-Za-z0-9_-]+$/.test(draftId)) throw new UserError('无效的 H3 草稿 id', 400)
        let draft
        try {
          const r = await fetch(`http://127.0.0.1:8790/api/drafts/${encodeURIComponent(draftId)}`)
          const data = await r.json()
          if (!r.ok || !data?.ok) throw new Error(data?.error || `HTTP ${r.status}`)
          draft = data.draft
        } catch (err) {
          throw new UserError('无法读取 H3 草稿：' + String(err?.message || err), 502)
        }
        if (!draft?.videoPath) throw new UserError('H3 草稿不存在或尚未生成完成', 404)
        const draftRoot = path.resolve(process.env.DSH_H3_DRAFT_DIR || path.join(os.homedir(), 'minniH3', 'drafts'))
        const src = path.resolve(draft.videoPath)
        if (!src.startsWith(draftRoot + path.sep)) throw new UserError('H3 草稿路径不在允许的目录内', 400)
        const asset = await this.importLocalFile(src, draft.title || 'H3 草稿')
        let job = null
        let warning = null
        if (body?.options && typeof body.options === 'object') {
          try {
            job = this.createJob({ assetId: asset.id, options: body.options })
          } catch (err) {
            warning = String(err?.message || err)
          }
        }
        sendJson(res, 201, { asset: this.publicAsset(asset), job: job ? this.publicJob(job) : null, warning })
        return
      }
      if (p === '/h3' || p.startsWith('/h3/')) {
        await this.proxyH3(req, res, url, p)
        return
      }

      if (method === 'GET' && p === '/state') {
        sendJson(res, 200, this.publicState())
        return
      }
      if (method === 'POST' && p === '/assets') {
        await this.uploadAsset(req, res, url)
        return
      }
      let m = /^\/assets\/([0-9a-f-]+)\/media$/i.exec(p)
      if ((method === 'GET' || method === 'HEAD') && m) {
        const asset = this.assets.get(m[1])
        if (!asset) throw new UserError('素材不存在', 404)
        await this.serveMedia(req, res, asset.sourcePath, MIME_BY_EXT[asset.ext] || 'application/octet-stream')
        return
      }
      m = /^\/assets\/([0-9a-f-]+)\/thumb$/i.exec(p)
      if ((method === 'GET' || method === 'HEAD') && m) {
        const asset = this.assets.get(m[1])
        if (!asset || !asset.hasThumb) throw new UserError('缩略图不存在', 404)
        await this.serveMedia(req, res, path.join(this.thumbsDir, `${asset.id}.jpg`), 'image/jpeg')
        return
      }
      m = /^\/assets\/([0-9a-f-]+)$/i.exec(p)
      if (method === 'DELETE' && m) {
        await this.deleteAsset(m[1])
        sendJson(res, 200, { ok: true })
        return
      }
      if (method === 'POST' && p === '/jobs') {
        const body = await readJson(req)
        const job = this.createJob(body)
        sendJson(res, 201, { job: this.publicJob(job) })
        return
      }
      m = /^\/jobs\/([0-9a-f-]+)\/cancel$/i.exec(p)
      if (method === 'POST' && m) {
        const job = this.cancelJob(m[1])
        sendJson(res, 200, { job: this.publicJob(job) })
        return
      }
      m = /^\/result\/([0-9a-f-]+)\/([0-9a-f-]+)$/i.exec(p)
      if ((method === 'GET' || method === 'HEAD') && m) {
        const asset = this.assets.get(m[1])
        if (!asset) throw new UserError('素材不存在', 404)
        const out = (asset.outputs || []).find((x) => x.jobId === m[2])
        if (!out) throw new UserError('成片不存在', 404)
        await this.serveMedia(req, res, path.join(this.outputsDir, asset.id, `${out.jobId}.mp4`), 'video/mp4')
        return
      }
      if (method === 'POST' && p === '/open-folder') {
        const body = await readJson(req)
        sendJson(res, 200, this.openFolder(body))
        return
      }
      if (method === 'POST' && p === '/refresh-tools') {
        this.tools = await detectTools()
        sendJson(res, 200, { tools: this.tools })
        return
      }
      sendJson(res, 404, { error: `接口不存在：${method} ${p}` })
    } catch (err) {
      if (res.headersSent || res.writableEnded) {
        try { res.destroy() } catch {}
        return
      }
      const status = err instanceof UserError ? err.status : 500
      if (status >= 500) this.logger?.warn?.(`[video-workbench] ${req.method} ${req.url} 失败：${String(err?.stack || err)}`)
      sendJson(res, status, { error: String(err?.message || err) })
    }
  }
}
