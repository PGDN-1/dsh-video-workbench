# -*- coding: utf-8 -*-
"""MiniMax H3 Studio — local web UI + ComfyUI orchestrator (stdlib only).

Run:  python server.py  (default http://127.0.0.1:8790)
The service talks to a local ComfyUI at http://127.0.0.1:8188 and exposes a
small JSON API used by the H3 page and the video-workbench bridge.
"""
from __future__ import annotations

import base64
import io
import json
import mimetypes
import os
import random
import re
import shutil
import subprocess
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid
from email.parser import BytesParser
from email.policy import default as email_default_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from prompt_director import PROMPT_TEMPLATE_IDS, enhance, normalize_prompt_template

ROOT = Path(__file__).resolve().parent
CONFIG_FILE = ROOT / "config.json"
LORA_CATALOG_FILE = ROOT / "lora_catalog.json"
CAMERA_PRESETS_FILE = ROOT / "camera_presets.json"
# Portable defaults: keep every machine-specific location overridable.  The
# runtime is normally unpacked to <H3_ROOT>, with its models in
# <H3_ROOT>/models and its shared drafts in <H3_ROOT>/drafts.
_HOME = Path.home()
_DEFAULT_COMFY_ROOT = Path(os.environ.get("H3_COMFY_ROOT", str(_HOME / "ComfyUI_windows_portable")))
DEFAULT_CONFIG: Dict[str, Any] = {
    "host": "127.0.0.1",
    "port": 8790,
    "comfy_url": "http://127.0.0.1:8188",
    "comfy_output": os.environ.get("H3_COMFY_OUTPUT", str(_DEFAULT_COMFY_ROOT / "ComfyUI" / "output")),
    "model_dir": os.environ.get("H3_MODEL_DIR", str(ROOT.parent / "models")),
    "data_dir": os.environ.get("H3_DATA_DIR", str(ROOT / "data")),
    # Shared with the video-workbench bridge; override both sides with the same
    # absolute path when the runtime lives outside the default directory.
    "draft_dir": os.environ.get("DSH_H3_DRAFT_DIR", str(ROOT.parent / "drafts")),
    "default_width": 1024,
    "default_height": 576,
    "default_frames": 124,
    "default_steps_fl2v": 8,
    "default_steps_ref2v": 4,
    "default_cfg": 1.0,
    "default_sampler": "res_multistep",
    "default_scheduler": "simple",
    "model_fl2va": "MiniMax-H3-FL2VA-Pruned-Q3_K_M.gguf",
    "model_ref2va": "MiniMax-H3-Ref2VA-Pruned-Q3_K_M.gguf",
    "lora_fl2v": "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors",
    "lora_ref2v": "minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors",
    "clip_name": "qwen3vl_4b_fp8_scaled.safetensors",
    "clip_type": "auto",
    "clip_projection": "mmh3-4b-ClipProj-v3-mlp.safetensors",
    "video_vae": "minimax_h3_video_vae_fp16.safetensors",
    "audio_vae": "minimax_h3_audio_vae_fp32.safetensors",
    "allow_uncensored": True,
    "max_upload_mb": 50,
    "max_video_upload_mb": 400,
    "default_engine": "auto",
    # Tela is the low-VRAM 6-step fast-draft engine.  The combo names below
    # must match ComfyUI's registered Tela combo strings (backslashes are real).
    "tela": {
        "enabled": True,
        "checkpoint_fl2va": r"MiniMax-H3\tela-minimax-h3-fl2va-int4.safetensors",
        "checkpoint_ref2va": r"MiniMax-H3\tela-minimax-h3-ref2va-int4.safetensors",
        "text_encoder": "tela-qwen3vl_32b_minimax_h3_int4.safetensors",
        "video_vae": "minimax_h3_video_vae_fp16.safetensors",
        "audio_vae": "minimax_h3_audio_vae_fp32.safetensors",
        "lora_fl2va": r"MiniMax-H3\pika_h3_flex_fl2va_v1_bf16.safetensors",
        "lora_ref2va": r"MiniMax-H3\pika_h3_flex_ref2va_v1_bf16.safetensors",
        "vram_budget": "8gb",
        "attention_mode": "default",
        "residency_policy": "Automatic",
        "preload_codecs": "off",
        "ram_budget": "auto",
        "one_shot": "on",
        "native_upscale": "off",
        "steps": 6,
        "sampler": "pika_6",
        "scheduler": "default",
        "video_shift": 12.0,
        "audio_shift": 3.0,
        "pika_strength": 1.0,
        "pika_character_swap_strength": 0.4,
    },
    # RelayVSR post-processing runs on an existing draft through ComfyUI;
    # it is independent from the selected draft engine.
    "relayvsr": {
        "enabled": True,
        "upscaler": r"diffusion_models/RelayVSR/relayvsr_x2_lightx2v_int8_convrot.safetensors",
        "decoder": r"vae/RelayVSR/relayvsr_flash_vae_x2_fp32.safetensors",
        "scale": 2.0,
        "detail": 1.0,
        "interval": 15,
        "vram_budget": "8gb",
    },
    # Viggle Remake runs natively inside Tela: upload a source video plus a
    # character/reference picture and keep the source motion/camera.
    "viggle": {
        "enabled": True,
        "checkpoint": r"MiniMax-H3\viggle_remake_swap_pruned_int8_convrot.safetensors",
        "text_encoder": "tela-qwen3vl_32b_minimax_h3_int4.safetensors",
        "video_vae": "minimax_h3_video_vae_int8_convrot.safetensors",
        "audio_vae": "minimax_h3_audio_vae_fp32.safetensors",
        "vram_budget": "8gb",
        "attention_mode": "default",
        "residency_policy": "Automatic",
        "preload_codecs": "off",
        "ram_budget": "auto",
        "one_shot": "on",
        "frames": 0,
        "size_mode": "Megapixels",
        "megapixels": 0.5,
        "guide_megapixels": 0.25,
        "keyframe_until": 0.9,
        "estimate_seconds": 600,
    },
    "llm": {"endpoint": "", "model": "", "api_key": "", "enabled": False},
}
MODES = [
    {"id": "t2v", "name": "文生视频", "desc": "输入文字，生成带环境声的视频"},
    {"id": "i2v", "name": "图生视频", "desc": "上传首帧图，按描述让画面动起来"},
    {"id": "ref", "name": "参考生视频", "desc": "上传 1-9 张角色/场景参考图，保持身份与风格"},
    {"id": "replace", "name": "人物替换", "desc": "图1=人物身份，图2=目标场景/原画面；参考驱动重绘"},
    {"id": "viggle", "name": "视频换人", "desc": "上传原视频 + 角色参考图，Viggle Remake 保留原视频动作与镜头换人"},
]
PRESETS = [
    {"id": "preview", "name": "极速试镜 · 768×448（8GB 优先）", "width": 768, "height": 448},
    {"id": "16x9", "name": "横屏 16:9", "width": 1024, "height": 576},
    {"id": "16x9hd", "name": "横屏 16:9 高清", "width": 1280, "height": 720},
    {"id": "9x16", "name": "竖屏 9:16", "width": 576, "height": 1024},
    {"id": "9x16hd", "name": "竖屏 9:16 高清", "width": 720, "height": 1280},
    {"id": "1x1", "name": "方形 1:1", "width": 768, "height": 768},
    {"id": "4x3", "name": "横屏 4:3", "width": 960, "height": 720},
]
# Curated subset verified against ComfyUI's SAMPLER_NAMES / SCHEDULER_HANDLERS.
SAMPLERS = [
    {"id": "res_multistep", "name": "res_multistep（H3 默认，稳）"},
    {"id": "er_sde", "name": "er_sde（动作 / 人物替换推荐）"},
    {"id": "euler", "name": "euler（AfterMidnight 专用）"},
    {"id": "euler_ancestral", "name": "euler_ancestral"},
    {"id": "dpmpp_2m", "name": "dpmpp_2m"},
    {"id": "dpmpp_2m_sde", "name": "dpmpp_2m_sde"},
    {"id": "heun", "name": "heun"},
    {"id": "uni_pc", "name": "uni_pc"},
]
SCHEDULERS = [
    {"id": "simple", "name": "simple（H3 默认）"},
    {"id": "normal", "name": "normal（人物替换 / Character Swap）"},
    {"id": "beta", "name": "beta（AfterMidnight 专用）"},
    {"id": "karras", "name": "karras"},
    {"id": "exponential", "name": "exponential"},
    {"id": "sgm_uniform", "name": "sgm_uniform"},
    {"id": "ddim_uniform", "name": "ddim_uniform"},
]
ENGINES = [
    {"id": "auto", "name": "自动选择", "desc": "5–10 秒、最高 720p 且没有精修专用 LoRA 时优先 Tela；否则回退精修管线"},
    {"id": "tela", "name": "Tela 极速 · 8GB 抽卡", "desc": "Tela 0.6.1 + Pika 6 步，显式 8GB VRAM 预算；适合 5 秒快速抽卡"},
    {"id": "quality", "name": "精修 · ComfyUI GGUF", "desc": "8 步 FL2V / 4 步 Ref2V，支持多 LoRA 与 AfterMidnight 专用配方"},
]
PROMPT_TEMPLATES = [
    {"id": "standard", "name": "标准 H3 提示词", "desc": "自动补全镜头、光线、运动与声音，适合单镜头"},
    {"id": "anti_collapse", "name": "五段式防崩脸 · RelayVSR 多参指南", "desc": "主体定义/摘要/保留项/带时间码分镜/声音；中近景与胸上特写，适合 5–10 秒多切人物镜头"},
    {"id": "wushu", "name": "武戏动作 · H3 官方镜表", "desc": "3–5 镜动作链：试探→格挡/闪避→借力反击→结果；锁定兵器数量与握持手，含时间码与声音"},
    {"id": "replacement", "name": "人物替换 · 六段式全参考", "desc": "Ref2VA 全参考结构：图1锁定脸/发型/身份，保留目标画面机位、姿态、动作、光线和背景"},
    {"id": "mv_lipsync", "name": "MV 对口型 · 六段式", "desc": "六段式表演提示词：成年声明、图1/图2优先级、开场口型、演唱过程、收尾状态与手部轮换"},
    {"id": "viggle_swap", "name": "视频换人 · Viggle 指令", "desc": "源视频保动作/镜头/节奏，Picture 1 保人物脸、发型、体型与服装；只替换主体"},
]

# Complete-file lower bounds (bytes).  A partially downloaded .gguf/.safetensors
# exists on disk but must never be reported as ready or sent to ComfyUI.
# Values are a few MB under the published sizes from the Hugging Face repos.
MIN_MODEL_BYTES: Dict[str, int] = {
    "fl2va": int(8480 * 1024 * 1024),
    "ref2va": int(8480 * 1024 * 1024),
    "lora_fl2v": int(1855 * 1024 * 1024),
    "lora_ref2v": int(1855 * 1024 * 1024),
    "clip": int(4990 * 1024 * 1024),
    "clip_proj": int(300 * 1024 * 1024),
    "video_vae": int(4958 * 1024 * 1024),
    "audio_vae": int(570 * 1024 * 1024),
}

# Tela v0.6.1 files live under the shared H3 model tree (see
# <H3_ROOT>/config/extra_model_paths.yaml).  The checkpoint / encoder are
# large, so gate them on real byte sizes rather than mere existence.
TELA_FILES: Dict[str, str] = {
    "fl2va": "diffusion_models/MiniMax-H3/tela-minimax-h3-fl2va-int4.safetensors",
    "ref2va": "diffusion_models/MiniMax-H3/tela-minimax-h3-ref2va-int4.safetensors",
    "text_encoder": "text_encoders/tela-qwen3vl_32b_minimax_h3_int4.safetensors",
    "video_vae": "vae/minimax_h3_video_vae_fp16.safetensors",
    "audio_vae": "vae/minimax_h3_audio_vae_fp32.safetensors",
    "lora_fl2va": "loras/MiniMax-H3/pika_h3_flex_fl2va_v1_bf16.safetensors",
    "lora_ref2va": "loras/MiniMax-H3/pika_h3_flex_ref2va_v1_bf16.safetensors",
    "character_swap": "loras/h3_character_swap_v1.5.safetensors",
    "latent_upscaler": "latent_upscale_models/h3_upscaler_lms_v0.1.safetensors",
}
MIN_TELA_BYTES: Dict[str, int] = {
    "fl2va": int(11100 * 1024 * 1024),
    "ref2va": int(11100 * 1024 * 1024),
    "text_encoder": int(13800 * 1024 * 1024),
    "video_vae": int(4900 * 1024 * 1024),
    "audio_vae": int(550 * 1024 * 1024),
    "lora_fl2va": int(1800 * 1024 * 1024),
    "lora_ref2va": int(1800 * 1024 * 1024),
    "character_swap": int(140 * 1024 * 1024),
    "latent_upscaler": int(600 * 1024 * 1024),
}
TELA_FILE_LABELS: Dict[str, str] = {
    "fl2va": "Tela FL2VA INT4 主模型",
    "ref2va": "Tela Ref2VA INT4 主模型",
    "text_encoder": "Tela Qwen3-VL 32B INT4 文本编码器",
    "video_vae": "MiniMax-H3 视频 VAE",
    "audio_vae": "MiniMax-H3 音频 VAE",
    "lora_fl2va": "Pika H3 Flex FL2VA LoRA",
    "lora_ref2va": "Pika H3 Flex Ref2VA LoRA",
    "character_swap": "Character Swap v1.5 LoRA",
    "latent_upscaler": "H3 潜空间放大模型",
}
RELAYVSR_FILES: Dict[str, str] = {
    "upscaler": "diffusion_models/RelayVSR/relayvsr_x2_lightx2v_int8_convrot.safetensors",
    "decoder": "vae/RelayVSR/relayvsr_flash_vae_x2_fp32.safetensors",
}
MIN_RELAYVSR_BYTES: Dict[str, int] = {
    "upscaler": int(4600 * 1024 * 1024),
    "decoder": int(110 * 1024 * 1024),
}
VIGGLE_FILES: Dict[str, str] = {
    "checkpoint": "diffusion_models/MiniMax-H3/viggle_remake_swap_pruned_int8_convrot.safetensors",
    "text_encoder": "text_encoders/tela-qwen3vl_32b_minimax_h3_int4.safetensors",
    "video_vae": "vae/minimax_h3_video_vae_int8_convrot.safetensors",
    "audio_vae": "vae/minimax_h3_audio_vae_fp32.safetensors",
}
MIN_VIGGLE_BYTES: Dict[str, int] = {
    "checkpoint": int(19000 * 1024 * 1024),
    "text_encoder": int(13800 * 1024 * 1024),
    "video_vae": int(2500 * 1024 * 1024),
    "audio_vae": int(550 * 1024 * 1024),
}
VIGGLE_FILE_LABELS: Dict[str, str] = {
    "checkpoint": "Viggle Remake Swap INT8 主模型",
    "text_encoder": "Tela Qwen3-VL 32B INT4 文本编码器",
    "video_vae": "MiniMax-H3 视频 VAE INT8",
    "audio_vae": "MiniMax-H3 音频 VAE",
}


