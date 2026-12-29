(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const API_ROOT = (() => {
    let p = location.pathname || '/';
    // The DSH workbench embeds this page at `/h3/index.html` (without a
    // backend restart), so strip the file component as well as a trailing
    // slash to recover the mounted H3 Studio root.
    p = p.replace(/\/index\.html$/, '');
    if (p.endsWith('/')) p = p.slice(0, -1);
    return p;
  })();
  const state = {
    health: null, modes: [], presets: [], loras: [], samplers: [], schedulers: [], mode: 't2v',
    engines: [], promptTemplates: [],
    uploads: [], jobs: [], drafts: [], busy: false, pollTimer: null, toastTimer: null,
    modeTouchedSteps: false,
    video: null, videoUploading: false, viggleInit: false,
    promptSource: '', promptAutoIdea: '', negativeSource: '',
    cameraLibrary: { presets: [], categories: [], loras: [], trigger: 'camera motion', loraStrengthRange: [0.8, 1.0] },
    cameraCategory: 'all', cameraPresetId: '', cameraMotionDirty: false,
  };
  const MODE_HINT = {
    t2v: '文生视频不需要上传图片；直接写想法或完整提示词。',
    i2v: '图1=首帧；可再上传图2作为尾帧，模型会朝尾帧运动。',
    ref: '上传 1–9 张参考图，图1为主角/主体；提示词用 <Picture 1> 指向它。',
    replace: '图1=要保留的人物身份；图2=目标场景/原画面。参考驱动重绘，不是像素级换脸。',
    viggle: '图1=要换进去的主角；再在下方上传源视频。动作、场景与运镜由源视频驱动，外观由角色图驱动。',
  };
  const MODE_LABEL = { t2v: '文生视频', i2v: '图生视频', ref: '参考生视频', replace: '人物替换', viggle: '视频换人' };
  const DEFAULT_SAMPLER = 'res_multistep';
  const DEFAULT_SCHEDULER = 'simple';

  function loraByName(name) {
    return state.loras.find((l) => l.name === name) || null;
  }

  function autoLoraForMode(mode) {
    return state.loras.find((l) => (l.auto_for_modes || []).includes(mode)) || null;
  }

  function currentLora() {
    if (state.mode === 'viggle') return null;
    const raw = $('#lora').value;
    if (raw === 'none') return null;
    if (!raw) return autoLoraForMode(state.mode);
    return loraByName(raw);
  }

  function cameraSupportedMode(mode) {
    return mode === 't2v' || mode === 'i2v';
  }

  function cameraSupported() {
    return cameraSupportedMode(state.mode);
  }

  function cameraPresets() {
    return (state.cameraLibrary && state.cameraLibrary.presets) || [];
  }

  function cameraPresetById(id) {
    return cameraPresets().find((p) => p.id === id) || null;
  }

  function selectedCameraPreset() {
    return cameraPresetById(state.cameraPresetId) || cameraPresets()[0] || null;
  }

  function cameraAvailableLoras() {
    const list = (state.cameraLibrary && state.cameraLibrary.loras) || [];
    return list.filter((l) => state.loras.some((x) => x.name === l.name));
  }

  function isCameraLora(name) {
    const meta = loraByName(name);
    return !!(meta && String(meta.trigger || '').trim().toLowerCase() === 'camera motion');
  }

  function currentCameraLoraName() {
    const available = cameraAvailableLoras();
    const selected = $('#cameraLora') ? $('#cameraLora').value : '';
    if (selected && available.some((l) => l.name === selected)) return selected;
    const preferred = (state.cameraLibrary && state.cameraLibrary.defaultLora) || '';
    if (preferred && available.some((l) => l.name === preferred)) return preferred;
    return available[0] ? available[0].name : '';
  }

  function cameraRequest() {
    const enabled = !!($('#cameraApply') && $('#cameraApply').checked && cameraSupported());
    if (!enabled) {
      return { camera_apply: false, camera_lora: '', camera_preset: '', camera_title: '', camera_motion: '' };
    }
    const preset = selectedCameraPreset();
    const motion = $('#cameraMotion').value.trim();
    const title = state.cameraMotionDirty ? '自定义运镜' : ((preset && preset.title) || '自定义运镜');
    return {
      camera_apply: true,
      camera_lora: currentCameraLoraName(),
      camera_preset: (preset && preset.id) || '',
      camera_title: title,
      camera_motion: motion,
    };
  }

  function updateCameraHint() {
    const hint = $('#cameraHint');
    if (!hint) return;
    if (!cameraSupported()) {
      hint.textContent = '运镜 LoRA 仅支持文生视频 / 图生视频；当前模式已暂时停用运镜。';
      return;
    }
    if (!cameraPresets().length) {
      hint.textContent = '运镜模板尚未加载；请刷新页面或检查 H3 服务。';
      return;
    }
    if (!$('#cameraApply').checked) {
      hint.textContent = '选一个镜头就会自动启用：运镜 LoRA 替换当前额外 LoRA，并按官方建议设置强度。';
      return;
    }
    const lora = currentCameraLoraName();
    if (!lora) {
      hint.textContent = '运镜 LoRA 尚未就绪：请先在模型管理里复制 1000 步或 3000 步 Camera Motion LoRA。';
      return;
    }
    const meta = loraByName(lora) || {};
    const preset = selectedCameraPreset();
    hint.textContent = `已启用：${preset ? preset.title : '自定义运镜'} · ${meta.short_label || meta.label || lora} · 强度 ${$('#loraStrength').value}`;
  }

  function syncCameraUi() {
    const panel = $('#cameraPanel');
    if (!panel) return;
    const supported = cameraSupported();
    const checkbox = $('#cameraApply');
    checkbox.disabled = !supported;
    ['#cameraPreset', '#cameraLora', '#cameraMotion', '#cameraTemplateBtn'].forEach((id) => {
      const el = $(id);
      if (el) el.disabled = !supported;
    });
    document.querySelectorAll('[data-camera-strength]').forEach((b) => { b.disabled = !supported; });
    panel.classList.toggle('disabled', !supported);
    panel.classList.toggle('active', supported && checkbox.checked);
    panel.classList.toggle('unavailable', !cameraAvailableLoras().length);
    document.querySelectorAll('[data-camera-strength]').forEach((b) => b.classList.remove('picked'));
    const curStrength = Number($('#loraStrength').value);
    document.querySelectorAll('[data-camera-strength]').forEach((b) => {
      b.classList.toggle('picked', Math.abs(Number(b.dataset.cameraStrength) - curStrength) < 0.001);
    });
    updateCameraHint();
  }

  function renderCameraOriginal() {
    const box = $('#cameraOriginal');
    if (!box) return;
    const preset = selectedCameraPreset();
    if (!preset) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    const tags = (preset.tags || []).map((t) => `<span class="h3-camera-tag">${escapeHtml(t)}</span>`).join('');
    box.innerHTML = `<div class="h3-camera-original-head"><span>原版英文提示词</span>${tags}</div>
      <div class="h3-camera-original-text">${escapeHtml(preset.originalPrompt || '')}</div>`;
  }

  function renderCameraCategories() {
    const wrap = $('#cameraCategories');
    if (!wrap) return;
    const cats = (state.cameraLibrary && state.cameraLibrary.categories) || [];
    const total = cameraPresets().length;
    const items = [{ id: 'all', label: '全部', count: total }, ...cats];
    wrap.innerHTML = '';
    for (const cat of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'h3-camera-cat' + (state.cameraCategory === cat.id ? ' active' : '');
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', state.cameraCategory === cat.id ? 'true' : 'false');
      b.innerHTML = `${escapeHtml(cat.label)} <span>${cat.count != null ? cat.count : ''}</span>`;
      b.addEventListener('click', () => {
        state.cameraCategory = cat.id;
        renderCameraCategories();
        renderCameraPresets();
        if ($('#cameraApply').checked && cameraSupported()) {
          const p = selectedCameraPreset();
          if (p) selectCameraPreset(p.id, { enable: true, overwrite: true });
        }
      });
      wrap.appendChild(b);
    }
  }

  function filteredCameraPresets() {
    const all = cameraPresets();
    if (state.cameraCategory === 'all') return all;
    return all.filter((p) => p.category === state.cameraCategory);
  }

  function renderCameraPresets() {
    const sel = $('#cameraPreset');
    if (!sel) return;
    const all = cameraPresets();
    const visible = filteredCameraPresets();
    sel.innerHTML = '';
    if (!all.length) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = '暂无运镜模板';
      sel.appendChild(o);
      renderCameraOriginal();
      syncCameraUi();
      return;
    }
    if (state.cameraCategory === 'all') {
      for (const cat of (state.cameraLibrary.categories || [])) {
        const items = all.filter((p) => p.category === cat.id);
        if (!items.length) continue;
        const g = document.createElement('optgroup');
        g.label = `${cat.label}（${items.length}）`;
        for (const p of items) {
          const o = document.createElement('option');
          o.value = p.id;
          o.textContent = `${String(p.index).padStart(2, '0')} · ${p.title}`;
          g.appendChild(o);
        }
        sel.appendChild(g);
      }
    } else {
      for (const p of visible) {
        const o = document.createElement('option');
        o.value = p.id;
        o.textContent = `${String(p.index).padStart(2, '0')} · ${p.title}`;
        sel.appendChild(o);
      }
    }
    if (!visible.some((p) => p.id === state.cameraPresetId)) {
      state.cameraPresetId = visible[0] ? visible[0].id : '';
    }
    sel.value = state.cameraPresetId;
    renderCameraOriginal();
    syncCameraUi();
  }

  function syncCameraLoras() {
    const sel = $('#cameraLora');
    if (!sel) return;
    const available = cameraAvailableLoras();
    const prev = sel.value;
    sel.innerHTML = '';
    if (!available.length) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = '运镜 LoRA 未就绪';
      sel.appendChild(o);
    } else {
      for (const l of available) {
        const o = document.createElement('option');
        o.value = l.name;
        o.textContent = `${l.label || l.name} · ${fmtSize(l.size)}`;
        sel.appendChild(o);
      }
      const wanted = available.some((l) => l.name === prev) ? prev : currentCameraLoraName();
      sel.value = wanted || available[0].name;
    }
    updateCameraHint();
  }

  async function loadCameraLibrary() {
    try {
      const data = await api('/api/camera-presets');
      const healthLoras = (state.health && state.health.camera && state.health.camera.loras) || [];
      state.cameraLibrary = {
        ...data,
        presets: data.presets || [],
        categories: data.categories || [],
        loras: (data.loras && data.loras.length) ? data.loras : healthLoras,
      };
      renderCameraCategories();
      syncCameraLoras();
      renderCameraPresets();
      renderCameraOriginal();
      syncCameraUi();
    } catch (e) {
      console.warn('camera library load failed', e);
    }
  }

  function setCameraEnabled(enabled, opts = {}) {
    const checkbox = $('#cameraApply');
    if (!checkbox) return;
    if (enabled) {
      if (!cameraSupported()) {
        checkbox.checked = false;
        toast('运镜仅支持文生视频 / 图生视频，请先切换模式');
        syncCameraUi();
        return;
      }
      const lora = currentCameraLoraName();
      if (!lora) {
        checkbox.checked = false;
        toast('运镜 LoRA 尚未就绪：请先在模型管理里复制 Camera Motion LoRA');
        syncCameraUi();
        return;
      }
      let motion = $('#cameraMotion').value.trim();
      if (!motion) {
        const preset = selectedCameraPreset();
        if (preset) {
          $('#cameraMotion').value = preset.motion;
          state.cameraMotionDirty = false;
          motion = preset.motion;
        }
      }
      if (!motion) {
        checkbox.checked = false;
        toast('运镜描述为空：请先选择模板或填写运镜描述');
        syncCameraUi();
        return;
      }
      checkbox.checked = true;
      $('#cameraLora').value = lora;
      $('#lora').value = lora;
      setSamplingFromLora();
      if (opts.strength != null) {
        $('#loraStrength').value = opts.strength;
      }
      syncCameraUi();
      return;
    }
    checkbox.checked = false;
    if (isCameraLora($('#lora').value)) $('#lora').value = '';
    if (opts.clearMotion) {
      $('#cameraMotion').value = '';
      state.cameraMotionDirty = false;
    }
    setSamplingFromLora();
    syncCameraUi();
  }

  function selectCameraPreset(id, opts = {}) {
    const preset = cameraPresetById(id);
    if (!preset) return;
    state.cameraPresetId = preset.id;
    if (opts.overwrite !== false) {
      $('#cameraMotion').value = preset.motion;
      state.cameraMotionDirty = false;
    }
    const sel = $('#cameraPreset');
    if (sel && Array.from(sel.options).some((o) => o.value === id)) sel.value = id;
    renderCameraOriginal();
    if (opts.enable) setCameraEnabled(true);
    else syncCameraUi();
  }

  function setSelectIfPresent(sel, value) {
    if (!value) return false;
    if (!Array.from(sel.options).some((o) => o.value === value)) {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = value + '（自定义）';
      sel.appendChild(o);
    }
    sel.value = value;
    return true;
  }

  function toast(msg, ms = 2800) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  async function api(path, opts = {}) {
    const res = await fetch(API_ROOT + path, { credentials: 'same-origin', ...opts });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
    if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function bridgeBase() {
    const p = location.pathname;
    const i = p.indexOf('/h3');
    if (i >= 0) return API_ROOT;
    return null;
  }

  function fmtSize(n) {
    if (!n) return '';
    if (n > 1e9) return (n / 1e9).toFixed(2) + ' GB';
    return (n / 1e6).toFixed(1) + ' MB';
  }

  function framesForDuration(sec) {
    const n = Math.round(Number(sec) * 24);
    return 5 + 17 * Math.max(0, Math.min(211, Math.round((n - 5) / 17)));
  }

  function isViggleMode() {
    return state.mode === 'viggle';
  }

  function mediaUrl(url) {
    if (!url) return '';
    return String(url).startsWith('/api/') ? API_ROOT + url : url;
  }

  function viggleFitDims(srcW, srcH) {
    const clamp = (v) => Math.max(256, Math.min(2048, Math.round(v / 32) * 32));
    const mode = $('#viggleSizeMode') ? $('#viggleSizeMode').value : 'Megapixels';
    if (mode === 'Tela Default') return { width: 960, height: 544 };
    if (mode === 'Custom') {
      const preset = state.presets.find((p) => p.id === $('#preset').value) || state.presets[0] || { width: 1024, height: 576 };
      return { width: clamp(preset.width), height: clamp(preset.height) };
    }
    const sw = Math.max(1, Number(srcW) || 960);
    const sh = Math.max(1, Number(srcH) || 544);
    if (mode === 'Original') {
      const scale = Math.min(1, 2048 / Math.max(sw, sh));
      return { width: clamp(sw * scale), height: clamp(sh * scale) };
    }
    const mpInput = $('#viggleMegapixels') ? Number($('#viggleMegapixels').value) : 0.5;
    const mp = Math.max(0.05, Math.min(2.0, Number.isFinite(mpInput) && mpInput > 0 ? mpInput : 0.5));
    const ratio = sw / Math.max(1, sh);
    const w = Math.sqrt(mp * 1e6 * ratio);
    return { width: clamp(w), height: clamp(w / ratio) };
  }

  function viggleFramePlan(srcFrames, requested) {
    const sf = Math.max(0, Math.round(Number(srcFrames) || 0));
    const req = Math.max(0, Math.round(Number(requested) || 0));
    if (req > 0) {
      const snapped = 5 + Math.ceil(Math.max(0, req - 5) / 17) * 17;
      return { frames: snapped, requested: req, aligned: snapped !== req, excessive: sf > 0 && snapped > sf, maxAuto: 5 + Math.floor(Math.max(0, sf - 5) / 17) * 17 };
    }
    const auto = sf > 0 ? 5 + Math.floor(Math.max(0, sf - 5) / 17) * 17 : 0;
    return { frames: auto, requested: 0, aligned: false, excessive: false, maxAuto: auto };
  }

  function updateViggleUi() {
    const hint = $('#viggleEstimate');
    if (!hint) return;
    const modeSel = $('#viggleSizeMode');
    const mpInput = $('#viggleMegapixels');
    if (mpInput && modeSel) mpInput.disabled = modeSel.value !== 'Megapixels';
    const info = state.video && state.video.video;
    if (!info) {
      hint.textContent = '上传源视频后，这里会显示源视频信息与预计输出尺寸。';
      return;
    }
    const dims = viggleFitDims(info.width, info.height);
    const frames = Math.max(0, Math.round(Number($('#viggleFrames') ? $('#viggleFrames').value : 0) || 0));
    const fps = info.fps ? `${Number(info.fps).toFixed(2)} fps` : '';
    const srcFrames = Math.round(Number(info.frames || 0) || (Number(info.duration || 0) * Number(info.fps || 24)));
    const plan = viggleFramePlan(srcFrames, frames);
    const autoPlan = viggleFramePlan(srcFrames, 0);
    const secs = plan.frames ? (plan.frames / 24).toFixed(2) + 's' : '';
    const frameText = plan.frames
      ? `将生成 ${plan.frames} 帧（约 ${secs}，24fps 输出）`
      : '帧数自动（由 Tela 读取整段源视频）';
    const alignText = frames > 0 && plan.aligned ? `；输入 ${frames} 帧按 17n+5 对齐为 ${plan.frames} 帧` : '';
    const overText = plan.excessive ? `；超过源视频可用范围（自动档为 ${autoPlan.maxAuto} 帧），请改小或填 0` : '';
    hint.textContent = `源视频 ${info.width}×${info.height}${fps ? ' · ' + fps : ''} · ${Number(info.duration || 0).toFixed(2)}s（${srcFrames} 帧）→ 预计输出约 ${dims.width}×${dims.height}（Tela 档位取整），${frameText}${alignText}${overText}。显存由 Tela 8GB 预算管理。`;
    hint.classList.toggle('warn', plan.excessive);
  }

  function renderVideoState() {
    const box = $('#videoDropzone');
    if (!box) return;
    const uploading = state.videoUploading;
    box.classList.toggle('uploading', uploading);
    const emptyTitle = $('#videoEmptyTitle');
    const hint = $('#videoHint');
    if (emptyTitle) emptyTitle.textContent = uploading ? '正在上传并分析源视频…' : '上传源视频 · Viggle 动作参考';
    if (hint) {
      hint.textContent = uploading
        ? '上传完成后会自动读取分辨率、帧率与时长。'
        : '把要替换人物的那段视频拖到这里，或点击选择 MP4 / MOV / WebM（建议 5–15 秒，最长 60 秒，400MB 内）';
    }
    const has = !!state.video;
    $('#videoEmpty').hidden = has;
    $('#videoPicked').hidden = !has;
    const preview = $('#videoPreview');
    if (has) {
      const v = state.video;
      const src = mediaUrl(v.url);
      if (preview.dataset.vid !== v.id) {
        preview.dataset.vid = v.id;
        preview.src = src;
        preview.load();
      }
      $('#videoName').textContent = v.name || '源视频';
      const info = v.video || {};
      const meta = [
        info.width && info.height ? `${info.width}×${info.height}` : '',
        info.duration ? `${Number(info.duration).toFixed(2)}s` : '',
        info.fps ? `${Number(info.fps).toFixed(2)} fps` : '',
        info.codec ? String(info.codec).toUpperCase() : '',
        v.size ? fmtSize(v.size) : '',
        info.hasAudio === false ? '无音轨' : '',
      ].filter(Boolean);
      $('#videoMeta').textContent = meta.join(' · ');
    } else {
      if (preview.dataset.vid) {
        preview.pause();
        preview.removeAttribute('src');
        preview.load();
        delete preview.dataset.vid;
      }
      $('#videoName').textContent = '';
      $('#videoMeta').textContent = '';
    }
    updateViggleUi();
  }

  function clearVideo() {
    state.video = null;
    state.videoUploading = false;
    const input = $('#videoInput');
    if (input) input.value = '';
    renderVideoState();
  }

  async function uploadVideo(file) {
    if (!file || state.videoUploading) return;
    const extOk = /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(file.name || '');
    if (!/^video\//.test(file.type || '') && !extOk) {
      toast('请选择 MP4 / MOV / MKV / WebM / M4V / AVI 视频');
      return;
    }
    if (file.size > 400 * 1024 * 1024) {
      toast('视频超过 400MB，请先剪短或压缩后再上传');
      return;
    }
    state.videoUploading = true;
    renderVideoState();
    const fd = new FormData();
    fd.append('file', file, file.name);
    try {
      const res = await api('/api/upload-video', { method: 'POST', body: fd });
      state.video = {
        id: res.upload.id, name: res.upload.name, url: res.upload.url,
        size: res.upload.size || file.size, video: res.upload.video || {},
      };
      state.videoUploading = false;
      renderVideoState();
      if (res.note) toast(res.note, 6500);
      else toast('源视频已上传，可以开始换人');
    } catch (e) {
      state.videoUploading = false;
      renderVideoState();
      toast('视频上传失败：' + e.message, 5500);
    }
  }

  function syncModeUi() {
    const isV = isViggleMode();
    const videoBox = $('#videoDropzone');
    if (videoBox) videoBox.hidden = !isV;
    const vigglePanel = $('#vigglePanel');
    if (vigglePanel) vigglePanel.hidden = !isV;
    const cameraPanel = $('#cameraPanel');
    if (cameraPanel) cameraPanel.hidden = isV;
    const tpl = $('#promptTemplate');
    if (tpl) {
      if (isV) tpl.value = 'viggle_swap';
      else if (tpl.value === 'viggle_swap') tpl.value = 'standard';
      tpl.disabled = isV;
      const field = tpl.closest('.h3-field');
      if (field) field.classList.toggle('disabled-by-engine', isV);
    }
    const promptBox = $('#prompt');
    if (promptBox) {
      promptBox.placeholder = isV
        ? '留空即可：点击「AI 写提示词」会按视频换人专用模板，自动补全身份一致、动作复刻与场景保持要求'
        : '点击「AI 写提示词」自动生成，或直接粘贴你的提示词';
    }
    const ideaBox = $('#idea');
    if (ideaBox) {
      ideaBox.placeholder = isV
        ? '写清目标成片里的主角与动作，例：一位深棕色长卷发女子穿着红色高领上衣，坐在面馆桌前低头微笑，然后抬眼看橘猫'
        : '例：雨夜的霓虹街头，一位穿黑色风衣的女孩慢慢回头，镜头缓慢推近，电影感，带雨声和环境声';
    }
    if (isV && $('#cameraApply')) $('#cameraApply').checked = false;
    renderVideoState();
    updateEngineUi();
  }

  function initViggleDefaults(h) {
    const v = (h && h.viggle) || {};
    const setVal = (id, val) => {
      const el = $(id);
      if (el && val !== undefined && val !== null) el.value = String(val);
    };
    if ($('#viggleSizeMode') && Array.from($('#viggleSizeMode').options).some((o) => o.value === v.size_mode)) {
      $('#viggleSizeMode').value = v.size_mode;
    }
    setVal('#viggleMegapixels', v.megapixels != null ? v.megapixels : 0.5);
    setVal('#viggleGuide', v.guide_megapixels != null ? v.guide_megapixels : 0.25);
    setVal('#viggleFrames', v.frames != null ? v.frames : 0);
    state.viggleInit = true;
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderModes() {
    const wrap = $('#modes');
    wrap.innerHTML = '';
    for (const m of state.modes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'h3-mode' + (state.mode === m.id ? ' active' : '');
      b.textContent = m.name;
      b.title = m.desc;
      b.addEventListener('click', () => setMode(m.id));
      wrap.appendChild(b);
    }
  }

  function setMode(mode) {
    state.mode = mode;
    state.modeTouchedSteps = false;
    if (isViggleMode()) {
      if ($('#cameraApply')) $('#cameraApply').checked = false;
      const loraSel = $('#lora');
      if (loraSel) loraSel.value = '';
    }
    renderModes();
    renderUploadState();
    syncLoraOptions();
    if (cameraSupported() && $('#cameraApply').checked) {
      const cam = currentCameraLoraName();
      if (cam) $('#lora').value = cam;
    }
    setSamplingFromLora();
    $('#refSize').closest('.h3-field').style.opacity = (mode === 'ref' || mode === 'replace') ? '1' : '.45';
    $('#hint').textContent = MODE_HINT[mode] || '';
    $('#hint').classList.toggle('warn', mode === 'replace' || (isViggleMode() && !(state.health && state.health.viggle && state.health.viggle.ready)));
    syncModeUi();
    updateEngineUi();
  }

  function renderUploadState() {
    const box = $('#dropzone');
    const empty = $('#uploadEmpty');
    const hint = $('#uploadHint');
    const title = $('#uploadTitle');
    const disabled = state.mode === 't2v';
    box.classList.toggle('disabled', disabled);
    empty.style.display = state.uploads.length ? 'none' : 'flex';
    if (title) {
      title.textContent = state.mode === 'viggle' ? '上传人物参考图（1 张）'
        : (state.mode === 'i2v' ? '上传首帧图片' : '上传图片');
    }
    if (disabled) {
      hint.textContent = '文生视频不需要图片，切换到其他模式可上传';
    } else if (state.mode === 'viggle') {
      hint.textContent = state.uploads.length ? '已上传人物图；如需更换请先点击缩略图右上角 ×，再重新上传' : '上传 1 张要换进去的主角图：正面清晰、全身或半身，不要与源视频人物混在一起';
    } else {
      hint.textContent = state.uploads.length ? '点击继续添加图片' : (MODE_HINT[state.mode] || '上传图片');
    }
    const thumbs = $('#thumbs');
    thumbs.innerHTML = '';
    state.uploads.forEach((u, i) => {
      const d = document.createElement('div');
      d.className = 'h3-thumb';
      d.innerHTML = `<img src="${u.preview}" alt=""><span class="badge">${labelForIndex(i)}</span><button class="del" type="button" title="移除">×</button>`;
      d.querySelector('.del').addEventListener('click', (e) => {
        e.stopPropagation();
        URL.revokeObjectURL(u.preview);
        state.uploads.splice(i, 1);
        renderUploadState();
      });
      thumbs.appendChild(d);
    });
  }

  function labelForIndex(i) {
    if (state.mode === 'i2v') return i === 0 ? '首帧' : (i === 1 ? '尾帧' : `图${i + 1}`);
    if (state.mode === 'replace') return i === 0 ? '人物' : (i === 1 ? '场景' : `图${i + 1}`);
    if (state.mode === 'viggle') return '人物';
    return `图${i + 1}`;
  }

  async function uploadFiles(files) {
    if (state.mode === 't2v') { toast('文生视频模式不需要图片，请切换模式'); return; }
    const max = state.mode === 'viggle' ? 1 : (state.mode === 'i2v' ? 2 : 9);
    for (const f of files) {
      if (!/^image\//.test(f.type)) { toast('只支持图片文件'); continue; }
      if (state.uploads.length >= max) {
        toast(state.mode === 'viggle' ? '视频换人只支持 1 张角色图；如需更换请先移除旧图' : `该模式最多 ${max} 张图片`);
        break;
      }
      const fd = new FormData();
      fd.append('file', f, f.name);
      try {
        const res = await api('/api/upload', { method: 'POST', body: fd });
        const u = res.upload;
        u.preview = URL.createObjectURL(f);
        state.uploads.push(u);
        renderUploadState();
      } catch (e) { toast('上传失败：' + e.message); }
    }
  }

  function syncLoraOptions() {
    const sel = $('#lora');
    if (isViggleMode()) {
      sel.innerHTML = '<option value="none">Viggle Remake 专用权重（无需叠加 LoRA）</option>';
      sel.value = 'none';
      sel.disabled = true;
      renderLoraInfo();
      return;
    }
    sel.disabled = false;
    const isRef = state.mode === 'ref' || state.mode === 'replace';
    const prev = sel.value;
    const autoMeta = autoLoraForMode(state.mode);
    sel.innerHTML = '';
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = (isRef ? '自动：Ref2V Turbo 4 步' : '自动：FL2V Turbo 8 步')
      + (autoMeta ? ` + ${autoMeta.label || autoMeta.name}` : '');
    sel.appendChild(auto);
    const none = document.createElement('option');
    none.value = 'none';
    none.textContent = '不加载额外 LoRA（仅保留自动 Turbo）';
    sel.appendChild(none);
    const groups = new Map();
    for (const l of state.loras) {
      if ((l.modes || []).length && !l.modes.includes(state.mode)) continue;
      const cat = l.category || '其他';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(l);
    }
    for (const [cat, items] of groups) {
      const g = document.createElement('optgroup');
      g.label = cat;
      for (const l of items) {
        const o = document.createElement('option');
        o.value = l.name;
        const trig = l.trigger ? ` · 触发词 ${l.trigger}` : '';
        o.textContent = `${l.label || l.name}${l.nsfw ? ' · NSFW' : ''} · ${fmtSize(l.size)}${trig}`;
        g.appendChild(o);
      }
      sel.appendChild(g);
    }
    sel.value = Array.from(sel.options).some((o) => o.value === prev) ? prev : '';
    renderLoraInfo();
  }

  function renderLoraInfo() {
    const box = $('#loraInfo');
    if (!box) return;
    if (isViggleMode()) {
      const v = (state.health && state.health.viggle) || {};
      box.innerHTML = `<b>Viggle Remake · ${escapeHtml(v.label || 'Tela 视频换人')}</b>
        <div>专用权重由后端固定加载，<b>不会叠加 Pika、Character Swap、Camera Motion 或其他 LoRA</b>。</div>
        <small>该模式直接迁移源视频的人物动作与镜头运动，并保留背景、光影与节奏；提示词由「视频换人」模板自动生成，无需触发词。显存预算 ${escapeHtml(v.vram_budget || '8gb')}。</small>`;
      box.classList.add('show');
      return;
    }
    const meta = currentLora();
    const isRef = state.mode === 'ref' || state.mode === 'replace';
    if (meta) {
      const tags = (meta.modes || []).map((m) => `<span class="tag">${escapeHtml(MODE_LABEL[m] || m)}</span>`).join('');
      const nsfw = meta.nsfw ? '<span class="tag nsfw">NSFW</span>' : '';
      const rec = [
        meta.sampler ? `采样器 ${meta.sampler}` : '',
        meta.scheduler ? `调度器 ${meta.scheduler}` : '',
        meta.steps ? `${meta.steps} 步` : '',
        `强度 ${meta.strength != null ? meta.strength : 1.0}`,
      ].filter(Boolean).join(' · ');
      const notes = meta.notes ? `<small>${escapeHtml(meta.notes)}</small>` : '';
      box.innerHTML = `<b>${escapeHtml(meta.label || meta.name)}</b> ${tags}${nsfw}
        <div>触发词：<code>${escapeHtml(meta.trigger || '（无需触发词）')}</code></div>
        <small>已自动套用推荐配置：${escapeHtml(rec)}。可在上方微调。</small>${notes}`;
      box.classList.add('show');
      return;
    }
    const autoTurbo = (state.health && state.health.auto_loras && state.health.auto_loras[state.mode]) || '';
    const turbo = autoTurbo || (isRef ? 'Ref2V Turbo（4 步蒸馏）' : 'FL2V Turbo（8 步蒸馏）');
    let text;
    if ($('#lora').value === 'none') {
      text = `未启用额外 LoRA，自动加速 LoRA 仍会加载：${turbo}。采样器与步数已重置为通用默认值，出片质量可能下降，建议改回「自动」。`;
    } else if (isRef) {
      text = `当前为自动模式：${turbo}。人物替换会自动加载 Character Swap v1.5 并套用官方 8 步配方；需要更自由的 NSFW 重绘时可手动选择 AfterMidnight v1.2。`;
    } else {
      text = `当前未启用额外 LoRA（自动加速：${turbo}）。可从「LoRA 选择」里按需要叠加写实、物理、镜头运动或画质增强 LoRA，选中后会自动套用推荐参数。`;
    }
    box.textContent = text;
    box.classList.add('show');
  }

  function populateSamplingOptions() {
    const pairs = [
      ['#sampler', state.samplers, DEFAULT_SAMPLER],
      ['#scheduler', state.schedulers, DEFAULT_SCHEDULER],
    ];
    for (const [selId, items, fallback] of pairs) {
      const sel = $(selId);
      const prev = sel.value || fallback;
      const list = (items && items.length) ? items : [fallback];
      sel.innerHTML = '';
      for (const name of list) {
        const o = document.createElement('option');
        o.value = name;
        o.textContent = name;
        sel.appendChild(o);
      }
      setSelectIfPresent(sel, prev);
    }
  }

  function setSamplingFromLora() {
    const meta = currentLora();
    const isRef = state.mode === 'ref' || state.mode === 'replace';
    const sampler = (meta && meta.sampler) || DEFAULT_SAMPLER;
    const scheduler = (meta && meta.scheduler) || DEFAULT_SCHEDULER;
    setSelectIfPresent($('#sampler'), sampler);
    setSelectIfPresent($('#scheduler'), scheduler);
    $('#steps').value = isViggleMode() ? 0 : ((meta && meta.steps) || (isRef ? 4 : 8));
    $('#loraStrength').value = (meta && meta.strength != null) ? meta.strength : 1.0;
    state.modeTouchedSteps = false;
    renderLoraInfo();
    syncCameraUi();
  }

  function populateEngineControls(h) {
    state.engines = (h && h.engines) || [
      { id: 'auto', name: '自动选择' },
      { id: 'tela', name: 'Tela 极速 · 8GB 抽卡' },
      { id: 'quality', name: '精修 · ComfyUI GGUF' },
    ];
    state.promptTemplates = (h && h.prompt_templates) || [
      { id: 'standard', name: '标准 H3 提示词' },
      { id: 'anti_collapse', name: '五段式防崩脸 · RelayVSR 多参指南' },
      { id: 'wushu', name: '武戏动作 · H3 官方镜表' },
      { id: 'replacement', name: '人物替换 · 六段式全参考' },
      { id: 'mv_lipsync', name: 'MV 对口型 · 六段式' },
      { id: 'viggle_swap', name: '视频换人 · Viggle Remake 专用' },
    ];
    const engSel = $('#engine');
    if (engSel && engSel.options.length === 0) {
      for (const e of state.engines) {
        const o = document.createElement('option');
        o.value = e.id;
        o.textContent = e.name;
        o.title = e.desc || '';
        engSel.appendChild(o);
      }
      setSelectIfPresent(engSel, (h && h.default_engine) || 'auto');
    }
    const tplSel = $('#promptTemplate');
    if (tplSel && tplSel.options.length === 0) {
      for (const t of state.promptTemplates) {
        const o = document.createElement('option');
        o.value = t.id;
        o.textContent = t.name;
        o.title = t.desc || '';
        tplSel.appendChild(o);
      }
      setSelectIfPresent(tplSel, 'standard');
    }
  }

  function currentPromptTemplateMeta() {
    const id = $('#promptTemplate') ? $('#promptTemplate').value : 'standard';
    return state.promptTemplates.find((t) => t.id === id) || { id, name: id, desc: '' };
  }

  function updateEngineUi() {
    const h = state.health || {};
    const engSel = $('#engine');
    if (!engSel) return;
    const isV = isViggleMode();
    const eng = engSel.value || 'auto';
    const meta = state.engines.find((e) => e.id === eng) || {};
    const tela = h.tela || {};
    const telaStatus = (h.engine_status && h.engine_status.tela) || tela || {};
    const modeStatus = (telaStatus.mode_status && telaStatus.mode_status[state.mode]) || { ready: !!telaStatus.ready, missing: [] };
    const quality = (h.engine_status && h.engine_status.quality) || { ready: !(h.missing_models || []).length };
    const viggle = h.viggle || {};
    const viggleReady = !!(viggle.enabled !== false && viggle.ready);
    const badge = $('#telaBadge');
    const hint = $('#engineHint');
    const status = $('#engineStatus');
    const telaReady = !!telaStatus.ready;
    let text = meta.desc || '';
    if (isV) {
      badge.textContent = viggleReady ? 'Viggle 换人就绪' : (viggle.downloading ? 'Viggle 下载中' : 'Viggle 待补齐');
      badge.className = 'h3-engine-badge ' + (viggleReady ? '' : 'warn');
      badge.title = viggleReady
        ? 'Viggle Remake 专用权重与 Tela 运行时均已通过检查'
        : 'Viggle Remake 专用权重尚未就绪，请检查下载';
      if (!viggleReady) {
        const missing = (viggle.missing || []).map((x) => String(x).split(/[\\/]/).pop()).join('、');
        text = `Viggle 换人权重尚未就绪${missing ? '：' + missing : ''}。请等待下载完成或检查模型目录。`;
      } else {
        text = '视频换人固定使用 Viggle Remake 专用管线（Tela 8GB 显存预算，6 步内部调度）；下方会自动忽略 LoRA、采样器、运镜与时长，输出尺寸与帧数由上面的换人设置及源视频决定。';
      }
      hint.classList.toggle('warn', !viggleReady);
      status.textContent = 'Viggle Remake';
    } else {
      badge.textContent = telaReady ? 'Tela 0.6.1 就绪' : 'Tela 待补齐';
      badge.className = 'h3-engine-badge ' + (telaReady ? '' : 'warn');
      badge.title = telaReady ? 'Tela 0.6.1 运行库、模型与 Pika LoRA 均已通过检查' : '部分 Tela 模型仍在下载';
      if (eng === 'tela' && !modeStatus.ready) {
        const missing = (modeStatus.missing || []).map((x) => String(x).split(/[\\/]/).pop()).join('、');
        text = `当前模式（${MODE_LABEL[state.mode] || state.mode}）的 Tela 组件尚未就绪${missing ? '：' + missing : ''}。`;
        hint.classList.add('warn');
      } else if (eng === 'quality' && !quality.ready) {
        text = 'ComfyUI 精修引擎仍有模型文件在下载，请稍候或切回自动。';
        hint.classList.add('warn');
      } else {
        hint.classList.remove('warn');
        if (eng === 'auto') {
          text += telaReady ? ' 当前全部 Tela 组件就绪：普通 5–10 秒镜头会自动走 Tela + Pika 6 步，精修专用 LoRA 或超长/超分辨率自动回退 GGUF。' : ' Tela 尚未完全就绪，自动模式暂走 ComfyUI 精修。';
        } else if (eng === 'tela') {
          text += ' Tela 固定使用 Pika 6 步、CFG 1.0，下方采样参数会自动忽略；画面比例、时长、种子、LoRA 与运镜仍生效。';
        } else {
          text += ' 使用下方步数、CFG、采样器与调度器；8GB 显存建议 576p–1024p 预设与 5–8 秒。';
        }
      }
      status.textContent = eng === 'tela' ? '固定 Tela' : (eng === 'auto' ? '智能路由' : '固定精修');
    }
    hint.textContent = text;
    engSel.disabled = isV;
    const engField = engSel.closest('.h3-field');
    if (engField) engField.classList.toggle('disabled-by-engine', isV);
    ['#steps', '#cfg', '#sampler', '#scheduler'].forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      const field = el.closest('.h3-field');
      const off = eng === 'tela' || isV;
      el.disabled = off;
      el.title = isV ? '视频换人由 Viggle 专用管线执行，无需设置采样参数' : (off ? 'Tela 极速固定使用 Pika 6 步 / CFG 1.0 / default 调度器' : '');
      if (field) field.classList.toggle('disabled-by-engine', off);
    });
    ['#duration', '#refSize', '#lora', '#loraStrength'].forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      const field = el.closest('.h3-field');
      el.disabled = isV;
      el.title = isV ? '视频换人模式下自动忽略此设置' : '';
      if (field) field.classList.toggle('disabled-by-engine', isV);
    });
    const tpl = currentPromptTemplateMeta();
    $('#promptTemplate').title = tpl.desc || '';
  }

  async function refreshHealth() {
    try {
      const firstLoad = !state.health;
      const h = await api('/api/health');
      state.health = h;
      state.modes = h.modes || [];
      state.presets = h.presets || [];
      state.loras = h.loras || [];
      state.samplers = h.samplers || [];
      state.schedulers = h.schedulers || [];
      populateEngineControls(h);
      if (!cameraPresets().length) await loadCameraLibrary();
      else { syncCameraLoras(); renderCameraCategories(); renderCameraPresets(); }
      const st = $('#status');
      const pills = [];
      pills.push(`<span class="h3-pill ${h.comfy_ok ? 'ok' : 'bad'}">ComfyUI ${h.comfy_ok ? '在线' : '离线'}</span>`);
      pills.push(`<span class="h3-pill ${h.models_ready ? 'ok' : 'warn'}">模型 ${h.models_ready ? '就绪' : '下载中/缺失'}</span>`);
      if (h.relayvsr) pills.push(`<span class="h3-pill ${h.relayvsr.ready ? 'ok' : 'warn'}">RelayVSR 2× ${h.relayvsr.ready ? '就绪' : '待补齐'}</span>`);
      if (h.viggle) pills.push(`<span class="h3-pill ${h.viggle.ready && h.viggle.enabled !== false ? 'ok' : 'warn'}">Viggle 换人 ${h.viggle.ready && h.viggle.enabled !== false ? '就绪' : (h.viggle.downloading ? '下载中' : '待补齐')}</span>`);
      if (h.gpu && h.gpu.name) {
        const vram = h.gpu.vram_total ? ` · ${Math.round(h.gpu.vram_total / 1024 / 1024 / 1024 * 10) / 10}GB` : '';
        pills.push(`<span class="h3-pill ok">${escapeHtml(h.gpu.name)}${vram}</span>`);
      }
      st.innerHTML = pills.join('');
      const presetSel = $('#preset');
      if (presetSel.options.length === 0) {
        for (const p of state.presets) {
          const o = document.createElement('option');
          o.value = p.id;
          o.textContent = `${p.name} · ${p.width}×${p.height}`;
          presetSel.appendChild(o);
        }
      }
      if (!state.modes.length) state.modes = [{ id: 't2v', name: '文生视频' }, { id: 'i2v', name: '图生视频' }, { id: 'ref', name: '参考生视频' }, { id: 'replace', name: '人物替换' }, { id: 'viggle', name: '视频换人' }];
      renderModes();
      populateSamplingOptions();
      syncLoraOptions();
      if (firstLoad) { setSamplingFromLora(); initViggleDefaults(h); }
      syncModeUi();
      const missing = h.missing_models || [];
      const mh = $('#modelHint');
      if (!h.comfy_ok) {
        mh.textContent = 'ComfyUI 未启动';
        $('#hint').textContent = '请先双击 H3 根目录的「启动H3工作台.cmd」（或在终端运行 scripts\\start-h3.ps1），然后点刷新。';
        $('#hint').classList.add('warn');
      } else if (missing.length) {
        mh.textContent = `还缺 ${missing.length} 个模型文件`;
        $('#hint').textContent = '模型正在下载：' + missing.map((x) => x.split(/[\\/]/).pop()).join('、');
        $('#hint').classList.add('warn');
      } else {
        mh.textContent = 'FL2V + Ref2V' + (h.viggle && h.viggle.ready ? ' + Viggle 换人' : '') + ' 就绪';
      }
    } catch (e) {
      $('#status').innerHTML = `<span class="h3-pill bad">服务连接失败</span>`;
      $('#hint').textContent = '无法连接 H3 Studio 服务：' + e.message;
      $('#hint').classList.add('warn');
    }
  }

  async function enhancePrompt() {
    const idea = $('#idea').value.trim();
    const camera = cameraRequest();
    const preset = state.presets.find((p) => p.id === $('#preset').value) || state.presets[0] || { width: 1024, height: 576 };
    if (!idea && (isViggleMode() || (state.mode !== 'replace' && state.mode !== 'ref'))) {
      toast(isViggleMode() ? '先写清新主角长什么样、穿什么、在做什么，再生成 Viggle 六段式提示词' : (camera.camera_apply ? '先写一句主体或画面想法，运镜模板会与它组合' : '先写一句想法'));
      return;
    }
    if (camera.camera_apply && !camera.camera_motion) { toast('运镜描述为空，请先选择模板或填写运镜描述'); return; }
    if (camera.camera_apply && !camera.camera_lora) { toast('运镜 LoRA 未就绪，请先在模型管理复制 Camera Motion LoRA'); return; }
    const btn = $('#enhanceBtn');
    btn.disabled = true;
    btn.textContent = '正在写提示词…';
    try {
      const vinfo = (state.video && state.video.video) || {};
      const vplan = viggleFramePlan(vinfo.frames, $('#viggleFrames') ? $('#viggleFrames').value : 0);
      const duration = isViggleMode()
        ? (vplan.frames ? vplan.frames / 24 : Number(vinfo.duration || 5))
        : Number($('#duration').value);
      const res = await api('/api/prompt/enhance', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea, mode: state.mode, duration,
          uncensored: $('#uncensored').checked, refCount: state.uploads.length,
          lora_name: $('#lora').value || 'auto',
          lora_strength: Number($('#loraStrength').value),
          width: preset.width, height: preset.height,
          prompt_template: $('#promptTemplate') ? $('#promptTemplate').value : 'standard',
          useLLM: false,
          ...camera,
        }),
      });
      $('#prompt').value = res.prompt || '';
      $('#negative').value = res.negative || '';
      state.promptSource = 'auto';
      state.promptAutoIdea = idea;
      state.negativeSource = 'auto';
      $('#promptHint').textContent = res.notes || '已生成，可编辑';
      toast('提示词已生成');
    } catch (e) { toast('生成提示词失败：' + e.message); }
    finally { btn.disabled = false; btn.textContent = '✨ AI 写提示词'; }
  }

  async function generate() {
    if (state.busy) return;
    const idea = $('#idea').value.trim();
    const prompt = $('#prompt').value.trim();
    const negative = $('#negative').value.trim();
    const camera = cameraRequest();
    if (!idea && !prompt && !isViggleMode()) { toast('请先写想法或提示词'); return; }
    if (camera.camera_apply && !camera.camera_motion) { toast('运镜描述为空，请先选择模板或填写运镜描述'); return; }
    if (camera.camera_apply && !camera.camera_lora) { toast('运镜 LoRA 未就绪，请先在模型管理复制 Camera Motion LoRA'); return; }
    if (state.mode === 'i2v' && state.uploads.length < 1) { toast('图生视频需要先上传首帧图片'); return; }
    if (state.mode === 'ref' && state.uploads.length < 1) { toast('参考生视频需要至少 1 张参考图'); return; }
    if (state.mode === 'replace' && state.uploads.length < 2) { toast('人物替换需要图1（人物）+ 图2（场景）'); return; }
    if (isViggleMode()) {
      const vg = state.health && state.health.viggle;
      if (!vg || vg.enabled === false || !vg.ready) { toast('Viggle 换人权重尚未就绪，请等待下载完成后点右上角「刷新」'); return; }
      if (state.videoUploading) { toast('源视频仍在上传，请稍候'); return; }
      if (state.uploads.length !== 1) { toast('视频换人需要先上传 1 张人物参考图（图1=要换进去的主角）'); return; }
      if (!state.video) { toast('视频换人需要先上传 1 段源视频（动作与场景参考）'); return; }
      if (!idea && !prompt) { toast('请写清目标成片：新主角长什么样、穿什么、在做什么；留空提示词时 AI 会用这段描述生成六段式换人提示词'); return; }
      const vinfo = state.video.video || {};
      const vplan = viggleFramePlan(vinfo.frames, $('#viggleFrames') ? $('#viggleFrames').value : 0);
      if (vplan.excessive) { toast(`生成帧数超过源视频可用上限（自动档 ${vplan.maxAuto} 帧），请改小或填 0 自动`); return; }
    }
    const preset = state.presets.find((p) => p.id === $('#preset').value) || state.presets[0] || { width: 1024, height: 576 };
    const duration = isViggleMode()
      ? Number((state.video && state.video.video && state.video.video.duration) || 5)
      : Number($('#duration').value);
    const payload = {
      mode: state.mode, idea, prompt, negative,
      prompt_source: state.promptSource === 'auto' ? 'auto' : (prompt ? 'manual' : ''),
      negative_source: state.negativeSource === 'auto' ? 'auto' : (negative ? 'manual' : ''),
      width: preset.width, height: preset.height,
      frames: isViggleMode() ? 0 : framesForDuration($('#duration').value),
      duration,
      steps: Number($('#steps').value), cfg: Number($('#cfg').value),
      sampler_name: $('#sampler').value || DEFAULT_SAMPLER,
      scheduler: $('#scheduler').value || DEFAULT_SCHEDULER,
      seed: Number($('#seed').value),
      ref_image_size: $('#refSize').value,
      lora_name: $('#lora').value || undefined,
      lora_strength: Number($('#loraStrength').value),
      engine: $('#engine') ? $('#engine').value : 'auto',
      prompt_template: $('#promptTemplate') ? $('#promptTemplate').value : 'standard',
      uncensored: $('#uncensored').checked,
      imageIds: state.mode === 't2v' ? [] : state.uploads.map((u) => u.id),
      videoId: isViggleMode() && state.video ? state.video.id : '',
      viggle_size_mode: isViggleMode() && $('#viggleSizeMode') ? $('#viggleSizeMode').value : undefined,
      viggle_megapixels: isViggleMode() && $('#viggleMegapixels') ? Number($('#viggleMegapixels').value) : undefined,
      viggle_guide_megapixels: isViggleMode() && $('#viggleGuide') ? Number($('#viggleGuide').value) : undefined,
      viggle_frames: isViggleMode() && $('#viggleFrames') ? Math.max(0, Math.round(Number($('#viggleFrames').value) || 0)) : undefined,
      ...camera,
      title: (idea || camera.camera_title || prompt || (isViggleMode() ? '视频换人草稿' : '')).slice(0, 36),
    };
    state.busy = true;
    const btn = $('#generateBtn');
    btn.disabled = true; btn.textContent = '正在提交…';
    try {
      const res = await api('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      toast('已进入生成队列');
      await refreshJobs();
      ensurePolling();
    } catch (e) { toast('提交失败：' + e.message); }
    finally { state.busy = false; btn.disabled = false; btn.textContent = '🎬 开始生成'; }
  }

  async function refreshJobs() {
    try {
      const res = await api('/api/jobs');
      state.jobs = res.jobs || [];
      renderJobs();
    } catch {}
  }

  async function refreshDrafts() {
    try {
      const res = await api('/api/drafts');
      // Failed test runs stay on disk for debugging, but keep the creative
      // draft list clean and usable (raw ComfyUI tracebacks are very long).
      state.drafts = (res.drafts || []).filter((d) => d.status !== 'error' && !d.error);
      renderDrafts();
    } catch {}
  }

  function renderJobs() {
    const wrap = $('#activeJobs');
    const active = state.jobs.filter((j) => ['queued', 'running'].includes(j.status));
    wrap.innerHTML = '';
    for (const j of active) {
      const el = document.createElement('div');
      el.className = 'h3-job' + (j.status === 'error' ? ' error' : '');
      const pct = Math.max(0, Math.min(100, Number(j.progress || 0)));
      const isUpscale = j.kind === 'upscale' || j.type === 'upscale' || j.mode === 'upscale';
      const modeText = isUpscale ? '超分' : (MODE_LABEL[j.mode] || j.mode || '任务');
      const engineText = j.engine === 'tela' ? 'Tela 极速'
        : (j.engine === 'relayvsr' ? 'RelayVSR 2×' : (j.engine === 'viggle' ? 'Viggle 换人' : '精修'));
      el.innerHTML = `
        <div class="h3-job-top">
          <span class="h3-job-title">${modeText} · ${engineText} · ${escapeHtml(j.title || j.id)}</span>
          <span class="h3-mini">${j.status === 'error' ? '失败' : (j.status === 'queued' ? '排队中' : pct + '%')}</span>
        </div>
        <div class="h3-progress"><div style="width:${pct}%"></div></div>
        <div class="h3-job-msg">${escapeHtml(String(j.message || j.stage || '').slice(0, 320))}</div>
      `;
      if (j.status !== 'error' && j.status !== 'cancelled') {
        const cancel = document.createElement('button');
        cancel.className = 'h3-btn h3-btn-ghost h3-btn-danger';
        cancel.style.marginTop = '7px';
        cancel.textContent = '取消';
        cancel.addEventListener('click', async () => {
          try { await api('/api/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId: j.id }) }); refreshJobs(); } catch (e) { toast(e.message); }
        });
        el.querySelector('.h3-job-top').appendChild(cancel);
      }
      wrap.appendChild(el);
    }
  }

  function ensurePolling() {
    if (state.pollTimer) return;
    state.pollTimer = setInterval(async () => {
      await refreshJobs();
      await refreshDrafts();
      if (!state.jobs.some((j) => ['queued', 'running'].includes(j.status))) {
        clearInterval(state.pollTimer);
        state.pollTimer = null;
      }
    }, 3000);
  }

  function renderDrafts() {
    const wrap = $('#drafts');
    wrap.innerHTML = '';
    if (!state.drafts.length) {
      const e = document.createElement('div');
      e.className = 'h3-empty';
      e.textContent = '还没有草稿。在左侧写一句想法，点击「开始生成」，完成后视频会自动出现在这里。';
      wrap.appendChild(e);
      return;
    }
    for (const d of state.drafts) {
      const card = document.createElement('article');
      card.className = 'h3-draft';
      const videoUrl = `${API_ROOT}/api/drafts/${encodeURIComponent(d.id)}/video`;
      const isVsr = d.engine === 'relayvsr';
      const isViggle = d.engine === 'viggle';
      const engineTag = isViggle ? '🔄 Viggle 换人 · Tela'
        : (d.engine === 'tela' ? '⚡ Tela 极速' : (isVsr ? '🔍 RelayVSR 2× 超分' : '精修管线'));
      const modeTag = isVsr ? '超分成片' : (MODE_LABEL[d.mode] || d.mode);
      const stepTag = isViggle ? '6 步 · 动作迁移'
        : (d.engine === 'tela' ? 'Pika 6 步' : (isVsr ? `${Number((d.postprocess || {}).scale || 2)}× 超分` : `${d.steps} 步`));
      const samplerTag = isViggle ? 'Tela 8GB 预算'
        : (d.engine === 'tela' ? '8GB 抽卡' : (isVsr ? '保留原声 · 原帧率' : `${d.sampler_name || ''}/${d.scheduler || ''}`));
      const vsrReady = !!(state.health && state.health.relayvsr && state.health.relayvsr.ready && state.health.relayvsr.enabled !== false);
      const vsrTitle = vsrReady ? '用本地 RelayVSR 对当前成片做 2× 超分；保留原草稿，生成新草稿' : 'RelayVSR 2× 模型未就绪，请检查 H3 模型目录中的 RelayVSR 文件';
      card.innerHTML = `
        <video controls preload="metadata" playsinline src="${videoUrl}"></video>
        <div class="h3-draft-body">
          <div class="h3-draft-title">${escapeHtml(d.title || '未命名草稿')}</div>
          <div class="h3-draft-meta">
            <span class="h3-tag">${modeTag}</span>
            <span class="h3-tag h3-tag-engine">${engineTag}</span>
            ${(d.camera_apply && cameraSupportedMode(d.mode)) ? `<span class="h3-tag h3-tag-camera">🎥 ${escapeHtml(d.camera_title || '运镜')}</span>` : ''}
            <span class="h3-tag">${d.width}×${d.height}</span>
            <span class="h3-tag">${Number(d.duration || 0).toFixed(2)}s</span>
            <span class="h3-tag">${stepTag}</span>
            <span class="h3-tag">${escapeHtml(samplerTag)}</span>
            ${d.extra_lora_label ? `<span class="h3-tag">${escapeHtml(d.extra_lora_label)}${d.auto_lora ? ' · 自动' : ''}</span>` : ''}
            ${isVsr ? '' : `<span class="h3-tag">seed ${d.seed}</span>`}
          </div>
          <div class="h3-draft-prompt" title="${escapeHtml(d.prompt)}">${escapeHtml(d.prompt)}</div>
          <div class="h3-draft-actions">
            <button class="h3-btn" data-act="import">导入工作台</button>
            <button class="h3-btn" data-act="vsr" ${vsrReady ? '' : 'disabled'} title="${escapeHtml(vsrTitle)}">RelayVSR 2×</button>
            <button class="h3-btn" data-act="sr">超分 2×</button>
            <button class="h3-btn" data-act="fi">补帧 2×</button>
            <button class="h3-btn h3-btn-ai" data-act="both">超分 + 补帧</button>
            <a class="h3-btn h3-btn-ghost" href="${videoUrl}" download="${escapeHtml(d.id)}.mp4" target="_blank" rel="noopener">下载</a>
            <button class="h3-btn h3-btn-ghost h3-btn-danger" data-act="delete">删除</button>
          </div>
        </div>
      `;
      card.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => onDraftAction(btn.dataset.act, d, btn));
      });
      wrap.appendChild(card);
    }
  }

  function optionsFor(act) {
    if (act === 'sr') return { superRes: { enabled: true, model: 'realesr-animevideov3', scale: 2, tile: 0 }, interpolate: { enabled: false, factor: 2, model: 'rife-v4.6' } };
    if (act === 'fi') return { superRes: { enabled: false, model: 'realesr-animevideov3', scale: 2, tile: 0 }, interpolate: { enabled: true, factor: 2, model: 'rife-v4.6' } };
    if (act === 'both') return { superRes: { enabled: true, model: 'realesr-animevideov3', scale: 2, tile: 0 }, interpolate: { enabled: true, factor: 2, model: 'rife-v4.6' } };
    return null;
  }

  async function onDraftAction(act, d, btn) {
    if (act === 'delete') {
      if (!confirm('删除这个草稿及视频文件？')) return;
      try { await api(`/api/drafts/${encodeURIComponent(d.id)}`, { method: 'DELETE' }); toast('已删除'); refreshDrafts(); } catch (e) { toast(e.message); }
      return;
    }
    if (act === 'vsr') {
      btn.disabled = true;
      const old = btn.textContent;
      btn.textContent = '提交超分…';
      try {
        const res = await api(`/api/drafts/${encodeURIComponent(d.id)}/upscale`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
        });
        toast('已提交 RelayVSR 2× 超分，完成后会生成新草稿');
        if (res.job) console.log('relayvsr job', res.job);
        await refreshJobs();
        ensurePolling();
      } catch (e) {
        toast('提交 RelayVSR 超分失败：' + e.message);
      } finally {
        btn.disabled = false;
        btn.textContent = old;
      }
      return;
    }
    const base = bridgeBase();
    if (!base) {
      toast('请从「视频工作台 → H3 创作台」打开本页，才能一键导入与后处理');
      return;
    }
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = act === 'import' ? '导入中…' : '已提交…';
    try {
      const body = { draftId: d.id };
      if (act !== 'import') body.options = optionsFor(act);
      // Workbench bridge route: /api/video-workbench/h3/import-draft.
      // It is NOT under the H3 service's /api prefix, so call it directly instead of api().
      const res = await fetch(base + '/import-draft', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const text = await res.text();
      let data;
      try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
      if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.warning) toast('已导入素材库，但后处理未排队：' + data.warning);
      else if (act === 'import') toast('已导入工作台素材库，关闭本页即可在草稿中查看');
      else if (data.job) toast('已导入工作台并排队后处理，关闭本页即可查看进度');
      else toast('已导入工作台素材库');
      if (data.job) console.log('workbench job', data.job);
    } catch (e) { toast('导入失败：' + e.message); }
    finally { btn.disabled = false; btn.textContent = old; }
  }

  function bindEvents() {
    $('#dropzone').addEventListener('click', (e) => {
      if (state.mode === 't2v') return;
      if (e.target.closest('.del')) return;
      $('#fileInput').click();
    });
    $('#fileInput').addEventListener('change', (e) => { uploadFiles(Array.from(e.target.files || [])); e.target.value = ''; });
    const dz = $('#dropzone');
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', (e) => { if (state.mode !== 't2v') uploadFiles(Array.from(e.dataTransfer.files || [])); });
    const vdz = $('#videoDropzone');
    if (vdz) {
      vdz.addEventListener('click', (e) => {
        if (state.videoUploading) return;
        if (e.target.closest('#videoPicked') || e.target.closest('button') || e.target.closest('video')) return;
        $('#videoInput').click();
      });
      ['dragenter', 'dragover'].forEach((ev) => vdz.addEventListener(ev, (e) => { e.preventDefault(); vdz.classList.add('drag'); }));
      ['dragleave', 'drop'].forEach((ev) => vdz.addEventListener(ev, (e) => { e.preventDefault(); vdz.classList.remove('drag'); }));
      vdz.addEventListener('drop', (e) => {
        if (state.videoUploading) return;
        const file = (e.dataTransfer.files || [])[0];
        if (file) uploadVideo(file);
      });
      $('#videoInput').addEventListener('change', (e) => {
        const file = (e.target.files || [])[0];
        e.target.value = '';
        if (file) uploadVideo(file);
      });
      $('#videoReplace').addEventListener('click', () => {
        if (!state.videoUploading) $('#videoInput').click();
      });
      $('#videoRemove').addEventListener('click', () => {
        if (state.videoUploading) return;
        clearVideo();
        toast('已移除源视频');
      });
      ['#viggleSizeMode', '#viggleMegapixels', '#viggleGuide', '#viggleFrames'].forEach((id) => {
        const el = $(id);
        if (!el) return;
        el.addEventListener('input', updateViggleUi);
        el.addEventListener('change', updateViggleUi);
      });
      const presetSel = $('#preset');
      if (presetSel) presetSel.addEventListener('change', updateViggleUi);
    }
    $('#enhanceBtn').addEventListener('click', enhancePrompt);
    $('#autoPromptBtn').addEventListener('click', enhancePrompt);
    $('#generateBtn').addEventListener('click', generate);
    $('#prompt').addEventListener('input', () => {
      state.promptSource = 'manual';
      if ($('#prompt').value.trim()) $('#promptHint').textContent = '正向提示词已改为手动编写；生成时会以这里的内容为准。';
    });
    $('#negative').addEventListener('input', () => { state.negativeSource = 'manual'; });
    $('#idea').addEventListener('input', () => {
      if (state.promptSource !== 'manual' && state.promptAutoIdea && $('#idea').value.trim() !== state.promptAutoIdea) {
        $('#promptHint').textContent = '想法已修改：点「开始生成」会按新想法自动重写提示词；若继续手改正向提示词，则优先用手改内容。';
      }
    });
    $('#engine').addEventListener('change', updateEngineUi);
    $('#promptTemplate').addEventListener('change', updateEngineUi);
    $('#refreshBtn').addEventListener('click', async () => { await refreshHealth(); await refreshJobs(); await refreshDrafts(); toast('已刷新'); });
    $('#steps').addEventListener('input', () => { state.modeTouchedSteps = true; });
    $('#lora').addEventListener('change', () => {
      const meta = currentLora();
      if (meta && isCameraLora(meta.name)) {
        $('#cameraLora').value = meta.name;
        $('#cameraApply').checked = true;
        if (!$('#cameraMotion').value.trim()) {
          const p = selectedCameraPreset();
          if (p) {
            $('#cameraMotion').value = p.motion;
            state.cameraMotionDirty = false;
          }
        }
        toast('已开启运镜模式；可在上方选择镜头模板');
      } else if ($('#cameraApply').checked) {
        $('#cameraApply').checked = false;
        toast('已切换为普通 LoRA，运镜已关闭');
      }
      setSamplingFromLora();
      syncCameraUi();
    });
    $('#cameraApply').addEventListener('change', (e) => {
      if (e.target.checked) setCameraEnabled(true);
      else setCameraEnabled(false);
    });
    $('#cameraPreset').addEventListener('change', (e) => {
      selectCameraPreset(e.target.value, { enable: true, overwrite: true });
      const p = selectedCameraPreset();
      if (p && $('#cameraApply').checked) toast(`已套用运镜：${p.title}`);
    });
    $('#cameraLora').addEventListener('change', (e) => {
      const name = e.target.value;
      if (!name) return;
      if (cameraSupported()) {
        $('#lora').value = name;
        $('#cameraApply').checked = true;
        setCameraEnabled(true);
        syncCameraUi();
        toast('已切换运镜 LoRA');
      }
    });
    $('#cameraMotion').addEventListener('input', () => {
      state.cameraMotionDirty = true;
      updateCameraHint();
    });
    document.querySelectorAll('[data-camera-strength]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!cameraSupported()) return;
        $('#loraStrength').value = btn.dataset.cameraStrength;
        syncCameraUi();
        if ($('#cameraApply').checked) toast(`运镜强度设为 ${btn.dataset.cameraStrength}`);
      });
    });
    $('#cameraTemplateBtn').addEventListener('click', () => {
      const p = selectedCameraPreset();
      if (!p) { toast('请先选择运镜模板'); return; }
      selectCameraPreset(p.id, { enable: true, overwrite: true });
      if ($('#cameraApply').checked) toast(`已套用运镜：${p.title}`);
    });
    $('#cameraClearBtn').addEventListener('click', () => {
      setCameraEnabled(false, { clearMotion: true });
      toast('已关闭运镜，可继续普通生成');
    });
    $('#loraStrength').addEventListener('input', syncCameraUi);
    $('#duration').addEventListener('change', () => {
      const f = framesForDuration($('#duration').value);
      $('#promptHint').textContent = `将生成 ${f} 帧 ≈ ${(f / 24).toFixed(2)} 秒`;
    });
    $('#resetBtn').addEventListener('click', () => {
      $('#idea').value = ''; $('#prompt').value = ''; $('#negative').value = '';
      state.promptSource = ''; state.promptAutoIdea = ''; state.negativeSource = '';
      state.uploads.forEach((u) => URL.revokeObjectURL(u.preview));
      state.uploads = []; renderUploadState(); $('#seed').value = '-1';
      $('#cameraApply').checked = false;
      $('#cameraMotion').value = '';
      state.cameraMotionDirty = false;
      $('#lora').value = '';
      if ($('#viggleSizeMode')) $('#viggleSizeMode').value = 'Megapixels';
      if ($('#viggleMegapixels')) $('#viggleMegapixels').value = '0.5';
      if ($('#viggleGuide')) $('#viggleGuide').value = '0.25';
      if ($('#viggleFrames')) $('#viggleFrames').value = '0';
      clearVideo();
      setSamplingFromLora();
      syncModeUi();
      $('#promptHint').textContent = '提示词会按 H3 格式自动补全镜头、光线、运动与声音';
    });
    window.addEventListener('beforeunload', () => state.uploads.forEach((u) => URL.revokeObjectURL(u.preview)));
  }

  async function init() {
    bindEvents();
    await refreshHealth();
    await refreshJobs();
    await refreshDrafts();
    ensurePolling();
    setInterval(refreshHealth, 15000);
    setInterval(refreshDrafts, 8000);
  }
  init();
})();
