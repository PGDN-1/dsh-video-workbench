// 视频工作台 — browser half of the local DSH plugin.
// No build step, no external dependencies: loaded through DSH's client module
// loader, styled with DSH theme tokens, rendered with the host's React.
window.__ModuleLoader__.load({
  id: '@local/dsh-video-workbench',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const { createElement: h, Fragment, useState, useEffect, useRef, useCallback, useMemo } = React

    const BASE = '/api/video-workbench'
    const NS = 'video-workbench'
    const STORAGE_KEY = 'dsh.videoWorkbench.options.v1'
    const ALLOWED_EXT = /\.(mp4|mov|mkv|webm|m4v|avi|ts|mts|m2ts|flv|wmv)$/i

    // ───────────────────────────── icons ─────────────────────────────
    const ICONS = {
      clapper: [
        ['path', { d: 'M4 8h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8z' }],
        ['path', { d: 'M4 8l14.4-4.1a1 1 0 0 1 1.2.7l.9 3.4' }],
        ['path', { d: 'M8.4 6.7l2 3.5M13.3 5.3l2 3.5' }],
        ['path', { d: 'M10.2 12.2v4.8l4.2-2.4-4.2-2.4z', fill: 'currentColor', stroke: 'none' }],
      ],
      film: [
        ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 3 }],
        ['path', { d: 'M7.5 4v16M16.5 4v16M3 9h4.5M16.5 9H21M3 15h4.5M16.5 15H21' }],
      ],
      plus: [['path', { d: 'M12 5v14M5 12h14' }]],
      upload: [
        ['path', { d: 'M12 16V4M7 9l5-5 5 5' }],
        ['path', { d: 'M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3' }],
      ],
      spark: [
        ['path', { d: 'M11 3l1.7 4.8L17.5 9.5l-4.8 1.7L11 16l-1.7-4.8L4.5 9.5l4.8-1.7L11 3z' }],
        ['path', { d: 'M18.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z', fill: 'currentColor', stroke: 'none' }],
      ],
      expand: [
        ['path', { d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' }],
        ['rect', { x: 9, y: 9, width: 6, height: 6, rx: 1.2 }],
      ],
      gauge: [
        ['path', { d: 'M4 17a8 8 0 1 1 16 0' }],
        ['path', { d: 'M12 17l4.4-5.6' }],
        ['circle', { cx: 12, cy: 17, r: 1.4, fill: 'currentColor', stroke: 'none' }],
        ['path', { d: 'M5.6 12.4l1.2.7M12 7v1.4M18.4 12.4l-1.2.7' }],
      ],
      sliders: [
        ['path', { d: 'M4 7h8M17 7h3M4 17h3M12 17h8' }],
        ['circle', { cx: 14.5, cy: 7, r: 2.5 }],
        ['circle', { cx: 9.5, cy: 17, r: 2.5 }],
      ],
      trash: [
        ['path', { d: 'M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }],
        ['path', { d: 'M6.2 7l.9 12a2 2 0 0 0 2 1.8h5.8a2 2 0 0 0 2-1.8l.9-12' }],
        ['path', { d: 'M10 11v5.5M14 11v5.5' }],
      ],
      folder: [['path', { d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.7l2 2.2h7.3A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-10z' }]],
      download: [
        ['path', { d: 'M12 4v11M7.2 10.6L12 15.4l4.8-4.8' }],
        ['path', { d: 'M5 19.5h14' }],
      ],
      x: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
      check: [['path', { d: 'M5 12.6l4.5 4.5L19 7.2' }]],
      alert: [
        ['path', { d: 'M12 4.2l9 15.6H3L12 4.2z' }],
        ['path', { d: 'M12 10v4.2M12 17.4v.2' }],
      ],
      info: [
        ['circle', { cx: 12, cy: 12, r: 9 }],
        ['path', { d: 'M12 11v5.2M12 7.6v.2' }],
      ],
      clock: [
        ['circle', { cx: 12, cy: 12, r: 9 }],
        ['path', { d: 'M12 7.2V12l3.2 2' }],
      ],
      refresh: [['path', { d: 'M20 11a8 8 0 1 0-2.3 6.1M20 4.5v5h-5' }]],
      play: [['path', { d: 'M8 5.2v13.6L19 12 8 5.2z', fill: 'currentColor', stroke: 'none' }]],
      cpu: [
        ['rect', { x: 6, y: 6, width: 12, height: 12, rx: 2.2 }],
        ['rect', { x: 9.6, y: 9.6, width: 4.8, height: 4.8, rx: 1 }],
        ['path', { d: 'M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3' }],
      ],
      chevron: [['path', { d: 'M6 9l6 6 6-6' }]],
      arrow: [['path', { d: 'M5 12h14M13 6l6 6-6 6' }]],
      undo: [['path', { d: 'M4 8h9a6 6 0 0 1 0 12H8M4 8l4-4M4 8l4 4' }]],
    }

    function Icon({ name, size = 18, className }) {
      const parts = ICONS[name] || []
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          className,
          style: { flexShrink: 0, display: 'block' },
        },
        parts.map((p, i) => h(p[0], { key: i, ...p[1] })),
      )
    }

    // ───────────────────────────── model metadata ─────────────────────────────
    const SR_MODEL_DEFS = [
      { id: 'realesr-animevideov3', name: 'AnimeVideo v3', desc: '动漫 / 插画 · 速度快 · 支持 2× / 3× / 4×' },
      { id: 'realesrgan-x4plus', name: 'Real-ESRGAN x4plus', desc: '实拍 / 写实 · 4× · 细节更柔，耗时较长' },
      { id: 'realesrgan-x4plus-anime', name: 'x4plus Anime', desc: '动漫特化 · 4× · 线条更干净' },
    ]
    const RIFE_MODEL_DEFS = [
      { id: 'rife-v4.6', name: 'RIFE v4.6', desc: '通用首选 · 动作自然' },
    ]
    const SR_SHORT = {
      'realesr-animevideov3': 'AnimeVideo v3',
      'realesrgan-x4plus': 'x4plus',
      'realesrgan-x4plus-anime': 'x4plus Anime',
    }
    const RIFE_SHORT = {
      'rife-v4.6': 'RIFE v4.6',
    }
    const ENCODER_LABEL = { libx264: 'H.264', libx265: 'H.265', h264_nvenc: 'H.264 NVENC' }
    const ENCODER_DESC = {
      libx264: 'CPU 编码 · 兼容性最好，画质稳定',
      libx265: 'CPU 编码 · 同画质体积更小，速度较慢',
      h264_nvenc: '显卡硬编码 · 速度快，体积略大于 H.264 软编',
    }
    const TIER_LONG = { '1080p': 1920, '1440p': 2560, '2160p': 3840 }
    const DEFAULTS = {
      superRes: { enabled: true, model: 'realesr-animevideov3', scale: 4, tile: 0 },
      interpolate: { enabled: false, factor: 2, model: 'rife-v4.6' },
      filters: { enabled: false, brightness: 0, contrast: 1, saturation: 1, gamma: 1, sharpen: 0, temperature: 0 },
      resolution: '1080p',
      encoder: 'libx264',
      crf: 16,
    }
    const FILTER_DEFAULT = DEFAULTS.filters
    const TABS = [
      { id: 'sr', label: 'AI 超分', icon: 'expand' },
      { id: 'rife', label: 'AI 补帧', icon: 'gauge' },
      { id: 'filters', label: '滤镜调色', icon: 'sliders' },
      { id: 'output', label: '输出', icon: 'film' },
    ]
    const QUICK_PRESETS = [
      { id: 'sr', title: '超清修复', desc: '4× 超分 · 1080p', icon: 'expand' },
      { id: 'rife', title: '丝滑补帧', desc: '2× 补帧 · 1080p', icon: 'gauge' },
      { id: 'combo', title: '超分 + 补帧', desc: '4× 超分 + 2× 补帧', icon: 'spark' },
    ]
    const FILTER_SLIDERS = [
      { key: 'brightness', label: '亮度', min: -0.3, max: 0.3, step: 0.01, fmt: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}` },
      { key: 'contrast', label: '对比度', min: 0.6, max: 1.6, step: 0.01, fmt: (v) => `${Number(v).toFixed(2)}×` },
      { key: 'saturation', label: '饱和度', min: 0, max: 2, step: 0.01, fmt: (v) => `${Number(v).toFixed(2)}×` },
      { key: 'gamma', label: '伽马（中间调）', min: 0.5, max: 2, step: 0.01, fmt: (v) => `${Number(v).toFixed(2)}` },
      { key: 'sharpen', label: '锐化', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${Number(v).toFixed(2)}` },
      { key: 'temperature', label: '色温', min: -0.5, max: 0.5, step: 0.01, fmt: (v) => `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}` },
    ]

    // ───────────────────────────── pure helpers ─────────────────────────────
    function mergeOptions(raw) {
      const r = raw && typeof raw === 'object' ? raw : {}
      return {
        superRes: { ...DEFAULTS.superRes, ...(r.superRes && typeof r.superRes === 'object' ? r.superRes : {}) },
        interpolate: { ...DEFAULTS.interpolate, ...(r.interpolate && typeof r.interpolate === 'object' ? r.interpolate : {}) },
        filters: { ...DEFAULTS.filters, ...(r.filters && typeof r.filters === 'object' ? r.filters : {}) },
        resolution: r.resolution || DEFAULTS.resolution,
        encoder: r.encoder || DEFAULTS.encoder,
        crf: Number.isFinite(Number(r.crf)) ? Number(r.crf) : DEFAULTS.crf,
      }
    }

    function loadStoredOptions() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw) return mergeOptions(JSON.parse(raw))
      } catch {}
      return mergeOptions(DEFAULTS)
    }

    function buildPresetOptions(kind, base) {
      const o = mergeOptions(base)
      const out = mergeOptions(o)
      out.encoder = o.encoder
      out.crf = o.crf
      out.resolution = '1080p'
      out.filters = { ...DEFAULTS.filters, enabled: false }
      if (kind === 'sr') {
        out.superRes = { enabled: true, model: 'realesr-animevideov3', scale: 4, tile: 0 }
        out.interpolate = { ...DEFAULTS.interpolate, enabled: false }
      } else if (kind === 'rife') {
        out.superRes = { ...DEFAULTS.superRes, enabled: false }
        out.interpolate = { enabled: true, factor: 2, model: 'rife-v4.6' }
      } else {
        out.superRes = { enabled: true, model: 'realesr-animevideov3', scale: 4, tile: 0 }
        out.interpolate = { enabled: true, factor: 2, model: 'rife-v4.6' }
      }
      return out
    }

    function targetDims(meta, tier) {
      const long = TIER_LONG[tier]
      if (!long || !meta) return null
      const short = (long * 9) / 16
      const w = Math.max(1, meta.width)
      const h = Math.max(1, meta.height)
      const scale = Math.min(long / Math.max(w, h), short / Math.min(w, h))
      const even = (v) => Math.max(2, 2 * Math.round(v / 2))
      return { w: even(w * scale), h: even(h * scale) }
    }

    function finalDims(meta, o) {
      const tier = o.resolution !== 'auto' ? targetDims(meta, o.resolution) : null
      if (tier) return tier
      if (o.superRes.enabled) {
        return { w: Math.round(meta.width * o.superRes.scale), h: Math.round(meta.height * o.superRes.scale), estimated: true }
      }
      return { w: meta.width, h: meta.height }
    }

    function describeOptions(o) {
      const parts = []
      if (o.interpolate && o.interpolate.enabled) parts.push(`RIFE ${RIFE_SHORT[o.interpolate.model] || o.interpolate.model} ${o.interpolate.factor}×`)
      if (o.superRes && o.superRes.enabled) parts.push(`Real-ESRGAN ${SR_SHORT[o.superRes.model] || o.superRes.model} ${o.superRes.scale}×`)
      if (o.filters && o.filters.enabled) parts.push('滤镜调色')
      if (o.resolution && o.resolution !== 'auto') parts.push(o.resolution)
      if (!parts.length) parts.push('视频编码')
      return parts.join(' + ')
    }

    function fmtBytes(n) {
      const v = Number(n) || 0
      if (v >= 1024 ** 3) return `${(v / 1024 ** 3).toFixed(2)} GB`
      if (v >= 1024 ** 2) return `${(v / 1024 ** 2).toFixed(1)} MB`
      if (v >= 1024) return `${Math.round(v / 1024)} KB`
      return `${v} B`
    }

    function fmtDuration(sec) {
      const s = Math.max(0, Number(sec) || 0)
      const m = Math.floor(s / 60)
      const r = s - m * 60
      return `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`
    }

    function fmtFps(fps) {
      return `${Number(fps || 0).toFixed(2)} fps`
    }

    function fmtElapsed(sec) {
      const s = Math.max(0, Number(sec) || 0)
      if (s < 60) return `${Math.floor(s)} 秒`
      return `${Math.floor(s / 60)} 分 ${String(Math.floor(s % 60)).padStart(2, '0')} 秒`
    }

    function fmtClock(ts) {
      if (!ts) return ''
      const d = new Date(ts)
      const now = new Date()
      const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
      if (d.toDateString() === now.toDateString()) return hm
      return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
    }

    function codecLabel(codec) {
      const map = { h264: 'H.264', hevc: 'H.265', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg4: 'MPEG-4' }
      return map[String(codec || '').toLowerCase()] || String(codec || '').toUpperCase() || 'VIDEO'
    }

    function jobStatusLabel(status) {
      return { queued: '排队中', running: '处理中', done: '已完成', error: '处理失败', cancelled: '已取消' }[status] || status
    }

    function errorMessage(err) {
      if (!err) return '未知错误'
      return String(err.message || err)
    }

    async function api(pathname, init) {
      let res
      try {
        res = await fetch(BASE + pathname, { credentials: 'same-origin', ...(init || {}) })
      } catch (err) {
        throw new Error(`无法连接视频工作台服务：${errorMessage(err)}`)
      }
      let data = null
      const text = await res.text().catch(() => '')
      try {
        data = text ? JSON.parse(text) : null
      } catch {}
      if (!res.ok) throw new Error((data && data.error) || `请求失败（HTTP ${res.status}）`)
      return data
    }

    // ───────────────────────────── small components ─────────────────────────────
    function Switch({ checked, onChange, disabled, label }) {
      return h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': checked,
          'aria-label': label,
          disabled,
          className: `vw-switch${checked ? ' is-on' : ''}`,
          onClick: () => { if (!disabled) onChange(!checked) },
        },
        h('span', { className: 'vw-switch-knob' }),
      )
    }

    function SwitchRow({ title, subtitle, checked, onChange, disabled }) {
      return h(
        'div',
        { className: `vw-switch-row${disabled ? ' is-disabled' : ''}` },
        h('div', { className: 'vw-switch-copy' },
          h('div', { className: 'vw-switch-title' }, title),
          subtitle ? h('div', { className: 'vw-switch-sub' }, subtitle) : null,
        ),
        h(Switch, { checked, onChange, disabled, label: title }),
      )
    }

    function Segmented({ items, value, onChange, disabled }) {
      return h(
        'div',
        { className: `vw-seg${disabled ? ' is-disabled' : ''}`, role: 'group' },
        items.map((it) => h(
          'button',
          {
            key: it.value,
            type: 'button',
            disabled: disabled || it.disabled,
            'aria-pressed': value === it.value,
            className: `vw-seg-btn${value === it.value ? ' is-active' : ''}`,
            title: it.title || it.label,
            onClick: () => { if (!disabled && !it.disabled && value !== it.value) onChange(it.value) },
          },
          it.label,
        )),
      )
    }

    function SliderRow({ label, value, min, max, step, onChange, format, hint }) {
      return h(
        'div',
        { className: 'vw-field' },
        h('div', { className: 'vw-field-head' },
          h('span', { className: 'vw-field-label' }, label),
          h('span', { className: 'vw-num' }, format(value)),
        ),
        h('input', {
          type: 'range',
          className: 'vw-range',
          min,
          max,
          step,
          value,
          'aria-label': label,
          style: { '--vw-fill': `${Math.min(100, Math.max(0, ((Number(value) - min) / (max - min)) * 100))}%` },
          onChange: (e) => onChange(Number(e.target.value)),
        }),
        hint ? h('div', { className: 'vw-hint' }, hint) : null,
      )
    }

    function ModelCard({ active, disabled, name, desc, onClick }) {
      return h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': active,
          disabled,
          className: `vw-model${active ? ' is-active' : ''}`,
          onClick,
        },
        h('span', { className: 'vw-model-radio' }, active ? h('span', { className: 'vw-model-radio-dot' }) : null),
        h('span', { className: 'vw-model-copy' },
          h('span', { className: 'vw-model-name' }, name),
          h('span', { className: 'vw-model-desc' }, desc),
        ),
      )
    }

    // ───────────────────────────── main page ─────────────────────────────
    function App() {
      const [state, setState] = useState(null)
      const [loadError, setLoadError] = useState('')
      const [selectedId, setSelectedId] = useState(null)
      const [viewOutput, setViewOutput] = useState(null)
      const [viewMode, setViewMode] = useState('output')
      const [options, setOptions] = useState(loadStoredOptions)
      const [tab, setTab] = useState('sr')
      const [uploading, setUploading] = useState(null)
      const [dragOver, setDragOver] = useState(false)
      const [toast, setToast] = useState(null)
      const [busy, setBusy] = useState(false)
      const [cancellingId, setCancellingId] = useState(null)
      const [confirmDelete, setConfirmDelete] = useState(null)
      const [h3Open, setH3Open] = useState(false)
      const fileRef = useRef(null)
      const mountedRef = useRef(true)
      const uploadingRef = useRef(false)
      const toastSeq = useRef(0)

      const showToast = useCallback((kind, message) => {
        toastSeq.current += 1
        setToast({ id: toastSeq.current, kind, message })
      }, [])

      useEffect(() => {
        if (!toast) return undefined
        const timer = setTimeout(() => {
          setToast((cur) => (cur && cur.id === toast.id ? null : cur))
        }, toast.kind === 'error' ? 7500 : 3600)
        return () => clearTimeout(timer)
      }, [toast])

      const refresh = useCallback(async () => {
        try {
          const data = await api('/state')
          if (!mountedRef.current) return
          setState(data)
          setLoadError('')
        } catch (err) {
          if (mountedRef.current) setLoadError(errorMessage(err))
        }
      }, [])

      useEffect(() => {
        mountedRef.current = true
        refresh()
        const timer = setInterval(refresh, 900)
        return () => {
          mountedRef.current = false
          clearInterval(timer)
        }
      }, [refresh])

      useEffect(() => {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(options)) } catch {}
      }, [options])

      const assets = state ? (state.assets || []) : []
      const jobs = state ? (state.jobs || []) : []
      const tools = state ? state.tools : null
      const maxMB = (state && state.maxUploadMB) || 8192
      const asset = assets.find((a) => a.id === selectedId) || assets[0] || null
      const assetJobs = asset ? jobs.filter((j) => j.assetId === asset.id) : []
      const liveJob = assetJobs.find((j) => j.status === 'running' || j.status === 'queued') || null
      const notableJobs = assetJobs.filter((j) => j.status === 'error' || j.status === 'cancelled').slice(0, 3)
      const selectedOut = asset && viewMode === 'output'
        ? (asset.outputs.find((o) => viewOutput && viewOutput.assetId === asset.id && o.jobId === viewOutput.jobId) || asset.outputs[0] || null)
        : null
      const videoSrc = asset ? (selectedOut ? selectedOut.url : asset.sourceUrl) : null
      const meta = asset ? asset.meta : null
      const dims = meta ? finalDims(meta, options) : null
      const targetFps = meta ? meta.fps * options.interpolate.factor : 0

      function validatePlan(o) {
        if (!tools) return '引擎状态读取中'
        if (!tools.ffmpeg || !tools.ffmpeg.ok || !tools.ffprobe || !tools.ffprobe.ok) return 'FFmpeg / FFprobe 未就绪，请检查工具路径'
        if (o.superRes.enabled && (!tools.realesrgan.ok || !tools.realesrgan.models[o.superRes.model])) return `超分模型不可用：${o.superRes.model}`
        if (o.interpolate.enabled && (!tools.rife.ok || !tools.rife.models[o.interpolate.model])) return `补帧模型不可用：${o.interpolate.model}`
        if (!o.superRes.enabled && !o.interpolate.enabled && !o.filters.enabled && o.resolution === 'auto') return '至少启用一项效果，或选择一个输出分辨率'
        if (meta) {
          const fps = meta.fps * (o.interpolate.enabled ? o.interpolate.factor : 1)
          if (o.interpolate.enabled && fps > 121) return `补帧后帧率将达到 ${fps.toFixed(1)} fps，超过 120 fps 上限`
        }
        return ''
      }
      const planError = asset ? validatePlan(options) : ''

      function updateSuper(patch) {
        setOptions((prev) => ({ ...prev, superRes: { ...prev.superRes, ...patch } }))
      }
      function updateInterp(patch) {
        setOptions((prev) => ({ ...prev, interpolate: { ...prev.interpolate, ...patch } }))
      }
      function updateFilters(patch, forceEnable) {
        setOptions((prev) => ({
          ...prev,
          filters: { ...prev.filters, ...(forceEnable ? { enabled: true } : {}), ...patch },
        }))
      }
      function resetFilters() {
        setOptions((prev) => ({ ...prev, filters: { ...FILTER_DEFAULT, enabled: prev.filters.enabled } }))
      }
      function updateOutput(patch) {
        setOptions((prev) => ({ ...prev, ...patch }))
      }

      function selectAsset(next) {
        setSelectedId(next.id)
        setViewOutput(null)
        setViewMode('output')
      }
      function selectOutput(out) {
        setViewOutput({ assetId: asset.id, jobId: out.jobId })
        setViewMode('output')
      }
      function openPicker() {
        if (uploadingRef.current || !fileRef.current) return
        fileRef.current.click()
      }

      function uploadOne(file) {
        return new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest()
          xhr.open('POST', `${BASE}/assets?name=${encodeURIComponent(file.name)}`)
          xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
          setUploading({ name: file.name, progress: 0, loaded: 0, total: file.size || 0, analyzing: false })
          xhr.upload.onprogress = (ev) => {
            const progress = ev.lengthComputable && ev.total > 0 ? ev.loaded / ev.total : 0
            setUploading({
              name: file.name,
              progress,
              loaded: ev.loaded,
              total: ev.total || file.size || 0,
              analyzing: progress >= 1,
            })
          }
          xhr.onload = () => {
            let data = null
            try { data = JSON.parse(xhr.responseText || 'null') } catch {}
            if (xhr.status >= 200 && xhr.status < 300 && data && data.asset) resolve(data.asset)
            else reject(new Error((data && data.error) || `上传失败（HTTP ${xhr.status}）`))
          }
          xhr.onerror = () => reject(new Error('上传连接中断，请检查本地服务后重试'))
          xhr.onabort = () => reject(new Error('上传已取消'))
          xhr.send(file)
        })
      }

      async function handleFiles(fileList) {
        const files = Array.from(fileList || [])
        if (!files.length || uploadingRef.current) return
        const maxBytes = maxMB * 1024 * 1024
        for (const file of files) {
          if (!ALLOWED_EXT.test(file.name)) {
            showToast('error', `「${file.name}」不是支持的视频格式`)
            continue
          }
          if (file.size > maxBytes) {
            showToast('error', `「${file.name}」超过 ${maxMB} MB 上限`)
            continue
          }
          if (file.size === 0) {
            showToast('error', `「${file.name}」是空文件`)
            continue
          }
          uploadingRef.current = true
          try {
            const imported = await uploadOne(file)
            if (mountedRef.current) {
              setSelectedId(imported.id)
              setViewOutput(null)
              setViewMode('output')
              showToast('success', `已导入「${imported.title}」`)
            }
            await refresh()
          } catch (err) {
            showToast('error', errorMessage(err))
          } finally {
            uploadingRef.current = false
            if (mountedRef.current) setUploading(null)
          }
        }
      }

      function onPick(e) {
        const files = e.target.files
        handleFiles(files)
        e.target.value = ''
      }

      function dragHasFiles(e) {
        const types = e.dataTransfer && e.dataTransfer.types
        if (!types) return false
        for (let i = 0; i < types.length; i += 1) {
          if (String(types[i]).toLowerCase() === 'files') return true
        }
        return false
      }
      function onDragEnter(e) {
        if (!dragHasFiles(e)) return
        e.preventDefault()
        if (!uploadingRef.current) setDragOver(true)
      }
      function onDragOver(e) {
        if (!dragHasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        if (!uploadingRef.current && !dragOver) setDragOver(true)
      }
      function onDragLeave(e) {
        const next = e.relatedTarget
        if (next && next.nodeType && e.currentTarget.contains(next)) return
        setDragOver(false)
      }
      function onDrop(e) {
        if (!dragHasFiles(e)) return
        e.preventDefault()
        setDragOver(false)
        if (uploadingRef.current) {
          showToast('info', '当前视频还在上传，请稍候')
          return
        }
        handleFiles(e.dataTransfer.files)
      }

      async function submitJob(next) {
        if (!asset || !state || busy || liveJob) return
        const chosen = next || options
        const problem = validatePlan(chosen)
        if (problem) {
          showToast('error', problem)
          return
        }
        if (next) setOptions(next)
        setBusy(true)
        try {
          const data = await api('/jobs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ assetId: asset.id, options: chosen }),
          })
          if (!mountedRef.current) return
          setViewOutput(null)
          setViewMode('output')
          showToast('success', `已提交：${(data && data.job && data.job.summary) || '处理任务'}`)
          await refresh()
        } catch (err) {
          showToast('error', errorMessage(err))
        } finally {
          if (mountedRef.current) setBusy(false)
        }
      }
      function quickRun(id) {
        submitJob(buildPresetOptions(id, options))
      }

      async function cancelJob(jobId) {
        setCancellingId(jobId)
        try {
          const data = await api(`/jobs/${jobId}/cancel`, { method: 'POST' })
          const st = data && data.job && data.job.status
          if (st === 'cancelled') showToast('info', '任务已取消')
          else if (st === 'done') showToast('info', '任务刚好完成，成片已保留')
          else showToast('info', '正在取消任务…')
          await refresh()
        } catch (err) {
          showToast('error', errorMessage(err))
        } finally {
          if (mountedRef.current) setCancellingId(null)
        }
      }

      async function doDelete() {
        if (!confirmDelete) return
        const target = confirmDelete
        setConfirmDelete(null)
        try {
          await api(`/assets/${target.id}`, { method: 'DELETE' })
          if (mountedRef.current) {
            if (selectedId === target.id) {
              setSelectedId(null)
              setViewOutput(null)
            }
            showToast('success', `已删除「${target.title}」`)
          }
          await refresh()
        } catch (err) {
          showToast('error', errorMessage(err))
        }
      }

      async function openFolder(assetId, jobId) {
        try {
          await api('/open-folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(jobId ? { assetId, jobId } : { assetId }),
          })
        } catch (err) {
          showToast('error', errorMessage(err))
        }
      }

      async function redetectTools() {
        try {
          await api('/refresh-tools', { method: 'POST' })
          await refresh()
          showToast('success', '已重新检测显卡与媒体引擎')
        } catch (err) {
          showToast('error', errorMessage(err))
        }
      }

      function renderHeader() {
        const gpu = tools ? tools.gpu : null
        const gpuOk = !!(gpu && gpu.ok)
        const gpuShort = gpuOk ? gpu.name.replace(/^NVIDIA\s+/i, '').replace(/\s+GPU$/i, '') : ''
        const memGB = gpuOk && gpu.memoryTotalMB ? `${Math.round(gpu.memoryTotalMB / 1024)} GB` : ''
        const enginesOk = !!(tools && tools.ffmpeg.ok && tools.ffprobe.ok && tools.realesrgan.ok && tools.rife.ok)
        const missingTools = tools
          ? [tools.ffmpeg.ok ? '' : 'FFmpeg', tools.ffprobe.ok ? '' : 'FFprobe', tools.realesrgan.ok ? '' : 'Real-ESRGAN', tools.rife.ok ? '' : 'RIFE'].filter(Boolean)
          : []
        return h('header', { className: 'vw-top' },
          h('div', { className: 'vw-brand' },
            h('div', { className: 'vw-logo' }, h(Icon, { name: 'clapper', size: 24 })),
            h('div', { className: 'vw-title-wrap' },
              h('h1', { className: 'vw-title' }, '视频工作台'),
              h('p', { className: 'vw-sub' }, 'AI 超分 · 智能补帧 · 滤镜调色，全部在你的显卡上本地完成'),
            ),
          ),
          state ? h('div', { className: 'vw-status' },
            h('span', {
              className: `vw-pill${gpuOk ? ' is-ok' : ''}`,
              title: gpuOk ? `${gpu.name} · 显存 ${gpu.memoryUsedMB} / ${gpu.memoryTotalMB} MB` : '未检测到可用的 NVIDIA 显卡',
            },
              h('span', { className: 'vw-dot' }),
              h(Icon, { name: 'cpu', size: 14 }),
              h('span', { className: 'vw-pill-text' }, gpuOk ? `${gpuShort}${memGB ? ' · ' + memGB : ''}` : '未检测到 NVIDIA 显卡'),
            ),
            h('span', {
              className: `vw-pill${enginesOk ? ' is-ok' : ' is-warn'}`,
              title: enginesOk ? 'FFmpeg、Real-ESRGAN、RIFE 全部就绪' : `缺失：${missingTools.join('、')}`,
            },
              h('span', { className: 'vw-dot' }),
              h(Icon, { name: 'spark', size: 14 }),
              h('span', { className: 'vw-pill-text' }, enginesOk ? '引擎就绪' : '部分引擎缺失'),
            ),
            h('button', {
              type: 'button',
              className: 'vw-icon-btn vw-refresh',
              title: '重新检测引擎',
              'aria-label': '重新检测引擎',
              onClick: redetectTools,
            }, h(Icon, { name: 'refresh', size: 15 })),
            h('button', {
              type: 'button',
              className: 'vw-btn is-primary vw-h3-entry',
              title: '打开本地 MiniMax H3 创作台：文生视频 / 图生视频 / 人物替换',
              onClick: () => setH3Open(true),
            }, 'H3 创作台'),
          ) : null,
        )
      }

      function renderUploadZone(isEmpty) {
        if (uploading) {
          const pct = Math.round((uploading.progress || 0) * 100)
          return h('div', { className: 'vw-uploading' },
            h('div', { className: 'vw-uploading-top' },
              h('span', { className: 'vw-uploading-name' }, uploading.analyzing ? '正在分析视频…' : '正在上传…'),
              h('span', { className: 'vw-uploading-pct' }, `${pct}%`),
            ),
            h('div', { className: 'vw-uploading-file', title: uploading.name }, uploading.name),
            h('div', { className: 'vw-upload-bar' },
              h('div', { className: 'vw-upload-fill', style: { width: `${Math.max(2, pct)}%` } }),
            ),
            h('div', { className: 'vw-uploading-sub' },
              uploading.analyzing ? '读取视频信息并生成缩略图' : '请勿关闭页面，大文件需要一点时间',
            ),
          )
        }
        if (isEmpty) {
          return h('button', { type: 'button', className: 'vw-drop vw-drop-empty', onClick: openPicker },
            h('span', { className: 'vw-drop-icon' }, h(Icon, { name: 'upload', size: 24 })),
            h('span', { className: 'vw-drop-title' }, '拖入视频，或点击上传'),
            h('span', { className: 'vw-drop-sub' }, `支持 MP4 · MOV · MKV · WebM 等，最大 ${maxMB} MB`),
          )
        }
        return h('button', { type: 'button', className: 'vw-drop vw-drop-compact', onClick: openPicker },
          h(Icon, { name: 'plus', size: 17 }),
          h('span', null, '添加视频'),
          h('span', { className: 'vw-drop-limit' }, `≤ ${maxMB} MB`),
        )
      }

      function renderLibrary() {
        return h('aside', { className: 'vw-card vw-library' },
          h('div', { className: 'vw-card-head' },
            h('div', { className: 'vw-card-title' },
              h(Icon, { name: 'film', size: 16 }),
              h('span', null, '素材库'),
              assets.length ? h('span', { className: 'vw-count' }, assets.length) : null,
            ),
          ),
          renderUploadZone(assets.length === 0),
          assets.length > 0 ? h('div', { className: 'vw-asset-list', role: 'list' },
            assets.map((a) => {
              const live = jobs.find((j) => j.assetId === a.id && (j.status === 'running' || j.status === 'queued'))
              const active = !!(asset && a.id === asset.id)
              return h('div', { key: a.id, className: `vw-asset${active ? ' is-active' : ''}`, role: 'listitem' },
                h('button', {
                  type: 'button',
                  className: 'vw-asset-open',
                  onClick: () => selectAsset(a),
                  title: a.title,
                },
                  h('span', { className: 'vw-asset-thumb' },
                    a.thumbUrl
                      ? h('img', { src: a.thumbUrl, alt: '', loading: 'lazy', draggable: false })
                      : h(Icon, { name: 'film', size: 22 }),
                  ),
                  h('span', { className: 'vw-asset-info' },
                    h('span', { className: 'vw-asset-name' }, a.title),
                    h('span', { className: 'vw-asset-meta' }, `${a.meta.width}×${a.meta.height} · ${fmtDuration(a.meta.duration)} · ${fmtBytes(a.size)}`),
                    h('span', { className: 'vw-asset-badges' },
                      live ? h('span', { className: 'vw-chip is-live' },
                        h('span', { className: 'vw-spinner' }),
                        live.status === 'queued' ? '排队中' : `${live.label || '处理中'} ${Math.round(live.progress || 0)}%`,
                      ) : null,
                      a.outputs.length > 0
                        ? h('span', { className: 'vw-chip is-done' }, h(Icon, { name: 'check', size: 11 }), `${a.outputs.length} 个成片`)
                        : (!live ? h('span', { className: 'vw-chip' }, '原片') : null),
                    ),
                  ),
                ),
                h('button', {
                  type: 'button',
                  className: 'vw-asset-del',
                  title: '删除素材',
                  'aria-label': `删除 ${a.title}`,
                  onClick: (e) => {
                    e.stopPropagation()
                    setConfirmDelete(a)
                  },
                }, h(Icon, { name: 'trash', size: 15 })),
              )
            }),
          ) : h('div', { className: 'vw-lib-tip' },
            h(Icon, { name: 'info', size: 14 }),
            h('span', null, '原片永远不会被覆盖，每次处理都会生成一个新版本，可以随时对比。'),
          ),
        )
      }

      function renderStage() {
        if (!asset) {
          return h('main', { className: 'vw-card vw-stage' },
            h('div', { className: 'vw-stage-empty' },
              h('div', { className: 'vw-empty-art' }, h(Icon, { name: 'clapper', size: 44 })),
              h('h2', { className: 'vw-empty-title' }, '把做好的视频拖进来'),
              h('p', { className: 'vw-empty-text' }, '导入成片后，一键完成 AI 超分、AI 补帧和滤镜调色。原片保留，结果自动整理成新版本。'),
              h('button', { type: 'button', className: 'vw-btn is-primary', onClick: openPicker, disabled: !!uploading },
                h(Icon, { name: 'upload', size: 17 }),
                '选择视频文件',
              ),
              h('div', { className: 'vw-empty-feats' },
                h('span', null, h(Icon, { name: 'expand', size: 15 }), 'Real-ESRGAN 超分'),
                h('span', null, h(Icon, { name: 'gauge', size: 15 }), 'RIFE 补帧'),
                h('span', null, h(Icon, { name: 'sliders', size: 15 }), '滤镜调色'),
              ),
            ),
          )
        }
        const hasOutputs = asset.outputs.length > 0
        return h('main', { className: 'vw-card vw-stage' },
          h('div', { className: 'vw-stage-head' },
            h('div', { className: 'vw-stage-title-wrap' },
              h('h2', { className: 'vw-asset-title', title: asset.title }, asset.title),
              h('div', { className: 'vw-asset-sub' },
                h('span', null, `${meta.width}×${meta.height}`),
                h('i'), h('span', null, fmtFps(meta.fps)),
                h('i'), h('span', null, fmtDuration(meta.duration)),
                h('i'), h('span', null, codecLabel(meta.codec)),
                h('i'), h('span', null, fmtBytes(asset.size)),
                meta.hasAudio ? h(Fragment, null, h('i'), h('span', null, '含音轨')) : null,
              ),
            ),
            hasOutputs ? h('div', { className: 'vw-view-toggle' },
              h('button', {
                type: 'button',
                className: `vw-seg-btn${viewMode === 'source' ? ' is-active' : ''}`,
                'aria-pressed': viewMode === 'source',
                onClick: () => setViewMode('source'),
              }, '原片'),
              h('button', {
                type: 'button',
                className: `vw-seg-btn${viewMode === 'output' && selectedOut ? ' is-active' : ''}`,
                'aria-pressed': viewMode === 'output' && !!selectedOut,
                onClick: () => setViewMode('output'),
              }, '成片'),
            ) : h('span', { className: 'vw-chip' }, '原片'),
          ),
          h('div', { className: 'vw-video-wrap' },
            h('video', {
              key: videoSrc,
              className: 'vw-video',
              src: videoSrc,
              poster: asset.thumbUrl || undefined,
              controls: true,
              preload: 'metadata',
              playsInline: true,
            }),
            h('span', { className: `vw-preview-tag${selectedOut ? ' is-output' : ''}` },
              selectedOut
                ? `成片 · ${selectedOut.width}×${selectedOut.height} · ${fmtFps(selectedOut.fps)}`
                : '原片',
            ),
          ),
          liveJob ? h('div', { className: 'vw-stage-live' },
            h('span', { className: 'vw-spinner is-accent' }),
            h('span', null, liveJob.status === 'queued' ? '排队等待处理…' : `${liveJob.label || '处理中'} · ${Math.round(liveJob.progress || 0)}%`),
          ) : null,
          h('div', { className: 'vw-outputs' },
            h('div', { className: 'vw-section-head' },
              h('span', { className: 'vw-section-title' }, h(Icon, { name: 'spark', size: 15 }), '输出成片'),
              h('span', { className: 'vw-count' }, asset.outputs.length),
            ),
            hasOutputs ? h('div', { className: 'vw-output-list' },
              asset.outputs.map((out, idx) => {
                const isSel = !!(selectedOut && selectedOut.jobId === out.jobId)
                const title = idx === 0 ? '最新成片' : `历史版本 ${idx}`
                return h('div', { key: out.jobId, className: `vw-output-row${isSel ? ' is-selected' : ''}` },
                  h('button', {
                    type: 'button',
                    className: 'vw-out-open',
                    onClick: () => selectOutput(out),
                    title: '播放这个版本',
                  },
                    h('span', { className: 'vw-out-play' }, h(Icon, { name: 'play', size: 15 })),
                    h('span', { className: 'vw-out-main' },
                      h('span', { className: 'vw-out-title' },
                        title,
                        h('span', { className: 'vw-out-res' }, `${out.width}×${out.height}`),
                      ),
                      h('span', { className: 'vw-out-sub' },
                        `${fmtFps(out.fps)} · ${fmtBytes(out.size)} · ${fmtDuration(out.duration)} · ${fmtClock(out.createdAt)}`,
                      ),
                    ),
                  ),
                  h('div', { className: 'vw-out-actions' },
                    h('button', {
                      type: 'button',
                      className: 'vw-icon-btn',
                      title: '打开所在文件夹',
                      'aria-label': '打开所在文件夹',
                      onClick: () => openFolder(asset.id, out.jobId),
                    }, h(Icon, { name: 'folder', size: 16 })),
                    h('a', {
                      className: 'vw-icon-btn',
                      href: out.url,
                      download: `${asset.title}_${out.width}x${out.height}.mp4`,
                      title: '保存成片到本机',
                      'aria-label': '保存成片到本机',
                    }, h(Icon, { name: 'download', size: 16 })),
                  ),
                )
              }),
            ) : h('div', { className: 'vw-muted-box' },
              '还没有成片。在右侧调整好参数，点击「开始处理」；或者直接用快捷出片。',
            ),
          ),
          notableJobs.length > 0 ? h('div', { className: 'vw-history' },
            h('div', { className: 'vw-history-title' }, h(Icon, { name: 'alert', size: 14 }), '未完成的记录'),
            notableJobs.map((j) => h('div', { key: j.id, className: 'vw-history-row' },
              h('span', { className: 'vw-history-status' }, jobStatusLabel(j.status)),
              h('span', { className: 'vw-history-body' },
                h('span', { className: 'vw-history-summary' }, `${j.summary} · ${fmtClock(j.finishedAt || j.createdAt)}`),
                j.error ? h('span', { className: 'vw-history-err' }, j.error) : null,
              ),
            )),
          ) : null,
        )
      }

      function renderSRPanel() {
        const sr = options.superRes
        const tileChoices = [[0, '自动'], [128, '128'], [256, '256'], [400, '400']]
        return h(Fragment, null,
          h(SwitchRow, {
            title: 'AI 超分 · Real-ESRGAN',
            subtitle: '逐帧重建细节，放大到更高分辨率',
            checked: sr.enabled,
            onChange: (v) => updateSuper({ enabled: v }),
          }),
          h('div', { className: `vw-tab-body${sr.enabled ? '' : ' is-muted'}` },
            h('div', { className: 'vw-label' }, '超分模型'),
            h('div', { className: 'vw-models', role: 'radiogroup' },
              SR_MODEL_DEFS.map((m) => {
                const available = !!(tools.realesrgan && tools.realesrgan.models && tools.realesrgan.models[m.id])
                return h(ModelCard, {
                  key: m.id,
                  active: sr.model === m.id,
                  disabled: !sr.enabled || !available,
                  name: m.name + (available ? '' : '（模型缺失）'),
                  desc: m.desc,
                  onClick: () => updateSuper({
                    model: m.id,
                    ...(m.id === 'realesr-animevideov3' ? {} : { scale: 4 }),
                  }),
                })
              }),
            ),
            h('div', { className: 'vw-field' },
              h('div', { className: 'vw-field-head' }, h('span', { className: 'vw-field-label' }, '超分倍率')),
              h(Segmented, {
                items: [{ value: 2, label: '2×' }, { value: 3, label: '3×' }, { value: 4, label: '4×' }],
                value: sr.scale,
                disabled: !sr.enabled || sr.model !== 'realesr-animevideov3',
                onChange: (v) => updateSuper({ scale: v }),
              }),
              sr.model !== 'realesr-animevideov3'
                ? h('div', { className: 'vw-hint' }, 'x4plus 系列固定为 4×。')
                : null,
            ),
            h('div', { className: 'vw-row' },
              h('div', { className: 'vw-row-copy' },
                h('span', { className: 'vw-field-label' }, '分块大小'),
                h('span', { className: 'vw-hint' }, '显存紧张时选 128 / 256'),
              ),
              h('select', {
                className: 'vw-select',
                value: sr.tile,
                disabled: !sr.enabled,
                'aria-label': '分块大小',
                onChange: (e) => updateSuper({ tile: Number(e.target.value) }),
              }, tileChoices.map((c) => h('option', { key: c[0], value: c[0] }, c[1]))),
            ),
            sr.enabled && dims ? h('div', { className: 'vw-info' },
              h(Icon, { name: 'expand', size: 15 }),
              h('span', null, `最终输出约 ${dims.w}×${dims.h}${dims.estimated ? '（模型输出）' : ''}，源片 ${meta.width}×${meta.height}。`),
            ) : null,
          ),
        )
      }

      function renderRifePanel() {
        const ip = options.interpolate
        const factorItems = [2, 3, 4].map((f) => ({ value: f, label: `${f}× · ${Math.round(meta.fps * f)} fps` }))
        const selectedDef = RIFE_MODEL_DEFS.find((m) => m.id === ip.model) || RIFE_MODEL_DEFS[0]
        return h(Fragment, null,
          h(SwitchRow, {
            title: 'AI 补帧 · RIFE',
            subtitle: '光流插帧，让运动更顺滑，同时保留原音轨',
            checked: ip.enabled,
            onChange: (v) => updateInterp({ enabled: v }),
          }),
          h('div', { className: `vw-tab-body${ip.enabled ? '' : ' is-muted'}` },
            h('div', { className: 'vw-field' },
              h('div', { className: 'vw-field-head' }, h('span', { className: 'vw-field-label' }, '补帧倍率')),
              h(Segmented, {
                items: factorItems,
                value: ip.factor,
                disabled: !ip.enabled,
                onChange: (v) => updateInterp({ factor: v }),
              }),
            ),
            h('div', { className: 'vw-field' },
              h('div', { className: 'vw-field-head' }, h('span', { className: 'vw-field-label' }, '补帧模型')),
              h('select', {
                className: 'vw-select vw-select-full',
                value: ip.model,
                disabled: !ip.enabled,
                'aria-label': '补帧模型',
                onChange: (e) => updateInterp({ model: e.target.value }),
              }, RIFE_MODEL_DEFS.map((m) => {
                const available = !!(tools.rife && tools.rife.models && tools.rife.models[m.id])
                return h('option', { key: m.id, value: m.id, disabled: !available }, `${m.name}${available ? '' : '（缺失）'} — ${m.desc}`)
              })),
              h('div', { className: 'vw-hint' }, selectedDef.desc),
            ),
            h('div', { className: `vw-info${ip.enabled && targetFps > 121 ? ' is-warn' : ''}` },
              h(Icon, { name: 'gauge', size: 15 }),
              h('span', null, `帧率 ${Number(meta.fps).toFixed(2)} fps → ${Number(targetFps).toFixed(2)} fps · 补帧后约 ${Math.round((meta.nbFrames || 0) * ip.factor)} 帧`),
            ),
            h('div', { className: 'vw-note' },
              '补帧会成倍增加帧数，耗时随倍率近似线性增长。计算在超分之前进行，在较低分辨率下更快；音轨按原速保留。',
            ),
          ),
        )
      }

      function renderFiltersPanel() {
        const flt = options.filters
        return h(Fragment, null,
          h(SwitchRow, {
            title: '滤镜调色 · FFmpeg',
            subtitle: '亮度、对比度、饱和度、伽马、锐化与色温',
            checked: flt.enabled,
            onChange: (v) => updateFilters({ enabled: v }),
          }),
          h('div', { className: 'vw-tab-body' },
            h('div', { className: 'vw-panel-head' },
              h('span', { className: 'vw-hint' }, flt.enabled ? '已启用 · 在最终编码时应用' : '未启用 · 拖动任意滑杆会自动开启'),
              h('button', { type: 'button', className: 'vw-reset', onClick: resetFilters },
                h(Icon, { name: 'undo', size: 13 }), '复位',
              ),
            ),
            FILTER_SLIDERS.map((def) => h(SliderRow, {
              key: def.key,
              label: def.label,
              value: flt[def.key],
              min: def.min,
              max: def.max,
              step: def.step,
              format: def.fmt,
              hint: def.key === 'temperature'
                ? '负值偏冷蓝，正值偏暖黄'
                : def.key === 'sharpen' ? '轻微锐化即可，过大会放大噪点' : null,
              onChange: (v) => updateFilters({ [def.key]: v }, true),
            })),
            h('div', { className: 'vw-note' }, '滤镜只影响成片，不会改动素材库里的原片；也可以只开滤镜直接导出。'),
          ),
        )
      }

      function renderOutputPanel() {
        const enc = options.encoder
        const crf = options.crf
        let dimsHint = ''
        if (options.resolution === 'auto') {
          dimsHint = options.superRes.enabled
            ? `模型输出约 ${dims.w}×${dims.h}（不再额外缩放）`
            : `保持原始尺寸 ${meta.width}×${meta.height}`
        } else {
          dimsHint = `等比适配到 ${dims.w}×${dims.h}，长边不超过 ${TIER_LONG[options.resolution]}px`
          if (options.superRes.enabled) dimsHint += '；超分帧在最终编码时缩放'
        }
        return h('div', { className: 'vw-tab-body' },
          h('div', { className: 'vw-field' },
            h('div', { className: 'vw-field-head' }, h('span', { className: 'vw-field-label' }, '输出分辨率')),
            h(Segmented, {
              items: [
                { value: 'auto', label: '自动' },
                { value: '1080p', label: '1080p' },
                { value: '1440p', label: '2K' },
                { value: '2160p', label: '4K' },
              ],
              value: options.resolution,
              onChange: (v) => updateOutput({ resolution: v }),
            }),
            h('div', { className: 'vw-hint' }, dimsHint),
          ),
          h('div', { className: 'vw-field' },
            h('div', { className: 'vw-field-head' }, h('span', { className: 'vw-field-label' }, '视频编码器')),
            h(Segmented, {
              items: [
                { value: 'libx264', label: 'H.264' },
                { value: 'libx265', label: 'H.265' },
                { value: 'h264_nvenc', label: 'NVENC' },
              ],
              value: enc,
              onChange: (v) => updateOutput({ encoder: v }),
            }),
            h('div', { className: 'vw-hint' }, ENCODER_DESC[enc] || ''),
          ),
          h(SliderRow, {
            label: enc === 'h264_nvenc' ? '画质 CQ' : '画质 CRF',
            value: crf,
            min: 12,
            max: 28,
            step: 1,
            format: (v) => `${v} · ${v <= 14 ? '极高画质' : v <= 17 ? '高画质' : v <= 21 ? '均衡' : '小体积'}`,
            hint: '数值越小画质越好、文件越大；默认 16。',
            onChange: (v) => updateOutput({ crf: v }),
          }),
          h('div', { className: 'vw-info' },
            h(Icon, { name: 'folder', size: 15 }),
            h('div', null,
              h('div', null, '输出位置'),
              h('div', { className: 'vw-info-path' }, state.outputsDir),
            ),
          ),
          h('div', { className: 'vw-note' },
            `成片统一为 MP4（${ENCODER_LABEL[enc]} + AAC 音轨）。启用超分或补帧时会先拆分画面帧，临时文件在任务结束后自动清理。`,
          ),
        )
      }

      function planText() {
        const o = options
        const parts = []
        if (o.interpolate.enabled) parts.push(`${RIFE_SHORT[o.interpolate.model] || o.interpolate.model} ${o.interpolate.factor}× 补帧`)
        if (o.superRes.enabled) parts.push(`${SR_SHORT[o.superRes.model] || o.superRes.model} ${o.superRes.scale}× 超分`)
        if (o.filters.enabled) parts.push('滤镜调色')
        if (o.resolution !== 'auto' && dims) parts.push(`输出 ${dims.w}×${dims.h}`)
        else if (o.superRes.enabled && dims) parts.push(`输出约 ${dims.w}×${dims.h}`)
        else if (dims) parts.push(`保持 ${dims.w}×${dims.h}`)
        parts.push(`${ENCODER_LABEL[o.encoder]} 编码`)
        return parts.join(' → ')
      }

      function renderLiveJob() {
        if (!liveJob) return null
        const now = state.now || Date.now()
        const elapsed = liveJob.startedAt ? Math.max(0, (now - liveJob.startedAt) / 1000) : 0
        const queuedBefore = liveJob.status === 'queued'
          ? jobs.filter((j) => j.status === 'queued' && j.createdAt < liveJob.createdAt).length
          : 0
        const progress = Math.max(liveJob.status === 'queued' ? 1.5 : 2, liveJob.progress || 0)
        return h('div', { className: 'vw-live' },
          h('div', { className: 'vw-live-head' },
            h('span', { className: 'vw-live-title' }, liveJob.status === 'queued' ? '排队等待中' : (liveJob.label || '处理中')),
            h('span', { className: 'vw-live-pct' }, `${Math.round(liveJob.progress || 0)}%`),
          ),
          h('div', { className: 'vw-progress' },
            h('div', { className: 'vw-progress-fill', style: { width: `${Math.min(100, progress)}%` } }),
          ),
          h('div', { className: 'vw-live-foot' },
            h('span', { className: 'vw-live-detail' },
              liveJob.status === 'queued'
                ? (queuedBefore > 0 ? `前面还有 ${queuedBefore} 个任务` : '即将开始')
                : (liveJob.detail || '准备中…'),
            ),
            h('span', { className: 'vw-live-time' }, liveJob.startedAt ? `已用 ${fmtElapsed(elapsed)}` : ''),
          ),
          h('div', { className: 'vw-live-actions' },
            h('span', { className: 'vw-live-summary' }, liveJob.summary),
            h('button', {
              type: 'button',
              className: 'vw-btn is-small is-ghost',
              disabled: cancellingId === liveJob.id,
              onClick: () => cancelJob(liveJob.id),
            }, h(Icon, { name: 'x', size: 13 }), cancellingId === liveJob.id ? '正在取消…' : '取消任务'),
          ),
        )
      }

      function renderControls() {
        if (!asset) {
          const steps = [
            ['1', '拖入做好的视频', '成片导入素材库，原片不动'],
            ['2', '选择效果或快捷预设', '超分、补帧、滤镜自由组合'],
            ['3', '开始处理并对比', '完成后在预览区切换原片 / 成片'],
          ]
          return h('section', { className: 'vw-card vw-controls' },
            h('div', { className: 'vw-card-head' },
              h('div', { className: 'vw-card-title' }, h(Icon, { name: 'sliders', size: 16 }), h('span', null, '处理参数')),
            ),
            h('div', { className: 'vw-empty-controls' },
              h('div', { className: 'vw-empty-controls-art' }, h(Icon, { name: 'spark', size: 28 })),
              h('h3', null, '三步出片'),
              h('div', { className: 'vw-steps' },
                steps.map((s) => h('div', { key: s[0], className: 'vw-step' },
                  h('span', { className: 'vw-step-num' }, s[0]),
                  h('span', { className: 'vw-step-copy' },
                    h('span', { className: 'vw-step-title' }, s[1]),
                    h('span', { className: 'vw-step-desc' }, s[2]),
                  ),
                )),
              ),
            ),
          )
        }
        const o = options
        return h('section', { className: 'vw-card vw-controls' },
          h('div', { className: 'vw-card-head' },
            h('div', { className: 'vw-card-title' }, h(Icon, { name: 'sliders', size: 16 }), h('span', null, '处理参数')),
            h('span', { className: 'vw-card-hint' }, `${meta.width}×${meta.height} → ${dims.w}×${dims.h}`),
          ),
          h('div', { className: 'vw-quick' },
            h('div', { className: 'vw-quick-label' }, h(Icon, { name: 'spark', size: 13 }), '快捷出片'),
            h('div', { className: 'vw-quick-grid' },
              QUICK_PRESETS.map((p) => h('button', {
                key: p.id,
                type: 'button',
                disabled: busy || !!liveJob,
                className: `vw-quick-btn is-${p.id}`,
                title: `${p.title}：${p.desc}`,
                onClick: () => quickRun(p.id),
              },
                h(Icon, { name: p.icon, size: 17 }),
                h('span', { className: 'vw-quick-copy' },
                  h('span', { className: 'vw-quick-name' }, p.title),
                  h('span', { className: 'vw-quick-desc' }, p.desc),
                ),
              )),
            ),
          ),
          h('div', { className: 'vw-quick-note' },
            '超分预设使用 AnimeVideo v3（适合动漫 / 插画）；实拍素材请在下方换成 x4plus，再点「开始处理」。',
          ),
          h('div', { className: 'vw-tabs', role: 'tablist' },
            TABS.map((tb) => {
              const dot = tb.id === 'sr' ? o.superRes.enabled : tb.id === 'rife' ? o.interpolate.enabled : tb.id === 'filters' ? o.filters.enabled : false
              return h('button', {
                key: tb.id,
                type: 'button',
                role: 'tab',
                'aria-selected': tab === tb.id,
                className: `vw-tab${tab === tb.id ? ' is-active' : ''}`,
                onClick: () => setTab(tb.id),
              },
                h(Icon, { name: tb.icon, size: 15 }),
                h('span', null, tb.label),
                dot ? h('span', { className: 'vw-tab-dot' }) : null,
              )
            }),
          ),
          h('div', { className: 'vw-tab-panel' },
            tab === 'sr' ? renderSRPanel()
              : tab === 'rife' ? renderRifePanel()
                : tab === 'filters' ? renderFiltersPanel()
                  : renderOutputPanel(),
          ),
          h('div', { className: 'vw-plan' },
            h('div', { className: 'vw-plan-head' }, h(Icon, { name: 'spark', size: 14 }), h('span', null, '处理方案')),
            h('div', { className: 'vw-plan-text' }, planText()),
          ),
          renderLiveJob(),
          h('div', { className: 'vw-actions' },
            h('button', {
              type: 'button',
              className: 'vw-btn is-primary vw-run-btn',
              disabled: busy || !!liveJob || !!planError,
              title: planError || '按当前参数开始处理',
              onClick: () => submitJob(),
            },
              busy ? h('span', { className: 'vw-spinner' }) : h(Icon, { name: liveJob ? 'clock' : 'spark', size: 17 }),
              busy ? '正在提交…' : liveJob ? (liveJob.status === 'queued' ? '已排队' : '处理中…') : '开始处理',
            ),
            planError
              ? h('div', { className: 'vw-run-hint is-warn' }, h(Icon, { name: 'info', size: 13 }), h('span', null, planError))
              : h('div', { className: 'vw-run-hint' }, h(Icon, { name: 'clock', size: 13 }), h('span', null, '任务在本机后台队列运行，可以继续浏览素材库')),
          ),
        )
      }

      return h('div', { className: 'vw-page', onDragEnter, onDragOver, onDragLeave, onDrop },
        h('input', {
          ref: fileRef,
          type: 'file',
          accept: 'video/*,.mkv,.mov,.flv,.wmv,.ts,.m2ts',
          multiple: true,
          style: { display: 'none' },
          onChange: onPick,
        }),
        renderHeader(),
        state && loadError ? h('div', { className: 'vw-banner', role: 'status' },
          h(Icon, { name: 'alert', size: 15 }),
          h('span', null, `与本地服务连接中断：${loadError}`),
          h('button', { type: 'button', className: 'vw-banner-btn', onClick: refresh }, '重试'),
        ) : null,
        !state
          ? (loadError
            ? h('div', { className: 'vw-loading' },
              h('div', { className: 'vw-loading-art' }, h(Icon, { name: 'alert', size: 34 })),
              h('div', { className: 'vw-loading-title' }, '暂时读不到本地服务'),
              h('div', { className: 'vw-loading-sub' }, loadError),
              h('button', { type: 'button', className: 'vw-btn is-primary', onClick: refresh },
                h(Icon, { name: 'refresh', size: 16 }), '重新连接',
              ),
            )
            : h('div', { className: 'vw-loading' },
              h('span', { className: 'vw-spinner is-accent', style: { width: 26, height: 26 } }),
              h('div', { className: 'vw-loading-title' }, '正在唤醒本地引擎…'),
              h('div', { className: 'vw-loading-sub' }, '检查显卡与媒体工具'),
            ))
          : h('div', { className: 'vw-layout' }, renderLibrary(), renderStage(), renderControls()),
        dragOver ? h('div', { className: 'vw-drop-overlay' },
          h('div', { className: 'vw-drop-overlay-inner' },
            h(Icon, { name: 'upload', size: 38 }),
            h('div', { className: 'vw-drop-overlay-title' }, '松开鼠标，导入视频'),
            h('div', { className: 'vw-drop-overlay-sub' }, '原片会安全保存在本机素材库'),
          ),
        ) : null,
        confirmDelete ? h('div', {
          className: 'vw-modal',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': '删除素材',
          onClick: (e) => { if (e.target === e.currentTarget) setConfirmDelete(null) },
        },
          h('div', { className: 'vw-modal-card' },
            h('div', { className: 'vw-modal-icon' }, h(Icon, { name: 'trash', size: 22 })),
            h('h3', { className: 'vw-modal-title' }, `删除「${confirmDelete.title}」？`),
            h('p', { className: 'vw-modal-text' }, `原片和 ${confirmDelete.outputs.length} 个成片版本都会从本机删除，无法恢复。`),
            h('div', { className: 'vw-modal-actions' },
              h('button', { type: 'button', className: 'vw-btn is-ghost', onClick: () => setConfirmDelete(null) }, '先留着'),
              h('button', { type: 'button', className: 'vw-btn is-danger', onClick: doDelete },
                h(Icon, { name: 'trash', size: 15 }), '确认删除',
              ),
            ),
          ),
        ) : null,
        h3Open ? h('div', {
          className: 'vw-h3-modal',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': 'MiniMax H3 创作台',
          onClick: (e) => { if (e.target === e.currentTarget) setH3Open(false) },
        },
          h('div', { className: 'vw-h3-shell' },
            h('div', { className: 'vw-h3-bar' },
              h('div', { className: 'vw-h3-bar-left' },
                h('button', {
                  type: 'button',
                  className: 'vw-h3-close',
                  title: '关闭 MiniMax H3 创作台',
                  'aria-label': '关闭 MiniMax H3 创作台',
                  onClick: () => setH3Open(false),
                }, h(Icon, { name: 'x', size: 16 })),
                h('div', { className: 'vw-h3-bar-title' }, 'MiniMax H3 创作台'),
              ),
              h('div', { className: 'vw-h3-bar-actions' },
                h('a', { className: 'vw-btn is-ghost', href: `${BASE}/h3/index.html`, target: '_blank', rel: 'noopener' }, '新窗口打开'),
              ),
            ),
            h('iframe', {
              className: 'vw-h3-frame',
              src: `${BASE}/h3/index.html`,
              title: 'MiniMax H3 Studio',
              allow: 'autoplay; fullscreen',
            }),
          ),
        ) : null,
        toast ? h('div', { className: `vw-toast is-${toast.kind}`, role: 'status' },
          h(Icon, { name: toast.kind === 'error' ? 'alert' : toast.kind === 'success' ? 'check' : 'info', size: 16 }),
          h('span', { className: 'vw-toast-text' }, toast.message),
        ) : null,
      )
    }

    const CSS = `
/* ───────── 视频工作台 · uses DSH theme tokens with dark-friendly fallbacks ───────── */
.vw-page{
  --vw-accent:#ff7a45;
  --vw-accent-2:#ff3d8b;
  --vw-grad:linear-gradient(135deg,#ff7a3d 0%,#ff3d8b 100%);
  --vw-text:var(--dsw-alias-label-primary,#ececf1);
  --vw-text2:var(--dsw-alias-label-secondary,#a8aab5);
  --vw-text3:var(--dsw-alias-label-tertiary,#7f8290);
  --vw-card:var(--dsw-alias-card-fill,var(--dsw-alias-bg-layer-2,#191a20));
  --vw-border:var(--dsw-alias-border-l1,#30323c);
  --vw-border2:var(--dsw-alias-border-l2,#414451);
  --vw-hover:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));
  --vw-ok:var(--dsw-alias-state-success-primary,#2eb67d);
  --vw-err:var(--dsw-alias-state-error-primary,#ff5a65);
  --vw-warn:#e0a23c;
  box-sizing:border-box;
  width:100%;
  max-width:1600px;
  min-height:100%;
  margin:0 auto;
  padding:22px 24px 40px;
  position:relative;
  color:var(--vw-text);
  font-family:var(--dsw-font-family-sans,"Segoe UI","Microsoft YaHei UI","PingFang SC",system-ui,sans-serif);
  font-size:13px;
  line-height:1.5;
  container-type:inline-size;
  container-name:vwpage;
  background:
    radial-gradient(1100px 480px at 6% -8%,rgba(255,122,61,.10),transparent 62%),
    radial-gradient(900px 440px at 100% -4%,rgba(139,92,246,.10),transparent 62%);
  border-radius:18px;
}
.vw-page *,.vw-page *::before,.vw-page *::after{box-sizing:border-box}
.vw-page button,.vw-page select,.vw-page input{font-family:inherit}
.vw-page button:focus-visible,.vw-page a:focus-visible,.vw-page select:focus-visible{outline:2px solid rgba(255,122,61,.72);outline-offset:1px}
.vw-page ::selection{background:rgba(255,122,61,.28)}

/* header */
.vw-top{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px}
.vw-brand{display:flex;align-items:center;gap:12px;min-width:0}
.vw-logo{width:44px;height:44px;border-radius:14px;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:#fff;
  background:linear-gradient(135deg,#ff7a3d 0%,#ff3d8b 58%,#a855f7 100%);
  box-shadow:0 10px 22px -9px rgba(255,70,105,.65),inset 0 1px 0 rgba(255,255,255,.38)}
.vw-title-wrap{min-width:0}
.vw-title{margin:0;font-size:21px;line-height:1.2;font-weight:700;letter-spacing:.3px;color:var(--vw-text)}
.vw-sub{margin:4px 0 0;font-size:12px;line-height:1.4;color:var(--vw-text2)}
.vw-status{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.vw-pill{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border-radius:999px;border:1px solid var(--vw-border);
  background:var(--vw-card);color:var(--vw-text2);font-size:11.5px;max-width:300px;cursor:default;white-space:nowrap}
.vw-pill-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vw-dot{width:7px;height:7px;border-radius:50%;background:#9297a3;flex-shrink:0}
.vw-pill.is-ok .vw-dot{background:var(--vw-ok);box-shadow:0 0 0 3px rgba(46,182,125,.16)}
.vw-pill.is-warn .vw-dot{background:var(--vw-warn);box-shadow:0 0 0 3px rgba(224,162,60,.16)}
.vw-refresh{width:30px;height:30px;border:1px solid var(--vw-border);border-radius:999px;background:var(--vw-card)}

/* layout + cards */
.vw-layout{display:grid;grid-template-columns:236px minmax(0,1fr) 348px;grid-template-areas:"lib stage ctrl";gap:14px;align-items:start}
.vw-card{min-width:0;background:var(--vw-card);border:1px solid var(--vw-border);border-radius:18px;
  box-shadow:0 14px 34px -22px rgba(0,0,0,.35),0 1px 2px rgba(0,0,0,.05)}
.vw-library{grid-area:lib;padding:14px;display:flex;flex-direction:column;gap:11px;min-width:0}
.vw-stage{grid-area:stage;padding:16px;display:flex;flex-direction:column;gap:12px;min-height:430px;min-width:0}
.vw-controls{grid-area:ctrl;padding:14px;display:flex;flex-direction:column;gap:11px;min-width:0}
.vw-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:24px}
.vw-card-title{display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:650;letter-spacing:.2px;color:var(--vw-text)}
.vw-card-title svg{color:#ff8a5c}
.vw-card-hint{font-size:11px;color:var(--vw-text3);font-variant-numeric:tabular-nums;white-space:nowrap}
.vw-count{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border-radius:999px;
  background:var(--vw-hover);color:var(--vw-text2);font-size:10.5px;font-weight:650;font-variant-numeric:tabular-nums}
.vw-label{font-size:12px;font-weight:600;color:var(--vw-text)}

/* upload zone */
.vw-drop{appearance:none;width:100%;border:1px dashed var(--vw-border2);background:transparent;color:var(--vw-text);cursor:pointer;border-radius:12px;
  transition:border-color .15s,background .15s,color .15s,transform .15s}
.vw-drop:hover{border-color:rgba(255,122,61,.65);background:rgba(255,122,61,.07)}
.vw-drop-compact{display:flex;align-items:center;justify-content:center;gap:6px;padding:9px 10px;font-size:12px;font-weight:600}
.vw-drop-compact svg{color:#ff8a5c}
.vw-drop-limit{margin-left:auto;font-weight:400;font-size:10.5px;color:var(--vw-text3)}
.vw-drop-empty{padding:24px 14px 22px;display:flex;flex-direction:column;align-items:center;gap:7px;
  background:linear-gradient(180deg,rgba(255,122,61,.09),rgba(255,61,139,.035));border-color:rgba(255,122,61,.42)}
.vw-drop-empty:hover{transform:translateY(-1px);background:linear-gradient(180deg,rgba(255,122,61,.13),rgba(255,61,139,.05))}
.vw-drop-icon{width:46px;height:46px;border-radius:14px;display:flex;align-items:center;justify-content:center;color:#fff;background:var(--vw-grad);
  box-shadow:0 10px 20px -8px rgba(255,80,100,.6),inset 0 1px 0 rgba(255,255,255,.3)}
.vw-drop-title{font-size:13px;font-weight:650;color:var(--vw-text)}
.vw-drop-sub{font-size:11px;line-height:1.55;color:var(--vw-text3);text-align:center}
.vw-uploading{border:1px solid rgba(255,122,61,.35);background:rgba(255,122,61,.07);border-radius:12px;padding:10px 11px;display:flex;flex-direction:column;gap:6px}
.vw-uploading-top{display:flex;justify-content:space-between;gap:8px;font-size:12px;font-weight:650;color:var(--vw-text)}
.vw-uploading-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-uploading-pct{color:#ff8a5c;font-variant-numeric:tabular-nums;flex-shrink:0}
.vw-uploading-file{font-size:11px;color:var(--vw-text2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-upload-bar{height:5px;border-radius:99px;background:rgba(127,127,127,.22);overflow:hidden}
.vw-upload-fill{height:100%;border-radius:inherit;background:var(--vw-grad);transition:width .15s linear}
.vw-uploading-sub{font-size:10.5px;color:var(--vw-text3)}
.vw-lib-tip{display:flex;gap:6px;align-items:flex-start;font-size:10.5px;line-height:1.6;color:var(--vw-text3);padding:0 1px 1px}
.vw-lib-tip svg{margin-top:1px;flex-shrink:0}

/* library */
.vw-asset-list{display:flex;flex-direction:column;gap:5px;overflow-y:auto;padding-right:2px;max-height:620px}
.vw-asset-list::-webkit-scrollbar{width:6px}
.vw-asset-list::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l2,rgba(127,127,127,.35));border-radius:99px}
.vw-asset{position:relative;display:flex;border-radius:12px;border:1px solid transparent;transition:background .15s,border-color .15s}
.vw-asset:hover{background:var(--vw-hover)}
.vw-asset.is-active{background:rgba(255,122,61,.09);border-color:rgba(255,122,61,.38)}
.vw-asset-open{flex:1;min-width:0;display:flex;align-items:center;gap:9px;padding:7px 29px 7px 7px;border:0;border-radius:12px;background:transparent;color:inherit;text-align:left;cursor:pointer}
.vw-asset-thumb{width:62px;height:40px;flex-shrink:0;border-radius:8px;background:#0c0d12;display:flex;align-items:center;justify-content:center;overflow:hidden;color:#6b6e7d;border:1px solid rgba(255,255,255,.06)}
.vw-asset-thumb img{display:block;width:100%;height:100%;object-fit:cover}
.vw-asset-info{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.vw-asset-name{font-size:12px;font-weight:650;color:var(--vw-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-asset-meta{font-size:10px;color:var(--vw-text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.vw-asset-badges{display:flex;gap:4px;flex-wrap:wrap;min-height:16px;align-items:center}
.vw-chip{display:inline-flex;align-items:center;gap:3px;max-width:100%;padding:3px 6px;border-radius:99px;background:var(--vw-hover);color:var(--vw-text2);
  font-size:9.5px;line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-chip.is-live{background:rgba(255,122,61,.15);color:#ff8a5c}
.vw-chip.is-done{background:rgba(46,182,125,.14);color:var(--vw-ok)}
.vw-asset-del{position:absolute;right:3px;top:50%;transform:translateY(-50%);width:25px;height:25px;border:0;border-radius:8px;background:transparent;color:var(--vw-text3);
  display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:0;transition:opacity .15s,background .15s,color .15s}
.vw-asset:hover .vw-asset-del,.vw-asset.is-active .vw-asset-del,.vw-asset-del:focus-visible{opacity:1}
.vw-asset-del:hover{background:rgba(255,90,101,.15);color:var(--vw-err)}
.vw-spinner{width:12px;height:12px;border-radius:50%;border:2px solid rgba(127,127,127,.3);border-top-color:#ff8a5c;display:inline-block;flex-shrink:0;animation:vw-spin .8s linear infinite}
.vw-spinner.is-accent{width:18px;height:18px;border-width:2.5px}
@keyframes vw-spin{to{transform:rotate(360deg)}}

/* stage */
.vw-stage-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:42px 22px;min-height:440px}
.vw-empty-art{width:90px;height:90px;border-radius:28px;display:flex;align-items:center;justify-content:center;color:#fff;margin-bottom:18px;transform:rotate(-4deg);
  background:linear-gradient(135deg,#ff7a3d,#ff3d8b 56%,#8b5cf6);box-shadow:0 24px 48px -18px rgba(255,70,110,.58),inset 0 1px 0 rgba(255,255,255,.36)}
.vw-empty-title{margin:0 0 8px;font-size:20px;font-weight:700;color:var(--vw-text)}
.vw-empty-text{margin:0 0 20px;max-width:360px;font-size:13px;line-height:1.7;color:var(--vw-text2)}
.vw-empty-feats{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 16px;margin-top:22px;font-size:11.5px;color:var(--vw-text3)}
.vw-empty-feats span{display:inline-flex;align-items:center;gap:5px}
.vw-empty-feats svg{color:#ff8a5c}
.vw-stage-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;min-width:0}
.vw-stage-title-wrap{flex:1;min-width:0}
.vw-asset-title{margin:0;font-size:16px;font-weight:700;color:var(--vw-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-asset-sub{display:flex;align-items:center;flex-wrap:wrap;gap:4px 7px;margin-top:5px;font-size:11px;color:var(--vw-text3);font-variant-numeric:tabular-nums}
.vw-asset-sub i{display:inline-block;width:3px;height:3px;border-radius:50%;background:var(--vw-text3);opacity:.6}
.vw-view-toggle{display:inline-flex;padding:3px;border-radius:10px;background:var(--vw-hover);flex-shrink:0}
.vw-video-wrap{position:relative;border-radius:14px;overflow:hidden;background:#05060a;border:1px solid var(--vw-border);box-shadow:0 16px 32px -22px rgba(0,0,0,.6)}
.vw-video{display:block;width:100%;max-height:440px;min-height:180px;background:#05060a;object-fit:contain;color-scheme:dark}
.vw-preview-tag{position:absolute;left:10px;top:10px;display:inline-flex;align-items:center;gap:5px;padding:5px 9px;border-radius:8px;
  background:rgba(10,11,16,.72);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.13);color:#eceef4;font-size:10.5px;font-weight:650;letter-spacing:.2px;pointer-events:none}
.vw-preview-tag.is-output{background:linear-gradient(135deg,rgba(255,122,61,.94),rgba(255,61,139,.94));border-color:rgba(255,255,255,.25);color:#fff}
.vw-stage-live{display:flex;align-items:center;gap:8px;padding:8px 11px;border-radius:10px;border:1px solid rgba(255,122,61,.22);background:rgba(255,122,61,.08);font-size:12px;color:#ff8a5c}
.vw-outputs{display:flex;flex-direction:column;gap:8px;min-width:0}
.vw-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.vw-section-title{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:650;color:var(--vw-text)}
.vw-section-title svg{color:#ff8a5c}
.vw-muted-box{padding:14px 13px;border:1px dashed var(--vw-border2);border-radius:12px;font-size:12px;line-height:1.65;color:var(--vw-text3)}
.vw-output-list{display:flex;flex-direction:column;gap:6px}
.vw-output-row{display:flex;align-items:center;gap:5px;padding:5px 6px 5px 5px;border:1px solid var(--vw-border);border-radius:12px;min-width:0;transition:border-color .15s,background .15s}
.vw-output-row:hover{border-color:var(--vw-border2);background:var(--vw-hover)}
.vw-output-row.is-selected{border-color:rgba(255,122,61,.5);background:rgba(255,122,61,.07)}
.vw-out-open{flex:1;min-width:0;display:flex;align-items:center;gap:9px;padding:4px 4px 4px 5px;border:0;border-radius:9px;background:transparent;color:inherit;text-align:left;cursor:pointer}
.vw-out-play{width:30px;height:30px;border-radius:9px;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:#fff;background:var(--vw-grad);box-shadow:0 5px 12px -5px rgba(255,80,100,.6)}
.vw-out-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.vw-out-title{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:650;color:var(--vw-text);white-space:nowrap}
.vw-out-res{padding:1px 5px;border-radius:5px;background:rgba(255,122,61,.13);color:#ff8a5c;font-size:9.5px;font-weight:650;font-variant-numeric:tabular-nums}
.vw-out-sub{font-size:10.5px;color:var(--vw-text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.vw-out-actions{display:flex;gap:2px;flex-shrink:0}
.vw-icon-btn{width:29px;height:29px;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:8px;background:transparent;color:var(--vw-text2);cursor:pointer;text-decoration:none;flex-shrink:0;transition:background .15s,color .15s}
.vw-icon-btn:hover{background:var(--vw-hover);color:var(--vw-text)}
.vw-history{display:flex;flex-direction:column;gap:6px;margin-top:2px;padding-top:10px;border-top:1px solid var(--vw-border)}
.vw-history-title{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:650;color:var(--vw-text2)}
.vw-history-title svg{color:var(--vw-err)}
.vw-history-row{display:flex;align-items:flex-start;gap:7px;font-size:11px;line-height:1.5;min-width:0}
.vw-history-status{flex-shrink:0;padding:2px 6px;border-radius:5px;background:rgba(255,90,101,.12);color:var(--vw-err);font-size:10px;font-weight:650}
.vw-history-body{display:flex;flex-direction:column;gap:2px;min-width:0}
.vw-history-summary{color:var(--vw-text2);word-break:break-word}
.vw-history-err{color:var(--vw-text3);word-break:break-word}

/* quick presets + tabs */
.vw-quick{display:flex;flex-direction:column;gap:7px}
.vw-quick-label{display:flex;align-items:center;gap:5px;font-size:10.5px;font-weight:650;letter-spacing:.4px;color:var(--vw-text3)}
.vw-quick-label svg{color:#ff8a5c}
.vw-quick-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.vw-quick-btn{display:flex;flex-direction:column;align-items:flex-start;gap:5px;min-width:0;padding:9px 8px 8px;border-radius:11px;border:1px solid var(--vw-border);
  background:rgba(127,127,127,.055);color:var(--vw-text);text-align:left;cursor:pointer;transition:border-color .15s,background .15s,transform .15s}
.vw-quick-btn:hover:not(:disabled){border-color:rgba(255,122,61,.55);background:rgba(255,122,61,.08);transform:translateY(-1px)}
.vw-quick-btn:disabled{opacity:.48;cursor:not-allowed}
.vw-quick-btn svg{color:#ff8a5c}
.vw-quick-btn.is-combo{background:linear-gradient(135deg,rgba(255,122,61,.11),rgba(168,85,247,.11));border-color:rgba(255,122,61,.3)}
.vw-quick-copy{display:flex;flex-direction:column;gap:2px;min-width:0;width:100%}
.vw-quick-name{font-size:12px;font-weight:650;white-space:nowrap}
.vw-quick-desc{font-size:9.5px;color:var(--vw-text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.vw-quick-note{margin-top:-4px;font-size:10.5px;line-height:1.55;color:var(--vw-text3)}
.vw-tabs{display:flex;gap:3px;padding:3px;border-radius:12px;background:rgba(127,127,127,.12);min-width:0}
.vw-tab{position:relative;flex:1;min-width:0;display:flex;align-items:center;justify-content:center;gap:4px;padding:7px 1px;border:0;border-radius:9px;
  background:transparent;color:var(--vw-text2);font-size:11px;font-weight:650;white-space:nowrap;cursor:pointer;transition:background .15s,color .15s,box-shadow .15s}
.vw-tab:hover{color:var(--vw-text)}
.vw-tab.is-active{background:var(--vw-card);color:var(--vw-text);box-shadow:0 2px 8px -3px rgba(0,0,0,.3)}
.vw-tab.is-active svg{color:#ff8a5c}
.vw-tab-dot{width:5px;height:5px;border-radius:50%;background:#ff7a5c;flex-shrink:0}
.vw-tab-panel{min-width:0}
.vw-tab-body{display:flex;flex-direction:column;gap:12px;min-width:0}
.vw-tab-body.is-muted{opacity:.55}

/* switch */
.vw-switch-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 12px;border-radius:13px;border:1px solid var(--vw-border);background:rgba(127,127,127,.065)}
.vw-switch-copy{min-width:0;display:flex;flex-direction:column;gap:2px}
.vw-switch-title{font-size:13px;font-weight:650;color:var(--vw-text)}
.vw-switch-sub{font-size:11px;line-height:1.5;color:var(--vw-text3)}
.vw-switch{position:relative;width:40px;height:23px;padding:0;border:0;border-radius:99px;background:rgba(127,127,127,.36);cursor:pointer;flex-shrink:0;transition:background .2s}
.vw-switch.is-on{background:var(--vw-grad)}
.vw-switch-knob{position:absolute;left:2.5px;top:2.5px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.32);transition:transform .2s}
.vw-switch.is-on .vw-switch-knob{transform:translateX(17px)}
.vw-switch:disabled{opacity:.5;cursor:not-allowed}

/* fields, ranges, segments, models */
.vw-field{display:flex;flex-direction:column;gap:6px;min-width:0}
.vw-field-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.vw-field-label{font-size:12px;font-weight:600;color:var(--vw-text)}
.vw-num{font-size:11px;font-weight:650;color:#ff8a5c;background:rgba(255,122,61,.12);padding:2px 7px;border-radius:6px;font-variant-numeric:tabular-nums;white-space:nowrap}
.vw-hint{font-size:11px;line-height:1.55;color:var(--vw-text3)}
.vw-range{--vw-fill:0%;appearance:none;-webkit-appearance:none;display:block;width:100%;height:18px;margin:0;padding:0;background:transparent;cursor:pointer}
.vw-range::-webkit-slider-runnable-track{height:5px;border-radius:99px;
  background:linear-gradient(to right,#ff7a3d 0%,#ff3d8b var(--vw-fill),rgba(127,127,127,.28) var(--vw-fill),rgba(127,127,127,.28) 100%)}
.vw-range::-webkit-slider-thumb{-webkit-appearance:none;width:15px;height:15px;margin-top:-5px;border-radius:50%;background:#fff;border:2px solid #ff7a5c;box-shadow:0 2px 6px rgba(0,0,0,.3);transition:transform .12s}
.vw-range:hover::-webkit-slider-thumb{transform:scale(1.12)}
.vw-range::-moz-range-track{height:5px;border-radius:99px;background:rgba(127,127,127,.28)}
.vw-range::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#fff;border:2px solid #ff7a5c}
.vw-seg{display:flex;gap:3px;padding:3px;border-radius:10px;background:rgba(127,127,127,.12);min-width:0}
.vw-seg.is-disabled{opacity:.45}
.vw-seg-btn{flex:1;min-width:0;border:0;border-radius:8px;padding:7px 6px;background:transparent;color:var(--vw-text2);font-size:12px;font-weight:600;line-height:1.2;white-space:nowrap;cursor:pointer;transition:background .15s,color .15s,box-shadow .15s}
.vw-seg-btn:hover:not(:disabled){color:var(--vw-text)}
.vw-seg-btn.is-active{background:var(--vw-card);color:var(--vw-text);box-shadow:0 2px 7px -3px rgba(0,0,0,.35)}
.vw-seg-btn:disabled{opacity:.55;cursor:not-allowed}
.vw-view-toggle .vw-seg-btn{flex:none;padding:5px 13px;font-size:11.5px;border-radius:8px}
.vw-models{display:flex;flex-direction:column;gap:5px}
.vw-model{display:flex;align-items:flex-start;gap:8px;width:100%;padding:8px 9px;border:1px solid var(--vw-border);border-radius:11px;background:transparent;color:var(--vw-text);text-align:left;cursor:pointer;transition:border-color .15s,background .15s}
.vw-model:hover:not(:disabled){border-color:var(--vw-border2);background:var(--vw-hover)}
.vw-model.is-active{border-color:rgba(255,122,61,.55);background:rgba(255,122,61,.07)}
.vw-model:disabled{cursor:not-allowed}
.vw-model-radio{width:15px;height:15px;margin-top:2px;border-radius:50%;border:1.5px solid var(--vw-text3);display:flex;align-items:center;justify-content:center;flex-shrink:0}
.vw-model.is-active .vw-model-radio{border-color:#ff7a5c}
.vw-model-radio-dot{display:block;width:7px;height:7px;border-radius:50%;background:var(--vw-grad)}
.vw-model-copy{display:flex;flex-direction:column;gap:2px;min-width:0}
.vw-model-name{font-size:12px;font-weight:650;line-height:1.35}
.vw-model-desc{font-size:10.5px;line-height:1.45;color:var(--vw-text3)}
.vw-select{font-size:12px;color:var(--vw-text);background:var(--vw-card);border:1px solid var(--vw-border);border-radius:9px;padding:6px 8px;outline:none;cursor:pointer;max-width:150px}
.vw-select option{background:var(--vw-card);color:var(--vw-text)}
.vw-select-full{width:100%;max-width:none;padding:8px 9px}
.vw-select:disabled{opacity:.5;cursor:not-allowed}
.vw-select:focus-visible{border-color:#ff8a5c;box-shadow:0 0 0 2px rgba(255,122,61,.22)}
.vw-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.vw-row-copy{display:flex;flex-direction:column;gap:2px;min-width:0}
.vw-info{display:flex;align-items:flex-start;gap:7px;padding:9px 10px;border-radius:10px;border:1px solid rgba(255,122,61,.17);background:rgba(255,122,61,.07);font-size:11.5px;line-height:1.55;color:var(--vw-text2)}
.vw-info svg{color:#ff8a5c;margin-top:1px}
.vw-info > div{min-width:0;flex:1}
.vw-info.is-warn{border-color:rgba(255,90,101,.26);background:rgba(255,90,101,.09);color:var(--vw-err)}
.vw-info-path{margin-top:2px;font-family:Consolas,"Cascadia Mono",monospace;font-size:10.5px;line-height:1.45;color:var(--vw-text3);word-break:break-all}
.vw-note{font-size:11px;line-height:1.65;color:var(--vw-text3)}
.vw-panel-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.vw-reset{display:inline-flex;align-items:center;gap:4px;padding:4px 6px;border:0;border-radius:7px;background:transparent;color:var(--vw-text2);font-size:11px;font-weight:600;cursor:pointer;flex-shrink:0}
.vw-reset:hover{background:var(--vw-hover);color:var(--vw-text)}

/* plan + actions + live progress */
.vw-plan{display:flex;flex-direction:column;gap:4px;padding:10px 11px;border-radius:12px;border:1px dashed var(--vw-border2);background:rgba(127,127,127,.05)}
.vw-plan-head{display:flex;align-items:center;gap:5px;font-size:10.5px;font-weight:650;letter-spacing:.4px;color:var(--vw-text3)}
.vw-plan-head svg{color:#ff8a5c}
.vw-plan-text{font-size:11.5px;line-height:1.6;color:var(--vw-text);word-break:break-word}
.vw-actions{display:flex;flex-direction:column;gap:7px}
.vw-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:10px 14px;border:1px solid transparent;border-radius:11px;font-size:13px;font-weight:650;line-height:1.25;white-space:nowrap;cursor:pointer;text-decoration:none;
  transition:transform .12s,box-shadow .15s,background .15s,border-color .15s,color .15s}
.vw-btn:disabled{opacity:.5;cursor:not-allowed}
.vw-btn.is-primary{color:#fff;background:var(--vw-grad);box-shadow:0 10px 22px -10px rgba(255,80,100,.68),inset 0 1px 0 rgba(255,255,255,.22)}
.vw-btn.is-primary:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 14px 26px -10px rgba(255,80,100,.74),inset 0 1px 0 rgba(255,255,255,.25)}
.vw-btn.is-primary:active:not(:disabled){transform:translateY(0)}
.vw-btn.is-ghost{background:transparent;border-color:var(--vw-border);color:var(--vw-text2)}
.vw-btn.is-ghost:hover:not(:disabled){background:var(--vw-hover);color:var(--vw-text)}
.vw-btn.is-danger{background:#e5484d;color:#fff;box-shadow:0 8px 18px -10px rgba(229,72,77,.65)}
.vw-btn.is-danger:hover{background:#d63d42}
.vw-btn.is-small{padding:6px 10px;border-radius:9px;font-size:11.5px}
.vw-run-btn{width:100%;padding:12px 14px;font-size:13.5px}
.vw-btn:disabled .vw-spinner{border-top-color:#fff}
.vw-run-hint{display:flex;align-items:flex-start;gap:5px;font-size:10.5px;line-height:1.5;color:var(--vw-text3)}
.vw-run-hint svg{margin-top:1px;flex-shrink:0}
.vw-run-hint.is-warn{color:var(--vw-warn)}
.vw-live{display:flex;flex-direction:column;gap:7px;padding:11px 12px;border-radius:13px;border:1px solid rgba(255,122,61,.28);
  background:linear-gradient(160deg,rgba(255,122,61,.09),rgba(255,61,139,.05))}
.vw-live-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.vw-live-title{font-size:12.5px;font-weight:650;color:var(--vw-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-live-pct{font-size:14px;font-weight:700;color:#ff8a5c;font-variant-numeric:tabular-nums;flex-shrink:0}
.vw-progress{height:7px;border-radius:99px;background:rgba(127,127,127,.22);overflow:hidden}
.vw-progress-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#ff7a3d,#ff3d8b,#ff7a3d);background-size:200% 100%;animation:vw-flow 1.6s linear infinite;transition:width .45s ease}
@keyframes vw-flow{from{background-position:0% 0}to{background-position:200% 0}}
.vw-live-foot{display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:var(--vw-text2);font-variant-numeric:tabular-nums}
.vw-live-detail{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-live-time{flex-shrink:0;color:var(--vw-text3)}
.vw-live-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:1px solid rgba(127,127,127,.16)}
.vw-live-summary{min-width:0;font-size:10.5px;color:var(--vw-text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vw-empty-controls{display:flex;flex-direction:column;gap:10px;padding:8px 4px 6px}
.vw-empty-controls-art{width:54px;height:54px;border-radius:16px;display:flex;align-items:center;justify-content:center;color:#ff8a5c;background:rgba(255,122,61,.1);border:1px solid rgba(255,122,61,.2)}
.vw-empty-controls h3{margin:2px 0 0;font-size:15px;font-weight:700;color:var(--vw-text)}
.vw-steps{display:flex;flex-direction:column;gap:10px;margin-top:2px}
.vw-step{display:flex;align-items:flex-start;gap:9px}
.vw-step-num{width:22px;height:22px;border-radius:7px;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:rgba(255,122,61,.12);color:#ff8a5c;font-size:11px;font-weight:700}
.vw-step-copy{display:flex;flex-direction:column;gap:2px;min-width:0}
.vw-step-title{font-size:12.5px;font-weight:650;color:var(--vw-text)}
.vw-step-desc{font-size:11px;line-height:1.5;color:var(--vw-text3)}

/* loading, banners, overlay, modal, toast */
.vw-loading{min-height:420px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:30px;text-align:center}
.vw-loading-art{width:74px;height:74px;border-radius:22px;display:flex;align-items:center;justify-content:center;background:rgba(255,90,101,.1);color:var(--vw-err)}
.vw-loading-title{font-size:16px;font-weight:700;color:var(--vw-text)}
.vw-loading-sub{max-width:420px;font-size:12px;line-height:1.6;color:var(--vw-text3);word-break:break-word}
.vw-banner{display:flex;align-items:center;gap:8px;margin-bottom:12px;padding:9px 12px;border-radius:11px;border:1px solid rgba(255,90,101,.25);background:rgba(255,90,101,.1);color:var(--vw-err);font-size:12px}
.vw-banner span{flex:1;min-width:0;word-break:break-word}
.vw-banner-btn{padding:4px 10px;border:1px solid rgba(255,90,101,.35);border-radius:8px;background:transparent;color:var(--vw-err);font-size:11.5px;font-weight:650;cursor:pointer}
.vw-drop-overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(10,11,16,.62);backdrop-filter:blur(6px);animation:vw-fade .15s ease}
.vw-drop-overlay-inner{width:min(480px,100%);display:flex;flex-direction:column;align-items:center;gap:10px;padding:46px 24px;border:2px dashed rgba(255,255,255,.55);border-radius:24px;text-align:center;color:#fff;
  background:linear-gradient(135deg,rgba(255,122,61,.27),rgba(168,85,247,.24))}
.vw-drop-overlay-title{font-size:20px;font-weight:700}
.vw-drop-overlay-sub{font-size:13px;opacity:.82}
.vw-modal{position:fixed;inset:0;z-index:1050;display:flex;align-items:center;justify-content:center;padding:22px;background:rgba(8,9,12,.55);backdrop-filter:blur(4px);animation:vw-fade .15s ease}
.vw-modal-card{width:min(390px,100%);display:flex;flex-direction:column;align-items:center;gap:8px;padding:20px;border-radius:18px;border:1px solid var(--vw-border);background:var(--vw-card);text-align:center;
  box-shadow:0 24px 60px -20px rgba(0,0,0,.6)}
.vw-modal-icon{width:48px;height:48px;border-radius:15px;display:flex;align-items:center;justify-content:center;background:rgba(255,90,101,.12);color:var(--vw-err)}
.vw-modal-title{margin:2px 0 0;max-width:100%;font-size:15.5px;font-weight:700;color:var(--vw-text);word-break:break-word}
.vw-modal-text{margin:0;font-size:12px;line-height:1.65;color:var(--vw-text2)}
.vw-modal-actions{display:flex;gap:8px;width:100%;margin-top:8px}
.vw-modal-actions .vw-btn{flex:1}
.vw-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:1100;display:flex;align-items:center;gap:8px;max-width:min(620px,calc(100vw - 32px));padding:10px 14px;border-radius:12px;
  border:1px solid rgba(255,255,255,.1);background:#1d1e25;color:#f1f1f5;font-size:12.5px;line-height:1.5;box-shadow:0 16px 40px -12px rgba(0,0,0,.55);animation:vw-rise .2s ease}
.vw-toast.is-success svg{color:#45d49a}
.vw-toast.is-error svg{color:#ff7a85}
.vw-toast.is-info svg{color:#8ab4ff}
.vw-toast-text{min-width:0;word-break:break-word}
.vw-h3-entry{padding:7px 12px!important;font-size:12px!important;white-space:nowrap}
.vw-h3-modal{position:fixed;inset:0;z-index:9999;background:rgba(4,6,12,.78);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:16px;animation:vw-fade .18s ease}
.vw-h3-shell{width:min(1760px,100%);height:min(1040px,calc(100vh - 32px));background:#0b0d14;border:1px solid rgba(139,92,246,.35);border-radius:16px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 30px 90px rgba(0,0,0,.65)}
.vw-h3-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;background:linear-gradient(90deg,rgba(139,92,246,.22),rgba(34,211,238,.10));border-bottom:1px solid rgba(255,255,255,.08);flex:none}
.vw-h3-bar-left{display:flex;align-items:center;gap:8px;min-width:0;position:relative;z-index:2}
.vw-h3-close{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:1px solid rgba(255,255,255,.16);border-radius:7px;background:rgba(255,255,255,.06);color:#eef1ff;cursor:pointer;flex:none;transition:background .15s ease,color .15s ease,border-color .15s ease}
.vw-h3-close:hover{background:rgba(255,90,101,.22);border-color:rgba(255,90,101,.55);color:#fff}
.vw-h3-close:focus-visible{outline:2px solid #9f8cff;outline-offset:2px}
.vw-h3-bar-title{font-size:13px;font-weight:700;color:#eef1ff;letter-spacing:.2px}
.vw-h3-bar-actions{display:flex;gap:8px;align-items:center}
.vw-h3-bar-actions .vw-btn{padding:5px 10px;font-size:11.5px;text-decoration:none}
.vw-h3-frame{flex:1;width:100%;border:0;background:#0b0d14;min-height:0}
@keyframes vw-rise{from{opacity:0;transform:translate(-50%,10px)}to{opacity:1;transform:translate(-50%,0)}}
@keyframes vw-fade{from{opacity:0}to{opacity:1}}

/* container-driven responsiveness (DSH main column width, not viewport) */
@container vwpage (max-width:1160px){
  .vw-layout{grid-template-columns:224px minmax(0,1fr);grid-template-areas:"lib stage" "ctrl ctrl"}
  .vw-asset-list{max-height:540px}
  .vw-controls .vw-quick-grid{max-width:560px}
  .vw-controls .vw-tab-panel{max-width:760px;width:100%}
  .vw-controls .vw-plan,.vw-controls .vw-actions,.vw-controls .vw-live{max-width:760px;width:100%}
  .vw-controls .vw-tabs{max-width:560px}
}
@container vwpage (max-width:760px){
  .vw-layout{grid-template-columns:minmax(0,1fr);grid-template-areas:"lib" "stage" "ctrl"}
  .vw-asset-list{max-height:260px}
  .vw-video{max-height:360px}
  .vw-tab{font-size:10.5px;gap:3px}
  .vw-controls .vw-quick-grid,.vw-controls .vw-tab-panel,.vw-controls .vw-plan,.vw-controls .vw-actions,.vw-controls .vw-live,.vw-controls .vw-tabs{max-width:none}
}
@media (max-width:640px){
  .vw-page{padding:16px 12px 30px}
  .vw-title{font-size:19px}
  .vw-sub{font-size:11px}
  .vw-status{width:100%}
  .vw-pill{max-width:100%}
}
`

    function apply(ctx) {
      ctx.effect(() => {
        const style = document.createElement('style')
        style.setAttribute('data-plugin', 'dsh-video-workbench')
        style.textContent = CSS
        document.head.appendChild(style)
        return () => style.remove()
      }, 'video-workbench: styles')

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: 'video-workbench',
        order: 18,
        label: () => '视频工作台',
      }, (props) => h(Icon, { name: 'clapper', size: (props && props.size) || 18 })))

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: 'video-workbench',
      }, () => h(App)))
    }

    exports.apply = apply
    exports.inject = ['slots']
    exports.name = 'video-workbench'
    exports.__test = { mergeOptions, buildPresetOptions, targetDims, finalDims, describeOptions, fmtBytes, fmtDuration }
    return module.exports
  },
})