def deep_merge(base: Dict[str, Any], override: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load_config() -> Dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG_FILE.exists():
        try:
            cfg = deep_merge(cfg, json.loads(CONFIG_FILE.read_text(encoding="utf-8")))
        except Exception:
            pass
    # environment overrides are handy for scripts
    for key, env in (("port", "H3_STUDIO_PORT"), ("comfy_url", "H3_COMFY_URL"),
                     ("model_dir", "H3_MODEL_DIR"), ("draft_dir", "H3_DRAFT_DIR")):
        if os.environ.get(env):
            cfg[key] = int(os.environ[env]) if key == "port" else os.environ[env]
    return cfg


CFG = load_config()
DATA_DIR = Path(CFG["data_dir"])
JOBS_DIR = DATA_DIR / "jobs"
UPLOADS_DIR = DATA_DIR / "uploads"
DRAFTS_DIR = Path(CFG["draft_dir"])
STATIC_DIR = ROOT / "static"
for d in (DATA_DIR, JOBS_DIR, UPLOADS_DIR, DRAFTS_DIR):
    d.mkdir(parents=True, exist_ok=True)
JOBS: Dict[str, Dict[str, Any]] = {}
JOBS_LOCK = threading.RLock()
CLIENT_ID = "h3-studio-" + uuid.uuid4().hex[:10]


def now_ms() -> int:
    return int(time.time() * 1000)


def write_json(path: Path, data: Any) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def read_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def snap_frames(n: int) -> int:
    n = max(5, int(n or 124))
    k = round((n - 5) / 17.0)
    k = max(0, min(211, k))
    return 5 + 17 * k


def frames_for_duration(seconds: float) -> int:
    return snap_frames(int(round(float(seconds or 5.0) * 24.0)))


def apply_lora_trigger(prompt: str, trigger: str) -> str:
    """Put a LoRA's required trigger at the very front, without duplicating it."""
    text = (prompt or "").strip()
    trig = (trigger or "").strip().strip(",")
    if not trig:
        return text
    head = text[:max(len(trig) + 12, 80)].lower()
    if re.search(r"(?<![a-z0-9_])" + re.escape(trig.lower()) + r"(?![a-z0-9_])", head):
        return text
    return trig + ", " + text


def auto_lora_for_mode(mode: str) -> str:
    for name, meta in load_lora_catalog().items():
        if mode not in (meta.get("auto_for_modes") or []):
            continue
        p = Path(CFG["model_dir"]) / "loras" / name
        if p.exists() and p.stat().st_size >= float(meta.get("min_mb", 20)) * 1024 * 1024:
            return name
    return ""


def http_json(url: str, data: Any = None, timeout: float = 30.0,
              method: Optional[str] = None, headers: Optional[Dict[str, str]] = None) -> Any:
    h = {"Accept": "application/json"}
    if headers:
        h.update(headers)
    body = None
    if data is not None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        h.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=body, headers=h, method=method or ("POST" if body is not None else "GET"))
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
    if not raw:
        return {}
    return json.loads(raw.decode("utf-8", errors="replace"))


def comfy_get(path: str, timeout: float = 5.0) -> Any:
    return http_json(CFG["comfy_url"].rstrip("/") + path, timeout=timeout)


def comfy_post(path: str, data: Any, timeout: float = 30.0) -> Any:
    return http_json(CFG["comfy_url"].rstrip("/") + path, data=data, timeout=timeout)


def comfy_upload(local_path: Path, name: Optional[str] = None) -> Dict[str, Any]:
    boundary = "----H3Studio" + uuid.uuid4().hex
    filename = name or f"h3_{uuid.uuid4().hex[:10]}_{local_path.name}"
    ctype = mimetypes.guess_type(local_path.name)[0] or "application/octet-stream"
    content = local_path.read_bytes()
    chunks = [
        f"--{boundary}\r\n".encode(),
        f'Content-Disposition: form-data; name="image"; filename="{filename}"\r\n'.encode("utf-8"),
        f"Content-Type: {ctype}\r\n\r\n".encode(),
        content,
        b"\r\n",
        f"--{boundary}\r\n".encode(),
        b'Content-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n',
        f"--{boundary}\r\n".encode(),
        b'Content-Disposition: form-data; name="type"\r\n\r\ninput\r\n',
        f"--{boundary}--\r\n".encode(),
    ]
    body = b"".join(chunks)
    req = urllib.request.Request(
        CFG["comfy_url"].rstrip("/") + "/upload/image",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}", "Accept": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def model_paths() -> Dict[str, Path]:
    md = Path(CFG["model_dir"])
    return {
        "fl2va": md / "diffusion_models" / CFG["model_fl2va"],
        "ref2va": md / "diffusion_models" / CFG["model_ref2va"],
        "lora_fl2v": md / "loras" / CFG["lora_fl2v"],
        "lora_ref2v": md / "loras" / CFG["lora_ref2v"],
        "clip": md / "text_encoders" / CFG["clip_name"],
        "clip_proj": md / "clip_projections" / CFG["clip_projection"],
        "video_vae": md / "vae" / CFG["video_vae"],
        "audio_vae": md / "vae" / CFG["audio_vae"],
    }


def missing_models(mode: Optional[str] = None) -> List[str]:
    paths = model_paths()
    keys = ["clip", "clip_proj", "video_vae", "audio_vae", "fl2va", "lora_fl2v"]
    if mode in ("ref", "replace"):
        keys = ["clip", "clip_proj", "video_vae", "audio_vae", "ref2va", "lora_ref2v"]
    out = []
    for k in keys:
        p = paths[k]
        if not p.exists() or p.stat().st_size < MIN_MODEL_BYTES[k]:
            out.append(str(p))
    return out


def tela_file_paths() -> Dict[str, Path]:
    md = Path(CFG["model_dir"])
    return {key: md / rel for key, rel in TELA_FILES.items()}


def tela_key_status(key: str) -> Dict[str, Any]:
    p = tela_file_paths()[key]
    try:
        size = p.stat().st_size
    except OSError:
        size = 0
    need = int(MIN_TELA_BYTES.get(key, 1))
    return {
        "key": key, "label": TELA_FILE_LABELS.get(key, key),
        "name": p.name, "path": str(p), "size": size, "min_bytes": need,
        "ok": size >= need,
    }


def tela_missing_models(mode: Optional[str] = None) -> List[str]:
    keys = ["text_encoder", "video_vae", "audio_vae"]
    if mode in ("ref", "replace"):
        keys += ["ref2va", "lora_ref2va"]
        if mode == "replace":
            keys += ["character_swap"]
    else:
        keys += ["fl2va", "lora_fl2va"]
    if _as_bool((CFG.get("tela") or {}).get("native_upscale"), False):
        keys.append("latent_upscaler")
    out = []
    for key in keys:
        st = tela_key_status(key)
        if not st["ok"]:
            out.append(st["path"])
    return out


def tela_health() -> Dict[str, Any]:
    t = CFG.get("tela") or {}
    mode_status: Dict[str, Any] = {}
    for mode in ("t2v", "i2v", "ref", "replace"):
        miss = tela_missing_models(mode)
        mode_status[mode] = {"ready": len(miss) == 0, "missing": miss}
    checks = [tela_key_status(k) for k in TELA_FILES]
    return {
        "enabled": _as_bool(t.get("enabled"), True),
        "ready": len(tela_missing_models("t2v")) == 0 and len(tela_missing_models("ref")) == 0,
        "mode_status": mode_status,
        "checks": checks,
        "vram_budget": t.get("vram_budget", "8gb"),
        "steps": int(t.get("steps", 6)),
        "sampler": t.get("sampler", "pika_6"),
    }


def tela_lora_family(mode: str) -> str:
    return "ref2va" if mode in ("ref", "replace") else "fl2va"


def choose_engine(requested: str, mode: str, width: int, height: int, frames: int,
                  lora_name: str, camera_apply: bool, meta: Optional[Dict[str, Any]] = None) -> Tuple[str, str]:
    """Pick Tela for quick 5-10s <=720p drafts, quality GGUF otherwise."""
    req = (requested or "auto").strip().lower()
    if req not in ("auto", "tela", "quality"):
        raise ValueError("engine 必须是 auto / tela / quality")
    if mode == "viggle":
        if req == "quality":
            raise ValueError("视频换人由 Tela Viggle 引擎执行，请选自动或 Tela，不支持精修 GGUF 管线")
        miss = viggle_missing_models()
        if miss:
            raise ValueError("Viggle 视频换人模型尚未就绪，缺少: " + ", ".join(Path(x).name for x in miss))
        return "viggle", "Tela Viggle Remake：保留源视频动作与镜头，按角色图重绘人物（8GB 显存预算）"
    if req == "quality":
        return "quality", "已手动选择精修 ComfyUI GGUF 管线"
    t = CFG.get("tela") or {}
    enabled = _as_bool(t.get("enabled"), True)
    miss = tela_missing_models(mode) if enabled else ["Tela 已在配置中停用"]
    if req == "tela":
        if miss:
            raise ValueError("Tela 极速引擎尚未就绪，缺少: " + ", ".join(Path(x).name for x in miss))
        return "tela", "已手动选择 Tela 0.6.1 + Pika 6 步（8GB 显存预算）"
    # auto routing
    if not enabled or miss:
        return "quality", "Tela 尚未就绪，自动回退到精修 GGUF 管线"
    duration = frames / 24.0
    if duration > 10.01:
        return "quality", "时长超过 10 秒，使用精修 GGUF 管线保证稳定性"
    if max(width, height) > 1280:
        return "quality", "分辨率超过 1280×720，使用精修 GGUF 管线"
    if camera_apply:
        return "quality", "已启用 Camera Motion LoRA，自动走精修 GGUF 管线"
    special = bool(lora_name) and not (
        lora_name == "h3_character_swap_v1.5.safetensors" or bool((meta or {}).get("tela_compatible"))
    )
    if special:
        return "quality", "所选扩展 LoRA 为精修配方，自动走精修 GGUF 管线"
    return "tela", "5–10 秒 / 不超过 720p 的轻量抽卡，自动选择 Tela + Pika 6 步"


def load_lora_catalog() -> Dict[str, Any]:
    data = read_json(LORA_CATALOG_FILE, {}) or {}
    return data.get("loras", data) if isinstance(data, dict) else {}


def lora_meta(name: str) -> Dict[str, Any]:
    """Metadata for a user-selectable (extra) LoRA; empty for turbo/unknown/partial."""
    catalog = load_lora_catalog()
    meta = catalog.get(name) or {}
    out = dict(meta)
    out.setdefault("label", Path(name).stem if name else "未命名 LoRA")
    out.setdefault("category", "其他")
    out.setdefault("modes", ["t2v", "i2v", "ref", "replace"])
    out.setdefault("trigger", "")
    out.setdefault("strength", 0.8)
    out.setdefault("nsfw", False)
    out.setdefault("notes", "未收录到目录，按 0.8 强度起测。")
    out.setdefault("min_mb", 20)
    out.setdefault("auto_for_modes", [])
    return out


def list_loras() -> List[Dict[str, Any]]:
    """LoRA files that are complete and safe to expose as an extra adapter.

    The two turbo accelerators are managed automatically by the workflow and
    deliberately excluded from the picker (a wrong pairing, e.g. Ref2V Turbo
    on an FL2V graph, would break the step-distillation schedule).
    """
    out = []
    ldir = Path(CFG["model_dir"]) / "loras"
    hidden = {CFG["lora_fl2v"], CFG["lora_ref2v"]}
    hidden.update({
        (CFG.get("tela") or {}).get("lora_fl2va", ""),
        (CFG.get("tela") or {}).get("lora_ref2va", ""),
        r"MiniMax-H3\pika_h3_flex_fl2va_v1_bf16.safetensors",
        r"MiniMax-H3\pika_h3_flex_ref2va_v1_bf16.safetensors",
    })
    if ldir.exists():
        for p in sorted(ldir.glob("*.safetensors")):
            if p.name in hidden:
                continue
            size = p.stat().st_size
            meta = lora_meta(p.name)
            if size < float(meta.get("min_mb", 20)) * 1024 * 1024:
                continue
            item = {"name": p.name, "size": size}
            item.update(meta)
            out.append(item)
    return out


def _as_bool(value: Any, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on", "是")
    return bool(value)


def load_camera_library() -> Dict[str, Any]:
    data = read_json(CAMERA_PRESETS_FILE, {}) or {}
    if not isinstance(data, dict) or not isinstance(data.get("presets"), list):
        return {"version": 0, "count": 0, "trigger": "camera motion",
                "categories": [], "presets": [], "loraStrengthRange": [0.8, 1.0]}
    data.setdefault("count", len(data["presets"]))
    return data


def camera_preset_by_id(preset_id: str) -> Optional[Dict[str, Any]]:
    if not preset_id:
        return None
    for item in load_camera_library().get("presets", []):
        if item.get("id") == preset_id:
            return item
    return None


def is_camera_lora(name: str, meta: Optional[Dict[str, Any]] = None) -> bool:
    m = meta if meta is not None else lora_meta(name)
    return str(m.get("trigger") or "").strip().lower() == "camera motion"


def camera_loras() -> List[Dict[str, Any]]:
    out = []
    for item in list_loras():
        if not is_camera_lora(item["name"], item):
            continue
        out.append({
            "name": item["name"],
            "label": item.get("short_label") or item.get("label") or item["name"],
            "fullLabel": item.get("label") or item["name"],
            "size": item.get("size", 0),
            "strength": item.get("strength", 0.9),
        })
    return out


def default_camera_lora() -> str:
    names = [x["name"] for x in camera_loras()]
    for preferred in ("camera_motion_h3_lora_v1_1000_pruned.safetensors",):
        if preferred in names:
            return preferred
    return names[0] if names else ""


def resolve_camera_lora(name: str = "") -> str:
    allowed = {x["name"] for x in camera_loras()}
    if name:
        if name not in allowed:
            raise ValueError("所选运镜 LoRA 不可用或文件不完整: " + name)
        return name
    fallback = default_camera_lora()
    if not fallback:
        raise ValueError("运镜 LoRA 尚未就绪；请先在模型管理页下载或复制 Camera Motion LoRA")
    return fallback


def resolve_camera_request(body: Dict[str, Any]) -> Dict[str, Any]:
    apply = _as_bool(body.get("camera_apply"), False)
    out = {"apply": False, "preset": "", "motion": "", "title": ""}
    if not apply:
        return out
    pid = str(body.get("camera_preset") or "").strip()
    motion = str(body.get("camera_motion") or "").strip()
    title = str(body.get("camera_title") or "").strip()
    if not pid and not motion:
        raise ValueError("已开启运镜，但还没选择运镜模板或填写运镜描述")
    preset: Optional[Dict[str, Any]] = None
    if pid:
        preset = camera_preset_by_id(pid)
        if not preset:
            raise ValueError("运镜模板不存在: " + pid)
        if not motion:
            motion = str(preset.get("motion") or "")
        if not title:
            title = str(preset.get("title") or "")
    else:
        title = title or "自定义运镜"
    motion = re.sub(r"\s+", " ", motion).strip(" ,，;；")
    if not motion:
        raise ValueError("运镜描述不能为空")
    if len(motion) > 500:
        raise ValueError("运镜描述过长（最多 500 字符）")
    out.update({
        "apply": True,
        "preset": pid if preset else "",
        "motion": motion,
        "title": title or "自定义运镜",
    })
    return out


def ffprobe_bin() -> str:
    names = ("ffprobe.exe", "ffprobe") if os.name == "nt" else ("ffprobe",)
    for name in names:
        local = ROOT.parent / "tools" / name
        if local.exists():
            return str(local)
    return shutil.which("ffprobe") or "ffprobe"


def _parse_frame_rate(value: Any) -> float:
    raw = str(value or "").strip()
    if not raw or raw in ("0/0", "N/A"):
        return 0.0
    try:
        if "/" in raw:
            a, b = raw.split("/", 1)
            return float(a) / float(b) if float(b) else 0.0
        return float(raw)
    except Exception:
        return 0.0


def probe_video(path: Path) -> Dict[str, Any]:
    """Read real video metadata with the bundled static ffprobe."""
    cmd = [
        ffprobe_bin(), "-v", "error", "-print_format", "json",
        "-show_entries",
        "format=duration,size,bit_rate:stream=index,codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,nb_frames,duration",
        str(path),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=45,
                              creationflags=(0x08000000 if os.name == "nt" else 0))
    except FileNotFoundError:
        return {"ok": False, "error": "未找到 ffprobe，可上传视频但无法读取尺寸/时长"}
    except Exception as exc:
        return {"ok": False, "error": f"ffprobe 读取失败: {exc}"}
    if proc.returncode != 0:
        return {"ok": False, "error": (proc.stderr or "ffprobe 无法解析该视频").strip()[:400]}
    try:
        data = json.loads(proc.stdout or "{}")
    except Exception:
        return {"ok": False, "error": "ffprobe 输出无法解析"}
    streams = data.get("streams") or []
    fmt = data.get("format") or {}
    vs = next((s for s in streams if s.get("codec_type") == "video"), None)
    if not vs:
        return {"ok": False, "error": "文件里没有视频轨"}
    width = int(vs.get("width") or 0)
    height = int(vs.get("height") or 0)
    duration = 0.0
    for raw in (fmt.get("duration"), vs.get("duration")):
        try:
            duration = float(raw)
            if duration > 0:
                break
        except Exception:
            pass
    fps = _parse_frame_rate(vs.get("avg_frame_rate")) or _parse_frame_rate(vs.get("r_frame_rate"))
    try:
        frames = int(vs.get("nb_frames") or 0)
    except Exception:
        frames = 0
    if not frames and duration and fps:
        frames = int(round(duration * fps))
    return {
        "ok": True, "width": width, "height": height,
        "duration": round(duration, 3), "fps": round(fps or 24.0, 3),
        "frames": frames, "hasAudio": any(s.get("codec_type") == "audio" for s in streams),
        "codec": vs.get("codec_name") or "", "size": int(fmt.get("size") or 0),
    }


def viggle_fit_dims(src_w: int, src_h: int, p: Dict[str, Any]) -> Tuple[int, int]:
    """Approximate Tela Viggle output dimensions before the real output is probed.

    Tela applies its own aspect/bucket rounding for Megapixels mode (for example
    a 1536x896 source at 0.5 MP is rendered at 960x544), so the UI labels this
    estimate as approximate; draft metadata is replaced with ffprobe's result.
    """
    w, h = max(2, int(src_w or 0)), max(2, int(src_h or 0))
    mode = str(p.get("viggle_size_mode") or (CFG.get("viggle") or {}).get("size_mode") or "Megapixels")
    if mode == "Tela Default":
        return 960, 544
    if mode == "Custom":
        ow, oh = int(p.get("width") or 960), int(p.get("height") or 544)
        return max(32, int(round(ow / 32.0)) * 32), max(32, int(round(oh / 32.0)) * 32)
    if mode == "Megapixels":
        mp = float(p.get("viggle_megapixels") or (CFG.get("viggle") or {}).get("megapixels") or 0.5)
        mp = max(0.05, min(2.0, mp))
        scale = (mp * 1_000_000.0 / max(1.0, w * h)) ** 0.5
        w, h = w * scale, h * scale
    ow = max(256, min(2048, int(round(w / 32.0)) * 32))
    oh = max(256, min(2048, int(round(h / 32.0)) * 32))
    return ow, oh


def viggle_plan_frames(source_frames: int, requested_frames: int) -> int:
    """Frames Viggle will actually render.

    Tela shortens auto-length source video (frames=0) down to 17*n+5 and rounds
    an explicit request up to the next 17*n+5 bucket.  Observed on this machine:
    request 42 -> 56 output frames, request 124 -> 124, auto 124 -> 124.
    """
    src = max(0, int(source_frames or 0))
    req = max(0, int(requested_frames or 0))
    if req > 0:
        return 5 + ((max(0, req - 5) + 16) // 17) * 17
    if src > 0:
        return 5 + (max(0, src - 5) // 17) * 17
    return 0


def viggle_file_paths() -> Dict[str, Path]:
    md = Path(CFG["model_dir"])
    return {key: md / rel for key, rel in VIGGLE_FILES.items()}


def viggle_key_status(key: str) -> Dict[str, Any]:
    p = viggle_file_paths()[key]
    try:
        size = p.stat().st_size
    except OSError:
        size = 0
    downloading = Path(str(p) + ".aria2").exists()
    need = int(MIN_VIGGLE_BYTES.get(key, 1))
    return {
        "key": key, "label": VIGGLE_FILE_LABELS.get(key, key), "path": str(p),
        "name": p.name, "size": size, "min_bytes": need,
        "ok": size >= need and not downloading, "downloading": downloading,
    }


def viggle_missing_models() -> List[str]:
    return [st["path"] for st in (viggle_key_status(k) for k in VIGGLE_FILES) if not st["ok"]]


def viggle_health() -> Dict[str, Any]:
    v = CFG.get("viggle") or {}
    checks = [viggle_key_status(k) for k in VIGGLE_FILES]
    missing = [c["path"] for c in checks if not c["ok"]]
    return {
        "enabled": _as_bool(v.get("enabled"), True),
        "ready": len(missing) == 0,
        "missing": missing,
        "checks": checks,
        "downloading": any(c.get("downloading") for c in checks),
        "label": "Viggle Remake · Tela",
        "vram_budget": v.get("vram_budget", "8gb"),
        "size_mode": v.get("size_mode", "Megapixels"),
        "megapixels": float(v.get("megapixels", 0.5)),
        "guide_megapixels": float(v.get("guide_megapixels", 0.25)),
        "frames": int(v.get("frames", 0)),
    }


def relayvsr_health() -> Dict[str, Any]:
    r = CFG.get("relayvsr") or {}
    md = Path(CFG["model_dir"])
    checks = []
    for key, rel in RELAYVSR_FILES.items():
        p = md / rel
        try:
            size = p.stat().st_size
        except OSError:
            size = 0
        need = int(MIN_RELAYVSR_BYTES.get(key, 1))
        checks.append({"key": key, "path": str(p), "size": size, "min_bytes": need, "ok": size >= need})
    return {
        "enabled": _as_bool(r.get("enabled"), True),
        "ready": all(c["ok"] for c in checks),
        "label": "RelayVSR 2×",
        "scale": float(r.get("scale", 2.0)),
        "detail": float(r.get("detail", 1.0)),
        "interval": int(r.get("interval", 15)),
        "checks": checks,
    }


def health_payload() -> Dict[str, Any]:
    comfy_ok = False
    comfy_error = ""
    system: Dict[str, Any] = {}
    try:
        system = comfy_get("/system_stats", timeout=3.0)
        comfy_ok = True
    except Exception as exc:
        comfy_error = str(exc)
    devices = system.get("devices") or []
    gpu = devices[0] if devices else {}
    missing_fl = missing_models("t2v")
    missing_ref = missing_models("ref")
    viggle = viggle_health()
    mode_status = {
        "t2v": {"ready": len(missing_fl) == 0, "missing": missing_fl},
        "i2v": {"ready": len(missing_fl) == 0, "missing": missing_fl},
        "ref": {"ready": len(missing_ref) == 0, "missing": missing_ref},
        "replace": {"ready": len(missing_ref) == 0, "missing": missing_ref},
        "viggle": {"ready": bool(viggle["enabled"] and viggle["ready"]), "missing": viggle["missing"]},
    }
    missing = sorted(set(missing_fl + missing_ref))
    tela = tela_health()
    relayvsr = relayvsr_health()
    return {
        "ok": True,
        "comfy_ok": comfy_ok,
        "comfy_error": comfy_error,
        "comfy_url": CFG["comfy_url"],
        "models_ready": len(missing) == 0,
        "mode_status": mode_status,
        "missing_models": missing,
        "loras": list_loras(),
        "gpu": gpu,
        "system": {"os": system.get("system", {}), "version": system.get("system", {}).get("comfyui_version")},
        "modes": MODES,
        "presets": PRESETS,
        "samplers": SAMPLERS,
        "schedulers": SCHEDULERS,
        "auto_loras": {m: auto_lora_for_mode(m) for m in ("t2v", "i2v", "ref", "replace", "viggle")},
        "camera": {"presets": load_camera_library().get("count", 0),
                   "loras": camera_loras(), "default_lora": default_camera_lora()},
        "engines": ENGINES,
        "default_engine": CFG.get("default_engine", "auto"),
        "engine_status": {
            "quality": {"ready": len(missing) == 0},
            "tela": {"ready": tela["ready"], "mode_status": tela["mode_status"]},
            "viggle": {"ready": viggle["ready"], "downloading": viggle["downloading"]},
            "relayvsr": {"ready": relayvsr["ready"]},
        },
        "tela": tela,
        "viggle": viggle,
        "relayvsr": relayvsr,
        "prompt_templates": PROMPT_TEMPLATES,
        "time": now_ms(),
    }


def build_workflow(p: Dict[str, Any], job_id: str, image_names: List[str]) -> Dict[str, Any]:
    mode = p["mode"]
    prompt = p["prompt"]
    negative = p.get("negative") or "low quality, blurry, distorted, watermark, text, flicker"
    width = int(p["width"])
    height = int(p["height"])
    frames = snap_frames(int(p["frames"]))
    seed = int(p["seed"])
    steps = int(p["steps"])
    cfg = float(p["cfg"])
    sampler = p.get("sampler_name") or CFG["default_sampler"]
    scheduler = p.get("scheduler") or CFG["default_scheduler"]
    use_ref = mode in ("ref", "replace")
    model_name = CFG["model_ref2va"] if use_ref else CFG["model_fl2va"]
    # Some adapters (e.g. Character Swap v1.5) publish a tested recipe that
    # pairs the Ref2VA base with the 8-step FL2V turbo.  params["turbo_family"]
    # carries that choice from the catalog; otherwise it follows the mode.
    turbo_family = p.get("turbo_family") or ("ref2v" if use_ref else "fl2v")
    turbo_lora = CFG["lora_fl2v"] if turbo_family == "fl2v" else CFG["lora_ref2v"]
    if turbo_family == "none":
        turbo_lora = ""
    extra_lora = p.get("lora_name") or ""
    lora_strength = float(p.get("lora_strength", 1.0))

    g: Dict[str, Any] = {}
    g["1"] = {"class_type": "UnetLoaderGGUFAdvanced", "inputs": {
        "unet_name": model_name, "dequant_dtype": "target", "patch_dtype": "float16", "patch_on_device": True}}
    model_src: List[Any] = ["1", 0]
    # Turbo (step-distillation) adapter is always applied at full strength for
    # the chosen model family.  A user-picked style/character LoRA is chained
    # after it instead of replacing it (replacing it would silently turn an
    # 8-step run back into an under-sampled base-model run).
    if turbo_lora and turbo_lora != "none":
        g["2"] = {"class_type": "LoraLoaderModelOnly", "inputs": {
            "model": model_src, "lora_name": turbo_lora, "strength_model": 1.0}}
        model_src = ["2", 0]
    if extra_lora and extra_lora not in ("none", turbo_lora):
        g["21"] = {"class_type": "LoraLoaderModelOnly", "inputs": {
            "model": model_src, "lora_name": extra_lora, "strength_model": lora_strength}}
        model_src = ["21", 0]
    g["3"] = {"class_type": "CCTechClipProjLoader", "inputs": {
        "clip_name": CFG["clip_name"], "type": CFG.get("clip_type", "auto"),
        "projection": CFG["clip_projection"]}}
    g["4"] = {"class_type": "CCTechDualVAELoader", "inputs": {
        "video_vae_name": CFG["video_vae"], "audio_vae_name": CFG["audio_vae"]}}

    # Keep image node IDs in a high, dedicated range: 20/21 used to collide
    # with the optional extra-LoRA node ("21"), which silently overwrote the
    # LoRA adapter as soon as two reference images were supplied.
    img_node_ids: List[str] = []
    for i, name in enumerate(image_names):
        nid = str(40 + i)
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": name}}
        img_node_ids.append(nid)

    if use_ref:
        inputs: Dict[str, Any] = {
            "clip": ["3", 0], "vae": ["4", 0], "audio_vae": ["4", 1],
            "prompt": prompt, "width": width, "height": height, "length": frames,
            "ref_image_size": p.get("ref_image_size") or "match",
        }
        for i, nid in enumerate(img_node_ids[:9]):
            inputs[f"ref_images.ref_image_{i}"] = [nid, 0]
        g["6"] = {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": inputs}
    else:
        inputs = {
            "clip": ["3", 0], "vae": ["4", 0], "prompt": prompt,
            "width": width, "height": height, "length": frames,
        }
        if mode == "i2v" and img_node_ids:
            inputs["first_frame"] = [img_node_ids[0], 0]
        if mode == "i2v" and len(img_node_ids) > 1:
            inputs["last_frame"] = [img_node_ids[1], 0]
        g["6"] = {"class_type": "MiniMaxH3ImageToVideo", "inputs": inputs}

    g["7"] = {"class_type": "CLIPTextEncode", "inputs": {"clip": ["3", 0], "text": negative}}
    g["8"] = {"class_type": "KSamplerAdvanced", "inputs": {
        "model": model_src, "positive": ["6", 0], "negative": ["7", 0], "latent_image": ["6", 1],
        "add_noise": "enable", "noise_seed": seed, "steps": steps, "cfg": cfg,
        "sampler_name": sampler, "scheduler": scheduler,
        "start_at_step": 0, "end_at_step": 10000, "return_with_leftover_noise": "disable"}}
    g["9"] = {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["4", 0]}}
    g["10"] = {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["8", 0], "vae": ["4", 1]}}
    g["11"] = {"class_type": "CreateVideo", "inputs": {"images": ["9", 0], "audio": ["10", 0], "fps": 24}}
    g["12"] = {"class_type": "SaveVideo", "inputs": {
        "video": ["11", 0], "filename_prefix": f"h3/{job_id}", "format": "mp4", "codec": "h264"}}
    return g


def build_tela_workflow(p: Dict[str, Any], job_id: str, image_names: List[str]) -> Dict[str, Any]:
    """Tela v0.6.1 low-VRAM graph (Pika 6-step, explicit 8GB VRAM budget).

    The V2 sampler can create its own empty H3 AV latent from width/height/length,
    which keeps the graph small and avoids a separate EmptyMiniMaxH3LatentAV node.
    """
    mode = p["mode"]
    prompt = p["prompt"]
    width = int(p["width"])
    height = int(p["height"])
    frames = snap_frames(int(p["frames"]))
    seed = int(p["seed"])
    t = CFG.get("tela") or {}
    use_ref = mode in ("ref", "replace")
    family = tela_lora_family(mode)
    checkpoint = t["checkpoint_ref2va"] if use_ref else t["checkpoint_fl2va"]
    pika = t["lora_ref2va"] if use_ref else t["lora_fl2va"]
    steps = int(t.get("steps", 6))
    sampler = str(t.get("sampler", "pika_6"))
    scheduler = str(t.get("scheduler", "default"))

    g: Dict[str, Any] = {}
    g["1"] = {"class_type": "MieTelaH3Models", "inputs": {
        "checkpoint": checkpoint, "text_encoder": t["text_encoder"],
        "video_vae": t["video_vae"], "audio_vae": t["audio_vae"],
        "lora_stack": ["2", 0],
    }}
    # Pika FL2VA/Ref2VA is the primary 6-step accelerator.  Extra adapters are
    # appended in the same stack; for 人物替换, Character Swap v1.5 is always
    # present at the documented 0.4 strength.
    extra_loras: List[Dict[str, Any]] = []
    seen: set = set()

    def add_extra(name: str, strength: float) -> None:
        name = str(name or "").strip()
        if not name or name in ("none", "auto") or name == pika or name in seen:
            return
        seen.add(name)
        extra_loras.append({"lora": name, "strength": float(strength), "apply_mode": "auto"})

    if mode == "replace":
        add_extra("h3_character_swap_v1.5.safetensors",
                  float(t.get("pika_character_swap_strength", 0.4)))
    add_extra(p.get("lora_name") or "", float(p.get("lora_strength", 0.8)))
    g["2"] = {"class_type": "MieTelaAddLoRA", "inputs": {
        "lora": pika, "strength": float(t.get("pika_strength", 1.0)),
        "apply_mode": "auto", "extra_loras": json.dumps(extra_loras, ensure_ascii=False),
    }}

    # Settings chain: Runtime -> Window -> Preview -> sampler.options.
    g["3"] = {"class_type": "MieTelaRuntimeSettingsV2", "inputs": {
        "vram_budget": str(t.get("vram_budget", "8gb")),
        "attention_mode": str(t.get("attention_mode", "default")),
        "vae_tileshare": False,
        "residency_policy": str(t.get("residency_policy", "Automatic")),
        "preload_codecs": str(t.get("preload_codecs", "off")),
        "ram_budget": t.get("ram_budget", "auto"),
        "refiner_residency": "auto",
        "keep_comfy_models": False,
        "one_shot": str(t.get("one_shot", "on")),
    }}
    g["4"] = {"class_type": "MieTelaWindowSettings", "inputs": {
        "force_single_pass": False, "window_blend": "auto",
        "window_frames": 0, "window_overlap": 0, "warmup_steps": 0,
        "carry_frames": 0, "window_rope": "local", "options": ["3", 0],
    }}
    g["5"] = {"class_type": "MieTelaPreviewSettings", "inputs": {
        "live_preview": False, "preview_interval": 1, "preview_size": 256,
        "preview_frames": 1, "preview_fps": 12, "preview_decoder": "Latent2RGB",
        "options": ["4", 0],
    }}

    # Prompt is a forceInput in Tela's V3 sampler schema.
    g["9"] = {"class_type": "PrimitiveStringMultiline", "inputs": {"value": prompt}}
    sampler_inputs: Dict[str, Any] = {
        "model": ["1", 0], "prompt": ["9", 0],
        "seed": seed, "steps": steps, "sampler": sampler, "scheduler": scheduler,
        "denoise": 1.0, "options": ["5", 0],
        "video_shift": float(t.get("video_shift", 12.0)),
        "audio_shift": float(t.get("audio_shift", 3.0)),
        "width": width, "height": height, "length": frames,
    }
    for i, name in enumerate(image_names):
        nid = str(40 + i)
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": name}}

    if mode == "i2v" and image_names:
        ref_in: Dict[str, Any] = {"first_frame": ["40", 0]}
        if len(image_names) > 1:
            ref_in["last_frame"] = ["41", 0]
        g["15"] = {"class_type": "MieTelaFL2VAReferences", "inputs": ref_in}
        sampler_inputs["references"] = ["15", 0]
    elif use_ref and image_names:
        ref_in = {}
        for i, _ in enumerate(image_names[:9]):
            ref_in[f"reference_images.ref_image_{i}"] = [str(40 + i), 0]
        g["15"] = {"class_type": "MieTelaRef2VAReferences", "inputs": ref_in}
        sampler_inputs["references"] = ["15", 0]

    sampler_type = "MieTelaRef2VASamplerV2" if use_ref else "MieTelaFL2VASamplerV2"
    g["6"] = {"class_type": sampler_type, "inputs": sampler_inputs}
    g["7"] = {"class_type": "CreateVideo", "inputs": {
        "images": ["6", 2], "audio": ["6", 1], "fps": 24,
        "bit_depth": "auto", "color_space": "sRGB", "chroma_subsampling": "auto", "codec": "none",
    }}
    g["8"] = {"class_type": "SaveVideo", "inputs": {
        "video": ["7", 0], "filename_prefix": f"h3/{job_id}",
        "format": "mp4", "format.codec": "auto",
    }}
    return g


def build_viggle_workflow(p: Dict[str, Any], job_id: str, image_names: List[str],
                          video_name: str) -> Dict[str, Any]:
    """Tela Viggle Remake Swap graph: one source video + one character image.

    Viggle weights reuse Tela's 32B INT4 text encoder and 8GB runtime budget.
    ``reference_images.ref_image_0`` is the API-format autogrow slot used by
    the official ``Tela Viggle Remake Swap`` example.
    """
    v = CFG.get("viggle") or {}
    if not image_names:
        raise ValueError("视频换人需要 1 张角色参考图")
    prompt = str(p.get("prompt") or "").strip() or (
        "Replace the subject in the source video with the subject from Picture 1. "
        "Retain the original body motion, gestures, performance, camera movement, framing, timing, cuts, "
        "background, props and lighting. Match the reference subject's identity, face, hairstyle, hair color, "
        "skin tone, body build and clothing. Keep natural lip sync and the original audio performance."
    )
    size_mode = str(p.get("viggle_size_mode") or v.get("size_mode") or "Megapixels")
    if size_mode == "Original":
        size_mode = "Match Source"  # Tela's name for the original-size option
    megapixels = max(0.05, min(2.0, float(p.get("viggle_megapixels") or v.get("megapixels") or 0.5)))
    guide = max(0.0, min(2.0, float(p.get("viggle_guide_megapixels")
                                    if p.get("viggle_guide_megapixels") is not None
                                    else v.get("guide_megapixels", 0.25))))
    frames = max(0, int(p.get("viggle_frames") if p.get("viggle_frames") is not None
                        else v.get("frames", 0) or 0))
    seed = max(1, int(p.get("seed") or 42))  # Viggle: 0 randomizes; keep drafts reproducible
    g: Dict[str, Any] = {
        "1": {"class_type": "LoadVideo", "inputs": {"file": video_name}},
        "2": {"class_type": "MieTelaRuntimeSettingsV2", "inputs": {
            "vram_budget": str(v.get("vram_budget", "8gb")),
            "attention_mode": str(v.get("attention_mode", "default")),
            "vae_tileshare": False,
            "residency_policy": str(v.get("residency_policy", "Automatic")),
            "preload_codecs": str(v.get("preload_codecs", "off")),
            "ram_budget": v.get("ram_budget", "auto"),
            "refiner_residency": "auto",
            "keep_comfy_models": False,
            "one_shot": str(v.get("one_shot", "on")),
        }},
        "3": {"class_type": "MieTelaViggleOptions", "inputs": {
            "checkpoint": v.get("checkpoint") or r"MiniMax-H3\viggle_remake_swap_pruned_int8_convrot.safetensors",
            "text_encoder": v.get("text_encoder") or "tela-qwen3vl_32b_minimax_h3_int4.safetensors",
            "video_vae": v.get("video_vae") or "minimax_h3_video_vae_int8_convrot.safetensors",
            "audio_vae": v.get("audio_vae") or "minimax_h3_audio_vae_fp32.safetensors",
            "task_type": "swap",
            "pins": str(v.get("pins", "") or p.get("viggle_pins", "") or "").strip(),
            "knots": "",
            "keyframe_until": float(v.get("keyframe_until", 0.9)),
            "options": ["2", 0],
        }},
        "40": {"class_type": "LoadImage", "inputs": {"image": image_names[0]}},
        "4": {"class_type": "MieTelaViggleRemakeV2", "inputs": {
            "options": ["3", 0],
            "video": ["1", 0],
            "prompt": prompt,
            "size": "",
            "frames": frames,
            "seed": seed,
            "size_mode": size_mode,
            "megapixels": megapixels,
            "width": int(p.get("width") or 960),
            "height": int(p.get("height") or 544),
            "guide_megapixels": guide,
            "reference_images.ref_image_0": ["40", 0],
        }},
        "7": {"class_type": "SaveVideo", "inputs": {
            "video": ["4", 0],
            "filename_prefix": f"h3/viggle_{job_id}",
            "format": "mp4", "format.codec": "auto",
        }},
    }
    return g


def comfy_input_dir() -> Path:
    if CFG.get("comfy_input"):
        return Path(CFG["comfy_input"])
    return Path(CFG["comfy_output"]).resolve().parent / "input"


def build_relayvsr_workflow(input_video_name: str, job_id: str) -> Dict[str, Any]:
    """RelayVSR 2× post-processing graph for an existing video.

    ComfyUI encodes nested dynamic-combo values as dotted keys such as
    ``scale.value`` and ``family.detail.value`` (see comfy_api DynamicCombo).
    """
    r = CFG.get("relayvsr") or {}
    g: Dict[str, Any] = {
        "1": {"class_type": "LoadVideo", "inputs": {"file": input_video_name}},
        "2": {"class_type": "MieTelaRuntimeSettingsV2", "inputs": {
            "vram_budget": str(r.get("vram_budget", "8gb")),
            "attention_mode": "default",
            "vae_tileshare": False,
            "residency_policy": "Automatic",
            "preload_codecs": "off",
            "ram_budget": "auto",
            "refiner_residency": "auto",
            "keep_comfy_models": False,
            "one_shot": "on",
        }},
        "3": {"class_type": "MieTelaUpscalerOptionsV2", "inputs": {
            "upscaler": r.get("upscaler") or RELAYVSR_FILES["upscaler"],
            "decoder": r.get("decoder") or RELAYVSR_FILES["decoder"],
            "scale": "Custom", "scale.value": float(r.get("scale", 2.0)),
            "quant": "default",
            "seed": "default",
            "family": "RelayVSR",
            "family.detail": "Custom", "family.detail.value": float(r.get("detail", 1.0)),
            "family.interval": "Custom", "family.interval.value": int(r.get("interval", 15)),
            "options": ["2", 0],
        }},
        "4": {"class_type": "MieTelaVideoUpscalerV2", "inputs": {
            "options": ["3", 0], "video": ["1", 0],
        }},
        "5": {"class_type": "SaveVideo", "inputs": {
            "video": ["4", 0], "filename_prefix": f"h3/vsr_{job_id}",
            "format": "mp4", "format.codec": "auto",
        }},
    }
    return g


def find_video_output(outputs: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    found: List[Dict[str, Any]] = []

    def walk(x: Any) -> None:
        if isinstance(x, dict):
            fn = x.get("filename")
            if isinstance(fn, str) and fn.lower().endswith((".mp4", ".webm", ".mov", ".mkv")):
                found.append(x)
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    walk(outputs)
    # ComfyUI's history includes output entries for input assets (LoadVideo /
    # LoadImage, `type: "input"`). Never pick those up as generated results —
    # that silently returned the un-upscaled source video.
    found = [it for it in found if str(it.get("type") or "output").lower() != "input"]
    if not found:
        return None
    for ext in (".mp4", ".webm", ".mov", ".mkv"):
        for it in found:
            if str(it.get("type") or "output").lower() == "output" and str(it.get("filename", "")).lower().endswith(ext):
                return it
    for ext in (".mp4", ".webm", ".mov", ".mkv"):
        for it in found:
            if str(it.get("filename", "")).lower().endswith(ext):
                return it
    return found[0]


def download_comfy_output(item: Dict[str, Any], dest: Path) -> None:
    filename = item.get("filename", "")
    subfolder = item.get("subfolder", "")
    ftype = item.get("type", "output")
    q = urllib.parse.urlencode({"filename": filename, "subfolder": subfolder, "type": ftype})
    url = CFG["comfy_url"].rstrip("/") + "/view?" + q
    try:
        with urllib.request.urlopen(url, timeout=180) as resp:
            dest.write_bytes(resp.read())
        if dest.stat().st_size > 1024:
            return
    except Exception:
        pass
    src = Path(CFG["comfy_output"]) / subfolder / filename
    if not src.exists():
        raise RuntimeError(f"ComfyUI output not found: {src}")
    shutil.copy2(src, dest)


def update_job(job: Dict[str, Any], **kw: Any) -> None:
    with JOBS_LOCK:
        job.update(kw)
        job["updatedAt"] = now_ms()
        write_json(JOBS_DIR / f"{job['id']}.json", job)


def _engine_label(engine: str) -> str:
    return {"tela": "Tela 极速", "quality": "精修 GGUF", "viggle": "Tela Viggle 换人"}.get(engine, engine)


def run_job(job: Dict[str, Any], p: Dict[str, Any], upload_files: List[Path],
            video_file: Optional[Path] = None) -> None:
    job_id = job["id"]
    engine = p.get("engine") or "quality"
    engine_label = _engine_label(engine)
    try:
        update_job(job, status="running", stage="uploading", progress=8,
                   message=("正在把角色图和源视频送入 ComfyUI（Tela Viggle 换人）…"
                            if engine == "viggle" else f"正在把参考图送入 ComfyUI（{engine_label}）…"))
        image_names = []
        for f in upload_files:
            up = comfy_upload(f)
            name = up.get("name", f.name)
            sub = up.get("subfolder") or ""
            image_names.append(f"{sub}/{name}".strip("/") if sub else name)
        video_name = ""
        if engine == "viggle":
            if video_file is None or not video_file.exists():
                raise RuntimeError("缺少源视频文件")
            update_job(job, stage="uploading", progress=11, message="正在上传源视频到 ComfyUI（可能较慢）…")
            up = comfy_upload(video_file, name=f"h3_{job_id}_src{video_file.suffix.lower() or '.mp4'}")
            name = up.get("name", video_file.name)
            sub = up.get("subfolder") or ""
            video_name = f"{sub}/{name}".strip("/") if sub else name
        update_job(job, stage="building", progress=15, message=f"正在组装 {engine_label} 工作流…")
        if engine == "tela":
            graph = build_tela_workflow(p, job_id, image_names)
        elif engine == "viggle":
            graph = build_viggle_workflow(p, job_id, image_names, video_name)
        else:
            graph = build_workflow(p, job_id, image_names)
        # Save graph for debugging / reproducibility
        write_json(JOBS_DIR / f"{job_id}.workflow.json", graph)
        try:
            res = comfy_post("/prompt", {"prompt": graph, "client_id": CLIENT_ID}, timeout=60)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"ComfyUI 拒绝了工作流 ({exc.code}): {detail[:1500]}")
        prompt_id = res.get("prompt_id")
        if not prompt_id:
            raise RuntimeError(f"ComfyUI 未返回 prompt_id: {res}")
        update_job(job, prompt_id=prompt_id, stage="queued", progress=20, message="已进入 ComfyUI 队列，等待显存…")

        start = time.time()
        last_progress = 20
        output_item = None
        while True:
            if time.time() - start > 3 * 3600:
                raise RuntimeError("生成超时（3 小时）")
            hist = comfy_get(f"/history/{urllib.parse.quote(prompt_id)}", timeout=10.0)
            entry = hist.get(prompt_id) if isinstance(hist, dict) else None
            if entry:
                status = entry.get("status") or {}
                if status.get("status_str") == "error":
                    msgs = status.get("messages") or []
                    raise RuntimeError("ComfyUI 执行失败: " + json.dumps(msgs, ensure_ascii=False)[:2000])
                outputs = entry.get("outputs") or {}
                output_item = find_video_output(outputs)
                if output_item:
                    break
                if status.get("completed"):
                    raise RuntimeError("ComfyUI 已完成但没有找到视频输出")
            # progress heuristic from queue state
            try:
                q = comfy_get("/queue", timeout=5.0)
                running = [x for x in (q.get("queue_running") or []) if isinstance(x, list) and prompt_id in x]
                pending = [x for x in (q.get("queue_pending") or []) if isinstance(x, list) and prompt_id in x]
                if running:
                    elapsed = time.time() - start
                    est = float(p.get("estimate_seconds") or 240.0)
                    prog = min(88, max(last_progress + 1, 28 + int(58 * min(1.0, elapsed / est))))
                    last_progress = prog
                    update_job(job, stage="sampling", progress=prog,
                               message=f"{engine_label} · GPU 采样中… 已用时 {int(elapsed)} 秒")
                elif pending:
                    update_job(job, stage="queued", progress=max(last_progress, 22), message="队列中，前面还有任务…")
            except Exception:
                pass
            time.sleep(3.0)

        update_job(job, stage="downloading", progress=92, message="正在取回视频并整理草稿…")
        draft_id = "d_" + time.strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
        draft_dir = DRAFTS_DIR / draft_id
        draft_dir.mkdir(parents=True, exist_ok=True)
        ext = Path(str(output_item.get("filename", "video.mp4"))).suffix or ".mp4"
        video_path = draft_dir / ("video" + ext)
        download_comfy_output(output_item, video_path)
        probed = probe_video(video_path) if engine == "viggle" else {}
        if engine == "viggle":
            out_w = int(probed.get("width") or p.get("width") or 960)
            out_h = int(probed.get("height") or p.get("height") or 544)
            out_frames = int(probed.get("frames") or p.get("frames") or 0)
            out_duration = round(float(probed.get("duration") or p.get("duration") or 0.0), 2)
        else:
            out_w, out_h = int(p["width"]), int(p["height"])
            out_frames = snap_frames(int(p["frames"]))
            out_duration = round(out_frames / 24.0, 2)
        draft = {
            "id": draft_id,
            "jobId": job_id,
            "engine": engine,
            "engine_label": engine_label,
            "title": p.get("title") or (p.get("idea") or p.get("prompt", "")[:30])[:36] or "H3 草稿",
            "mode": p["mode"],
            "idea": p.get("idea", ""),
            "prompt": p["prompt"],
            "negative": p.get("negative", ""),
            "width": out_w, "height": out_h, "frames": out_frames,
            "duration": out_duration,
            "seed": int(p["seed"]), "steps": int(p["steps"]), "cfg": float(p["cfg"]),
            "sampler_name": p.get("sampler_name") or CFG["default_sampler"],
            "scheduler": p.get("scheduler") or CFG["default_scheduler"],
            "lora_name": ("" if engine == "viggle" else
                          ((p.get("tela_runtime") or {}).get("pika_lora") if engine == "tela"
                           else (CFG["lora_fl2v"] if p.get("turbo_family") == "fl2v" else CFG["lora_ref2v"]))),
            "turbo_family": ("pika" if engine == "tela"
                             else (p.get("turbo_family") or ("ref2v" if p["mode"] in ("ref", "replace") else "fl2v"))),
            "extra_lora": p.get("lora_name") or "",
            "extra_lora_label": p.get("lora_label") or "",
            "auto_lora": bool(p.get("auto_lora")),
            "lora_strength": float(p.get("lora_strength", 1.0)),
            "ref_image_size": p.get("ref_image_size") or "match",
            "uncensored": bool(p.get("uncensored", True)),
            "camera_apply": bool(p.get("camera_apply")),
            "camera_preset": p.get("camera_preset") or "",
            "camera_title": p.get("camera_title") or "",
            "camera_motion": p.get("camera_motion") or "",
            "prompt_template": p.get("prompt_template") or "standard",
            "engine_reason": p.get("engine_reason") or "",
            "tela": dict(p.get("tela_runtime") or {}) if engine == "tela" else {},
            "videoPath": str(video_path),
            "fileName": video_path.name,
            "size": video_path.stat().st_size,
            "video_info": probed,
            "sourceVideoName": p.get("sourceVideoName") or "",
            "viggle": p.get("viggle") or {},
            "createdAt": now_ms(),
            "sourceImages": p.get("sourceImageNames") or [],
            "comfyPromptId": prompt_id,
            "status": "ready",
        }
        write_json(DRAFTS_DIR / f"{draft_id}.json", draft)
        update_job(job, status="done", stage="done", progress=100, draftId=draft_id,
                   message=f"{engine_label} 生成完成，已放入草稿箱，可导入工作台超分/补帧",
                   videoPath=str(video_path))
    except Exception as exc:
        traceback.print_exc()
        update_job(job, status="error", stage="error", error=str(exc), message="生成失败: " + str(exc))


def run_upscale_job(job: Dict[str, Any], draft: Dict[str, Any]) -> None:
    job_id = job["id"]
    r = CFG.get("relayvsr") or {}
    input_copy: Optional[Path] = None
    try:
        src = Path(draft["videoPath"])
        if not src.exists():
            raise RuntimeError("原草稿视频不存在，无法超分")
        update_job(job, status="running", stage="copying", progress=6,
                   message="正在把原片送入 ComfyUI 输入目录…")
        in_dir = comfy_input_dir()
        in_dir.mkdir(parents=True, exist_ok=True)
        input_copy = in_dir / f"h3_vsr_{job_id}_{uuid.uuid4().hex[:6]}{src.suffix or '.mp4'}"
        shutil.copy2(src, input_copy)
        update_job(job, stage="building", progress=12, message="正在组装 RelayVSR 2× 超分工作流…")
        graph = build_relayvsr_workflow(input_copy.name, job_id)
        write_json(JOBS_DIR / f"{job_id}.workflow.json", graph)
        try:
            res = comfy_post("/prompt", {"prompt": graph, "client_id": CLIENT_ID}, timeout=60)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"ComfyUI 拒绝了 RelayVSR 工作流 ({exc.code}): {detail[:1500]}")
        prompt_id = res.get("prompt_id")
        if not prompt_id:
            raise RuntimeError(f"ComfyUI 未返回 prompt_id: {res}")
        update_job(job, prompt_id=prompt_id, stage="queued", progress=16,
                   message="已进入 ComfyUI 队列，等待 RelayVSR 超分…")
        start = time.time()
        last_progress = 16
        output_item = None
        while True:
            if time.time() - start > 3 * 3600:
                raise RuntimeError("RelayVSR 超分超时（3 小时）")
            hist = comfy_get(f"/history/{urllib.parse.quote(prompt_id)}", timeout=10.0)
            entry = hist.get(prompt_id) if isinstance(hist, dict) else None
            if entry:
                status = entry.get("status") or {}
                if status.get("status_str") == "error":
                    msgs = status.get("messages") or []
                    raise RuntimeError("ComfyUI 执行失败: " + json.dumps(msgs, ensure_ascii=False)[:2000])
                outputs = entry.get("outputs") or {}
                output_item = find_video_output(outputs)
                if output_item:
                    break
                if status.get("completed"):
                    raise RuntimeError("ComfyUI 已完成但没有找到超分视频输出")
            try:
                q = comfy_get("/queue", timeout=5.0)
                running = [x for x in (q.get("queue_running") or []) if isinstance(x, list) and prompt_id in x]
                pending = [x for x in (q.get("queue_pending") or []) if isinstance(x, list) and prompt_id in x]
                if running:
                    elapsed = time.time() - start
                    prog = min(90, max(last_progress + 1, 28 + int(62 * min(1.0, elapsed / 180.0))))
                    last_progress = prog
                    update_job(job, stage="upscaling", progress=prog,
                               message=f"RelayVSR 2× 超分中… 已用时 {int(elapsed)} 秒")
                elif pending:
                    update_job(job, stage="queued", progress=max(last_progress, 18),
                               message="RelayVSR 排队中，前面还有任务…")
            except Exception:
                pass
            time.sleep(3.0)
        update_job(job, stage="downloading", progress=93, message="正在取回 2× 超分视频并生成新草稿…")
        new_id = "d_" + time.strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
        new_dir = DRAFTS_DIR / new_id
        new_dir.mkdir(parents=True, exist_ok=True)
        ext = Path(str(output_item.get("filename", "video.mp4"))).suffix or ".mp4"
        dest = new_dir / ("video" + ext)
        download_comfy_output(output_item, dest)
        scale = float(r.get("scale", 2.0))
        try:
            src_w, src_h = int(draft.get("width") or 0), int(draft.get("height") or 0)
        except Exception:
            src_w, src_h = 0, 0
        out_meta = output_item.get("metadata") if isinstance(output_item, dict) else None
        if not isinstance(out_meta, dict):
            out_meta = {}
        try:
            out_w = int(out_meta.get("width") or 0)
            out_h = int(out_meta.get("height") or 0)
        except Exception:
            out_w, out_h = 0, 0
        if not out_w:
            out_w = int(round(src_w * scale)) if src_w else src_w
        if not out_h:
            out_h = int(round(src_h * scale)) if src_h else src_h
        new_draft = dict(draft)
        base_title = str(draft.get("title") or "H3 草稿").split(" · RelayVSR")[0]
        new_draft.update({
            "id": new_id,
            "jobId": job_id,
            "engine": "relayvsr",
            "engine_label": "RelayVSR 2× 超分",
            "title": f"{base_title} · RelayVSR 2×",
            "parentDraftId": draft.get("id") or "",
            "upscaledFrom": draft.get("id") or "",
            "width": out_w,
            "height": out_h,
            "engine_reason": "草稿后处理：RelayVSR 2× 超分（保留原草稿，可继续导入工作台补帧/超分）",
            "tela": {},
            "lora_name": "",
            "turbo_family": "relayvsr",
            "extra_lora": "",
            "extra_lora_label": "",
            "auto_lora": False,
            "camera_apply": False,
            "camera_preset": "", "camera_title": "", "camera_motion": "",
            "postprocess": {
                "type": "relayvsr", "scale": scale,
                "detail": float(r.get("detail", 1.0)),
                "interval": int(r.get("interval", 15)),
                "sourceWidth": src_w, "sourceHeight": src_h,
            },
            "videoPath": str(dest),
            "fileName": dest.name,
            "size": dest.stat().st_size,
            "createdAt": now_ms(),
            "comfyPromptId": prompt_id,
            "status": "ready",
        })
        write_json(DRAFTS_DIR / f"{new_id}.json", new_draft)
        update_job(job, status="done", stage="done", progress=100, draftId=new_id,
                   message="RelayVSR 2× 超分完成，已生成新草稿，可导入工作台继续补帧/超分",
                   videoPath=str(dest))
    except Exception as exc:
        traceback.print_exc()
        update_job(job, status="error", stage="error", error=str(exc), message="RelayVSR 超分失败: " + str(exc))
    finally:
        if input_copy:
            try:
                input_copy.unlink(missing_ok=True)
            except Exception:
                pass


def submit_upscale(draft: Dict[str, Any]) -> Dict[str, Any]:
    st = relayvsr_health()
    if not st["enabled"]:
        raise ValueError("RelayVSR 超分已在 config.json 中停用")
    if not st["ready"]:
        raise ValueError("RelayVSR 超分模型尚未就绪，缺少: " + ", ".join(
            Path(c["path"]).name for c in st["checks"] if not c["ok"]))
    if not Path(draft.get("videoPath", "")).exists():
        raise ValueError("该草稿的视频文件不存在")
    job_id = "j_" + time.strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:4]
    now = now_ms()
    job: Dict[str, Any] = {
        "id": job_id, "kind": "upscale", "type": "upscale", "engine": "relayvsr",
        "mode": "upscale", "title": f"{draft.get('title') or 'H3 草稿'} · RelayVSR 2×",
        "sourceDraftId": draft.get("id") or "", "draftId": None,
        "status": "queued", "stage": "queued", "progress": 2,
        "message": "已排队 RelayVSR 2× 超分…", "createdAt": now, "updatedAt": now,
    }
    with JOBS_LOCK:
        JOBS[job_id] = job
        write_json(JOBS_DIR / f"{job_id}.json", job)
    threading.Thread(target=run_upscale_job, args=(job, dict(draft)), daemon=True).start()
    return dict(job)


def get_draft(draft_id: str) -> Optional[Dict[str, Any]]:
    if not re.fullmatch(r"[A-Za-z0-9_\-]+", draft_id or ""):
        return None
    return read_json(DRAFTS_DIR / f"{draft_id}.json")


def list_drafts() -> List[Dict[str, Any]]:
    out = []
    for p in DRAFTS_DIR.glob("d_*.json"):
        d = read_json(p)
        if d and Path(d.get("videoPath", "")).exists():
            out.append(d)
    out.sort(key=lambda x: x.get("createdAt", 0), reverse=True)
    return out


_EMPTY_INTENT_RE = re.compile(r"User intent \(Chinese\):\s*\.?\s*$", re.I)


def prompt_has_real_content(prompt: str) -> bool:
    """Reject the old empty-idea boilerplate (`User intent (Chinese): .`)."""
    p = (prompt or "").strip()
    if not p or _EMPTY_INTENT_RE.search(p):
        return False
    return bool(re.search(r"[A-Za-z0-9\u3400-\u9fff]", p))


def llm_polish(prompt: str, idea: str, mode: str) -> Optional[str]:
    llm = CFG.get("llm") or {}
    endpoint = (llm.get("endpoint") or "").strip()
    if not llm.get("enabled") or not endpoint:
        return None
    url = endpoint.rstrip("/")
    if not url.endswith("/chat/completions"):
        url += "/chat/completions"
    sys = ("You are a cinematic prompt director for MiniMax H3 video generation. "
           "Rewrite the draft into one vivid, concrete English prompt. Keep <Picture N> tags and the user's intent. "
           "Include subject, action, camera, lighting, style, and sound. Output only the prompt.")
    body = {"model": llm.get("model") or "default", "temperature": 0.7,
            "messages": [{"role": "system", "content": sys},
                         {"role": "user", "content": f"Mode: {mode}\nUser idea: {idea}\nDraft: {prompt}"}]}
    headers = {"Authorization": "Bearer " + (llm.get("api_key") or "local")}
    try:
        res = http_json(url, data=body, timeout=90, headers=headers)
        text = res["choices"][0]["message"]["content"].strip()
        return text[:6000] if text else None
    except Exception:
        return None


class Handler(BaseHTTPRequestHandler):
    server_version = "H3Studio/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        pass

    def _send(self, code: int, body: bytes, ctype: str = "application/json; charset=utf-8",
              extra: Optional[Dict[str, str]] = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except Exception:
            pass

    def _json(self, data: Any, code: int = 200) -> None:
        self._send(code, json.dumps(data, ensure_ascii=False).encode("utf-8"))

    def _error(self, msg: str, code: int = 400) -> None:
        self._json({"ok": False, "error": msg}, code)

    def _body(self, limit_mb: Optional[int] = None) -> bytes:
        try:
            n = int(self.headers.get("Content-Length", "0"))
        except Exception:
            n = 0
        limit = (limit_mb or CFG.get("max_upload_mb", 50)) * 1024 * 1024
        if n > limit:
            raise ValueError(f"请求体过大（上限 {limit // (1024*1024)} MB）")
        return self.rfile.read(n) if n else b""

    def _json_body(self) -> Dict[str, Any]:
        raw = self._body()
        return json.loads(raw.decode("utf-8") or "{}") if raw else {}

    def do_OPTIONS(self) -> None:
        self._send(204, b"", "text/plain", {"Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
                                            "Access-Control-Allow-Headers": "Content-Type"})

    def _send_file_path(self, p: Path, ctype: str) -> None:
        """Stream a local file, including HTTP Range support for <video> seeking."""
        size = p.stat().st_size
        rng = self.headers.get("Range")
        start, end, status = 0, max(0, size - 1), 200
        if rng and rng.startswith("bytes="):
            try:
                a, b = rng[6:].split("-", 1)
                if a == "":
                    length = int(b)
                    start, end = max(0, size - length), size - 1
                else:
                    start = int(a)
                    end = int(b) if b else size - 1
                end = min(end, size - 1)
                if start < 0 or start > end or start >= size:
                    raise ValueError("bad range")
                status = 206
            except Exception:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
        length = max(0, end - start + 1)
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        with p.open("rb") as fh:
            if start:
                fh.seek(start)
            left = length
            try:
                while left > 0:
                    chunk = fh.read(min(1024 * 1024, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                # Browsers routinely close a <video> stream when seeking or
                # leaving the page; this is not a generation/server error.
                return

    def do_GET(self) -> None:
        u = urllib.parse.urlparse(self.path)
        path = u.path
        if path in ("/", "/index.html"):
            return self._serve_static("index.html", "text/html; charset=utf-8")
        if path == "/app.js":
            return self._serve_static("app.js", "application/javascript; charset=utf-8")
        if path == "/style.css":
            return self._serve_static("style.css", "text/css; charset=utf-8")
        if path == "/api/health":
            return self._json(health_payload())
        if path == "/api/camera-presets":
            lib = load_camera_library()
            return self._json({
                "ok": True,
                "version": lib.get("version", 1),
                "trigger": lib.get("trigger", "camera motion"),
                "loraStrengthRange": lib.get("loraStrengthRange", [0.8, 1.0]),
                "count": lib.get("count", len(lib.get("presets", []))),
                "categories": lib.get("categories", []),
                "presets": lib.get("presets", []),
                "loras": camera_loras(),
                "defaultLora": default_camera_lora(),
            })
        if path == "/api/config":
            return self._json({"ok": True, "config": {k: v for k, v in CFG.items() if k != "llm"},
                               "modes": MODES, "presets": PRESETS, "samplers": SAMPLERS,
                               "schedulers": SCHEDULERS, "loras": list_loras()})
        if path == "/api/jobs":
            with JOBS_LOCK:
                jobs = sorted(JOBS.values(), key=lambda x: x.get("createdAt", 0), reverse=True)
            return self._json({"ok": True, "jobs": jobs[:60]})
        if path.startswith("/api/jobs/"):
            jid = path.split("/", 3)[3]
            with JOBS_LOCK:
                job = JOBS.get(jid)
            if not job:
                job = read_json(JOBS_DIR / f"{jid}.json")
            return self._json({"ok": True, "job": job}) if job else self._error("任务不存在", 404)
        if path == "/api/drafts":
            return self._json({"ok": True, "drafts": list_drafts()})
        if path.startswith("/api/drafts/"):
            rest = path[len("/api/drafts/"):]
            if rest.endswith("/video"):
                did = rest[:-6]
                d = get_draft(did)
                if not d:
                    return self._error("草稿不存在", 404)
                vp = Path(d["videoPath"])
                if not vp.exists():
                    return self._error("视频文件不存在", 404)
                ctype = mimetypes.guess_type(vp.name)[0] or "video/mp4"
                return self._send_file_path(vp, ctype)
            d = get_draft(rest)
            return self._json({"ok": True, "draft": d}) if d else self._error("草稿不存在", 404)
        if path.startswith("/api/uploads/"):
            name = Path(urllib.parse.unquote(path[len("/api/uploads/"):])).name
            p = UPLOADS_DIR / name
            if p.exists() and p.is_file():
                ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
                return self._send_file_path(p, ctype)
            return self._error("文件不存在", 404)
        return self._error("not found", 404)

    def _serve_static(self, name: str, ctype: str) -> None:
        p = STATIC_DIR / name
        if not p.exists():
            return self._error("static file missing", 404)
        self._send(200, p.read_bytes(), ctype)

    def do_DELETE(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if path.startswith("/api/drafts/"):
            did = path[len("/api/drafts/"):]
            d = get_draft(did)
            if not d:
                return self._error("草稿不存在", 404)
            try:
                vp = Path(d["videoPath"])
                if vp.exists():
                    vp.unlink()
                parent = vp.parent
                if parent.exists() and parent.parent == DRAFTS_DIR:
                    shutil.rmtree(parent, ignore_errors=True)
                (DRAFTS_DIR / f"{did}.json").unlink(missing_ok=True)
            except Exception as exc:
                return self._error(str(exc), 500)
            return self._json({"ok": True})
        if path.startswith("/api/uploads/"):
            uid = path[len("/api/uploads/"):]
            p = UPLOADS_DIR / uid
            if p.exists() and p.is_file():
                p.unlink(missing_ok=True)
                return self._json({"ok": True})
            return self._error("文件不存在", 404)
        return self._error("not found", 404)

    def do_POST(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        try:
            if path == "/api/upload":
                return self._handle_upload()
            if path == "/api/upload-video":
                return self._handle_upload_video()
            if path == "/api/prompt/enhance":
                return self._handle_enhance()
            if path == "/api/generate":
                return self._handle_generate()
            if path.startswith("/api/drafts/") and path.endswith("/upscale"):
                rest = path[len("/api/drafts/"):]
                did = rest[:-len("/upscale")].strip("/")
                draft = get_draft(did)
                if not draft:
                    return self._error("草稿不存在", 404)
                job = submit_upscale(draft)
                return self._json({"ok": True, "job": job}, 202)
            if path == "/api/cancel":
                body = self._json_body()
                jid = body.get("jobId")
                with JOBS_LOCK:
                    job = JOBS.get(jid)
                if job and job.get("status") in ("queued", "running"):
                    if job.get("prompt_id"):
                        try:
                            comfy_post("/queue", {"delete": [job["prompt_id"]]})
                        except Exception:
                            pass
                    update_job(job, status="cancelled", stage="cancelled", message="已取消")
                return self._json({"ok": True})
            return self._error("not found", 404)
        except ValueError as exc:
            return self._error(str(exc), 400)
        except Exception as exc:
            traceback.print_exc()
            return self._error(str(exc), 500)

    def _handle_upload(self) -> None:
        ctype = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in ctype:
            return self._error("需要 multipart/form-data", 400)
        raw = self._body()
        msg = BytesParser(policy=email_default_policy).parsebytes(
            b"Content-Type: " + ctype.encode("latin-1") + b"\r\nMIME-Version: 1.0\r\n\r\n" + raw)
        part = None
        if msg.is_multipart():
            for it in msg.iter_parts():
                if it.get_content_disposition() == "form-data":
                    part = it
                    break
        if part is None:
            return self._error("没有收到文件", 400)
        filename = part.get_filename() or ("image_" + uuid.uuid4().hex[:8] + ".png")
        filename = Path(filename).name
        ext = Path(filename).suffix.lower()
        if ext not in (".png", ".jpg", ".jpeg", ".webp", ".bmp"):
            return self._error("只支持 PNG/JPG/WEBP/BMP 图片", 400)
        data = part.get_payload(decode=True) or b""
        if len(data) < 32:
            return self._error("图片为空", 400)
        uid = "u_" + uuid.uuid4().hex[:12]
        safe = re.sub(r"[^A-Za-z0-9_.\-]+", "_", filename)[:80]
        dest = UPLOADS_DIR / f"{uid}_{safe}"
        dest.write_bytes(data)
        return self._json({"ok": True, "upload": {"id": uid, "name": filename, "fileName": dest.name,
                                                   "path": str(dest), "size": len(data),
                                                   "url": f"/api/uploads/{dest.name}"}})

    def _handle_upload_video(self) -> None:
        """Receive one source clip for Viggle video character replacement."""
        ctype = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in ctype:
            return self._error("需要 multipart/form-data", 400)
        raw = self._body(limit_mb=int(CFG.get("max_video_upload_mb", 400)))
        msg = BytesParser(policy=email_default_policy).parsebytes(
            b"Content-Type: " + ctype.encode("latin-1") + b"\r\nMIME-Version: 1.0\r\n\r\n" + raw)
        part = None
        if msg.is_multipart():
            for it in msg.iter_parts():
                if it.get_content_disposition() == "form-data":
                    part = it
                    break
        if part is None:
            return self._error("没有收到视频文件", 400)
        filename = Path(part.get_filename() or ("source_" + uuid.uuid4().hex[:8] + ".mp4")).name
        ext = Path(filename).suffix.lower()
        if ext not in (".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"):
            return self._error("只支持 MP4/MOV/MKV/WEBM/M4V/AVI 视频", 400)
        data = part.get_payload(decode=True) or b""
        if len(data) < 256:
            return self._error("视频为空或文件过小", 400)
        uid = "v_" + uuid.uuid4().hex[:12]
        safe = re.sub(r"[^A-Za-z0-9_.\-]+", "_", filename)[:80]
        dest = UPLOADS_DIR / f"{uid}_{safe}"
        dest.write_bytes(data)
        try:
            info = probe_video(dest)
        except Exception as exc:
            try:
                dest.unlink()
            except Exception:
                pass
            return self._error(f"ffprobe 未能读取该视频：{exc}", 400)
        if not info.get("width") or not info.get("height"):
            return self._error("该文件没有可用的视频轨道", 400)
        note = ""
        if float(info.get("duration") or 0) > 60:
            note = "超过 60 秒，16GB 内存机器建议先切成 10–30 秒片段再换人"
        return self._json({"ok": True, "note": note, "upload": {
            "id": uid, "kind": "video", "name": filename, "fileName": dest.name,
            "path": str(dest), "size": len(data), "url": f"/api/uploads/{dest.name}",
            "video": info,
        }})

    def _resolve_video_id(self, vid: str) -> Path:
        if not re.fullmatch(r"v_[A-Za-z0-9]+", str(vid or "")):
            raise ValueError("无效的视频 id，请重新上传源视频")
        hits = [p for p in UPLOADS_DIR.glob(f"{vid}_*") if p.is_file()]
        if not hits:
            raise ValueError("源视频不存在或已被清理，请重新上传")
        return hits[0]

    def _handle_enhance(self) -> None:
        body = self._json_body()
        idea = (body.get("idea") or "").strip()
        mode = body.get("mode") or "t2v"
        duration = float(body.get("duration") or 5.0)
        if mode not in ("t2v", "i2v", "ref", "replace", "viggle"):
            raise ValueError("mode 必须是 t2v / i2v / ref / replace / viggle")
        if not idea and mode not in ("ref", "replace"):
            raise ValueError("没有收到想法：请先在「你想生成什么？」里写清角色、场景、动作和对白，再生成提示词")
        prompt_template = normalize_prompt_template(body.get("prompt_template") or "standard")
        if prompt_template not in PROMPT_TEMPLATE_IDS:
            raise ValueError("prompt_template 必须是 " + " / ".join(PROMPT_TEMPLATE_IDS))
        width = int(body.get("width") or CFG["default_width"])
        height = int(body.get("height") or CFG["default_height"])
        uncensored = bool(body.get("uncensored", True))
        ref_count = int(body.get("refCount") or 0)
        lora_name = body.get("lora_name") or ""
        camera = resolve_camera_request(body)
        if camera["apply"]:
            if mode in ("ref", "replace", "viggle"):
                raise ValueError("运镜 LoRA 仅支持文生视频 / 图生视频；当前模式请先关闭运镜")
            cam_requested = str(body.get("camera_lora") or "")
            if not cam_requested and is_camera_lora(lora_name):
                cam_requested = lora_name
            lora_name = resolve_camera_lora(cam_requested)
        elif lora_name in ("", "auto"):
            lora_name = auto_lora_for_mode(mode)
        meta = lora_meta(lora_name) if lora_name and lora_name != "none" else {}
        res = enhance(idea, mode=mode, duration=duration, uncensored=uncensored, ref_count=ref_count,
                      trigger=meta.get("trigger", ""), lora_label=meta.get("label", ""),
                      camera_title=camera["title"], camera_motion=camera["motion"],
                      prompt_template=prompt_template, width=width, height=height)
        res.setdefault("camera", {"applied": False, "title": "", "motion": ""})
        if meta and not camera["apply"]:
            res["lora_name"] = lora_name
            res["notes"] += f" 当前 LoRA：{meta.get('label', lora_name)}；建议强度 {meta.get('strength', 0.8)}。"
        if body.get("useLLM"):
            if camera["apply"] or mode == "viggle":
                res["notes"] += " 运镜/视频换人模式下保留结构化模板，未用 LLM 改写。"
            else:
                polished = llm_polish(res["prompt"], idea, mode)
                if polished:
                    polished = apply_lora_trigger(polished, meta.get("trigger", ""))
                    res["prompt"] = polished
                    res["notes"] += " 已由本地 LLM 润色。"
        res["ok"] = True
        return self._json(res)

    def _resolve_upload_ids(self, ids: List[str]) -> List[Path]:
        out = []
        for uid in ids or []:
            if not re.fullmatch(r"u_[A-Za-z0-9]+", str(uid)):
                raise ValueError("无效的图片 id")
            hits = list(UPLOADS_DIR.glob(f"{uid}_*"))
            if not hits:
                raise ValueError(f"图片不存在: {uid}")
            out.append(hits[0])
        return out

    def _handle_generate(self) -> None:
        body = self._json_body()
        mode = body.get("mode") or "t2v"
        if mode not in ("t2v", "i2v", "ref", "replace", "viggle"):
            raise ValueError("mode 必须是 t2v / i2v / ref / replace / viggle")
        is_viggle = mode == "viggle"
        prompt_template = normalize_prompt_template(
            body.get("prompt_template") or ("viggle_swap" if is_viggle else "standard"))
        if prompt_template not in PROMPT_TEMPLATE_IDS:
            raise ValueError("prompt_template 必须是 " + " / ".join(PROMPT_TEMPLATE_IDS))
        requested_engine = str(body.get("engine") or CFG.get("default_engine") or "auto").strip().lower()
        if requested_engine not in ("auto", "tela", "quality"):
            raise ValueError("engine 必须是 auto / tela / quality")
        camera = resolve_camera_request(body)
        if camera["apply"] and mode in ("ref", "replace", "viggle"):
            raise ValueError("运镜 LoRA 仅支持文生视频 / 图生视频；当前模式请先关闭运镜")
        idea = (body.get("idea") or "").strip()
        prompt = (body.get("prompt") or "").strip()
        negative = (body.get("negative") or "").strip()
        prompt_source = str(body.get("prompt_source") or body.get("promptSource") or "").strip().lower()
        negative_source = str(body.get("negative_source") or body.get("negativeSource") or "").strip().lower()
        original_prompt = prompt
        # `auto` means the box holds an untouched result of "AI 写提示词".
        # Treat idea + current settings as the source of truth so an old
        # auto-filled prompt can never silently override a newly typed idea.
        if prompt_source == "auto" or (prompt and not prompt_has_real_content(prompt)):
            prompt = ""
        if negative_source == "auto":
            negative = ""
        if not prompt and not idea and mode not in ("ref", "replace"):
            raise ValueError(
                "没有收到剧情想法，已停止提交。" + (
                    "刚才编辑框里的是通用占位提示词（User intent 为空），不是你的剧情；"
                    if original_prompt and not prompt_has_real_content(original_prompt) else ""
                ) +
                "请先在「你想生成什么？」里写清角色、场景、动作和对白，再点「开始生成」。"
            )
        used_manual_prompt = bool(prompt)
        image_ids = [str(x) for x in (body.get("imageIds") or [])]
        video_id = str(body.get("videoId") or "").strip()
        video_file: Optional[Path] = None
        video_info: Dict[str, Any] = {}
        if is_viggle:
            if len(image_ids) != 1:
                raise ValueError("视频换人需要恰好 1 张角色参考图")
            if not video_id:
                raise ValueError("视频换人需要先上传 1 段源视频")
            video_file = self._resolve_video_id(video_id)
            video_info = probe_video(video_file)
            if not video_info.get("width") or not video_info.get("height"):
                raise ValueError("源视频没有可用的视频轨道")
        else:
            if mode in ("i2v", "ref", "replace") and not image_ids:
                raise ValueError("该模式至少需要上传 1 张图片")
            if mode == "replace" and len(image_ids) < 2:
                raise ValueError("人物替换需要至少 2 张图：图1=人物身份参考，图2=目标场景/原画面")
            if mode == "ref" and len(image_ids) > 9:
                raise ValueError("参考图最多 9 张")
        raw_width = int(body.get("width") or CFG["default_width"])
        raw_height = int(body.get("height") or CFG["default_height"])
        req_duration = float(body.get("duration") or 5.0)
        viggle_params: Dict[str, Any] = {}
        if is_viggle:
            vc = CFG.get("viggle") or {}
            size_mode = str(body.get("viggle_size_mode") or body.get("viggleSizeMode")
                            or vc.get("size_mode") or "Megapixels")
            if size_mode not in ("Megapixels", "Tela Default", "Original", "Custom"):
                raise ValueError("viggle_size_mode 必须是 Megapixels / Tela Default / Original / Custom")
            try:
                mp = float(body.get("viggle_megapixels") if body.get("viggle_megapixels") is not None
                           else vc.get("megapixels", 0.5))
                guide = float(body.get("viggle_guide_megapixels") if body.get("viggle_guide_megapixels") is not None
                              else vc.get("guide_megapixels", 0.25))
                vig_frames = int(body.get("viggle_frames") if body.get("viggle_frames") not in (None, "")
                                 else vc.get("frames", 0) or 0)
            except (TypeError, ValueError):
                raise ValueError("Viggle 的分辨率/帧数参数必须是数字")
            if not (0.05 <= mp <= 2.0) or not (0.0 <= guide <= 2.0) or not (0 <= vig_frames <= 10000):
                raise ValueError("Viggle 参数超出范围：megapixels 0.05–2.0，guide 0–2.0，frames 0–10000")
            source_frames = int(video_info.get("frames") or 0)
            effective_frames = viggle_plan_frames(source_frames, vig_frames)
            if vig_frames > 0 and source_frames and effective_frames > source_frames:
                max_valid = 5 + (max(0, source_frames - 5) // 17) * 17
                raise ValueError(
                    f"生成帧数 {vig_frames} 会按 17n+5 对齐为 {effective_frames} 帧，超过源视频 {source_frames} 帧；"
                    f"请填 0 自动（{max_valid} 帧）或不超过 {max_valid}"
                )
            vig_pins = str(body.get("viggle_pins") if body.get("viggle_pins") is not None
                           else vc.get("pins", "") or "").strip()
            if len(vig_pins) > 80 or any(ch not in "0123456789none, -x" for ch in vig_pins.lower()):
                raise ValueError("Viggle pins 只能填 none 或从 0 开始的帧号，例如 0 或 none,0")
            viggle_params = {
                "viggle_size_mode": size_mode, "viggle_megapixels": mp,
                "viggle_guide_megapixels": guide, "viggle_frames": vig_frames,
                "viggle_pins": vig_pins,
                "viggle_effective_frames": effective_frames,
                "viggle_requested_frames": vig_frames,
                "width": raw_width, "height": raw_height,
            }
            width, height = viggle_fit_dims(int(video_info["width"]), int(video_info["height"]), viggle_params)
            frames = effective_frames
        else:
            width = max(256, min(2048, int(round(raw_width / 32.0)) * 32))
            height = max(256, min(2048, int(round(raw_height / 32.0)) * 32))
            frames = body.get("frames")
            if frames:
                frames = snap_frames(int(frames))
            else:
                frames = frames_for_duration(req_duration)
        is_ref = mode in ("ref", "replace")
        # "auto" means: use the catalog's mode-recommended adapter when present
        # (Character Swap v1.5 for 人物替换), otherwise no extra adapter.
        meta: Dict[str, Any] = {}
        if is_viggle:
            # Viggle Remake is a dedicated Tela checkpoint/task, not a FL2V/Ref2V
            # sampler whose graph accepts Pika/camera/character-swap LoRA nodes.
            auto_selected = False
            lora_name = ""
        else:
            requested_lora = body.get("lora_name")
            auto_selected = requested_lora in (None, "", "auto")
            lora_name = auto_lora_for_mode(mode) if auto_selected else ("" if requested_lora == "none" else str(requested_lora))
            if camera["apply"]:
                cam_requested = str(body.get("camera_lora") or "")
                if not cam_requested and is_camera_lora(lora_name):
                    cam_requested = lora_name
                lora_name = resolve_camera_lora(cam_requested)
                auto_selected = False
            auto_selected = bool(auto_selected and lora_name)
            allowed = {x["name"]: x for x in list_loras()}
            if lora_name:
                if lora_name not in allowed:
                    raise ValueError("LoRA 不存在或尚未下载完整: " + lora_name)
                meta = allowed[lora_name]
        engine, engine_reason = choose_engine(
            requested_engine, mode, width, height, frames,
            lora_name, bool(camera["apply"]), meta,
        )
        if not prompt:
            enh_duration = (
                round(frames / 24.0, 3) if (is_viggle and frames)
                else (float(video_info.get("duration") or req_duration) if is_viggle else req_duration)
            )
            en = enhance(idea, mode=mode, duration=enh_duration,
                         uncensored=bool(body.get("uncensored", True)), ref_count=len(image_ids),
                         trigger=meta.get("trigger", ""), lora_label=meta.get("label", ""),
                         camera_title=camera["title"], camera_motion=camera["motion"],
                         prompt_template=("viggle_swap" if is_viggle else prompt_template),
                         width=width, height=height)
            prompt = en["prompt"]
            negative = negative or en["negative"]
            if is_viggle and en.get("translation_status") == "not_translated":
                raise ValueError(
                    "Viggle 的中文想法自动翻译暂时不可用（需联网），已停止提交以免白跑。"
                    "请先点“只生成提示词”并把中文改成英文外观/动作描述，或稍后重试；填好英文正向提示词后会直接生成。"
                )
        prompt = apply_lora_trigger(prompt, meta.get("trigger", ""))
        upload_files = self._resolve_upload_ids(image_ids)
        if engine == "viggle":
            missing = viggle_missing_models()
        elif engine == "tela":
            missing = tela_missing_models(mode)
        else:
            missing = missing_models(mode)
        if missing:
            raise ValueError(f"{engine} 模型尚未就绪，缺少: " + ", ".join(Path(x).name for x in missing))
        default_steps = CFG["default_steps_ref2v"] if is_ref else CFG["default_steps_fl2v"]
        steps = int(body.get("steps") or default_steps)
        if auto_selected and meta.get("steps"):
            steps = int(meta["steps"])
        steps = max(1, min(60, steps))
        cfg = float(body.get("cfg") if body.get("cfg") is not None else CFG["default_cfg"])
        seed = int(body.get("seed") if body.get("seed") not in (None, "", -1) else random.randint(1, 2**31 - 1))
        # Catalogued samplers are tested requirements (AfterMidnight MUST use
        # euler/beta; Character Swap uses er_sde/normal), so enforce them.
        sampler = meta.get("sampler") or body.get("sampler_name") or CFG["default_sampler"]
        scheduler = meta.get("scheduler") or body.get("scheduler") or CFG["default_scheduler"]
        raw_strength = body.get("lora_strength")
        if raw_strength in (None, ""):
            lora_strength = float(meta.get("strength", 1.0)) if meta else 1.0
        else:
            lora_strength = float(raw_strength)
        if auto_selected and meta:
            lora_strength = float(meta.get("strength", lora_strength))
        lora_strength = max(0.0, min(2.0, lora_strength))
        turbo_family = meta.get("turbo") or ("ref2v" if is_ref else "fl2v")
        lora_label = meta.get("label", "")
        tela_runtime: Dict[str, Any] = {}
        if engine == "viggle":
            # Viggle owns its 6-step schedule internally inside the Tela task.
            steps, cfg, sampler, scheduler = 0, 1.0, "viggle", "auto"
            turbo_family, lora_label = "viggle", ""
        if engine == "tela":
            tc = CFG.get("tela") or {}
            steps = int(tc.get("steps", 6))
            sampler = str(tc.get("sampler", "pika_6"))
            scheduler = str(tc.get("scheduler", "default"))
            cfg = 1.0
            family = tela_lora_family(mode)
            extra_names: List[str] = []
            if mode == "replace":
                extra_names.append("h3_character_swap_v1.5.safetensors")
            if lora_name and lora_name not in ("h3_character_swap_v1.5.safetensors",) and not is_camera_lora(lora_name, meta):
                extra_names.append(lora_name)
            elif lora_name and camera["apply"] and lora_name not in extra_names:
                extra_names.append(lora_name)
            tela_runtime = {
                "checkpoint": tc.get("checkpoint_ref2va") if is_ref else tc.get("checkpoint_fl2va"),
                "text_encoder": tc.get("text_encoder"),
                "pika_lora": tc.get("lora_ref2va") if is_ref else tc.get("lora_fl2va"),
                "extra_loras": extra_names,
                "vram_budget": tc.get("vram_budget", "8gb"),
                "residency_policy": tc.get("residency_policy", "Automatic"),
                "steps": steps, "sampler": sampler, "scheduler": scheduler,
                "family": family,
                "character_swap": mode == "replace",
            }
        raw_title = (body.get("title") or idea or (camera["title"] if camera["apply"] else "")
                     or ("视频换人草稿" if is_viggle else prompt))[:40]
        if engine == "viggle":
            est_seconds = int(float((CFG.get("viggle") or {}).get("estimate_seconds", 600))
                              + max(0.0, frames / 24.0 - 10.0) * 15)
        else:
            est_seconds = 420 if engine == "tela" else (360 if is_ref else 180)
        params = {
            "mode": mode, "idea": idea, "prompt": prompt, "negative": negative,
            "prompt_source": "manual" if used_manual_prompt else "auto",
            "width": width, "height": height,
            "frames": frames if is_viggle else frames,
            "duration": round(frames / 24.0, 3) if is_viggle else frames / 24.0,
            "duration_request": req_duration,
            "seed": seed, "steps": steps, "cfg": cfg,
            "sampler_name": sampler, "scheduler": scheduler,
            "engine": engine, "engine_requested": requested_engine, "engine_reason": engine_reason,
            "prompt_template": prompt_template, "tela_runtime": tela_runtime,
            "ref_image_size": body.get("ref_image_size") or "match",
            "lora_name": lora_name, "lora_label": lora_label, "auto_lora": auto_selected,
            "lora_strength": lora_strength, "turbo_family": turbo_family,
            "uncensored": bool(body.get("uncensored", True)),
            "camera_apply": camera["apply"],
            "camera_preset": camera["preset"] if camera["apply"] else "",
            "camera_title": camera["title"] if camera["apply"] else "",
            "camera_motion": camera["motion"] if camera["apply"] else "",
            "title": raw_title,
            "sourceImageNames": [f.name for f in upload_files],
            "videoId": video_id if is_viggle else "",
            "sourceVideoName": video_file.name if (is_viggle and video_file) else "",
            "video_info": video_info,
            "viggle": ({
                "task_type": "swap",
                "checkpoint": (CFG.get("viggle") or {}).get("checkpoint", ""),
                "size_mode": viggle_params.get("viggle_size_mode", ""),
                "megapixels": viggle_params.get("viggle_megapixels", 0.5),
                "guide_megapixels": viggle_params.get("viggle_guide_megapixels", 0.25),
                "frames": viggle_params.get("viggle_frames", 0),
                "effective_frames": viggle_params.get("viggle_effective_frames", 0),
                "source_frames": int(video_info.get("frames") or 0),
                "output_fps": 24,
                "pins": viggle_params.get("viggle_pins", ""),
            } if is_viggle else {}),
            "estimate_seconds": est_seconds,
        }
        if is_viggle:
            for k in ("viggle_size_mode", "viggle_megapixels", "viggle_guide_megapixels", "viggle_frames",
                      "viggle_effective_frames", "viggle_requested_frames", "viggle_pins"):
                params[k] = viggle_params[k]
        job_id = "j_" + time.strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
        job = {"id": job_id, "status": "queued", "stage": "queued", "progress": 3,
               "createdAt": now_ms(), "updatedAt": now_ms(), "mode": mode,
               "engine": engine, "title": params["title"],
               "message": f"{_engine_label(engine)}任务已创建", "params": params}
        with JOBS_LOCK:
            JOBS[job_id] = job
        write_json(JOBS_DIR / f"{job_id}.json", job)
        t = threading.Thread(target=run_job, args=(job, params, upload_files, video_file), daemon=True)
        t.start()
        return self._json({"ok": True, "job": job, "engine": engine})


def main() -> None:
    host = CFG.get("host", "127.0.0.1")
    port = int(CFG.get("port", 8790))
    httpd = ThreadingHTTPServer((host, port), Handler)
    httpd.daemon_threads = True
    print(f"[H3 Studio] http://{host}:{port}  ->  ComfyUI {CFG['comfy_url']}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
