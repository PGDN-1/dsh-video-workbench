# -*- coding: utf-8 -*-
"""Local prompt director for MiniMax H3 Studio.

This is a deterministic, offline prompt builder. It turns a short Chinese or
English idea into a production-ready H3 prompt (cinematography + motion +
audio). If an OpenAI-compatible LLM endpoint is configured in config.json, the
server will optionally ask it to polish the draft; no network is required.
"""
from __future__ import annotations

import html
import json
import re
import urllib.parse
import urllib.request
from typing import Any, Dict, List


_VIGGLE_TRANSLATION_CACHE: Dict[str, str] = {}


def _contains_cjk(text: str) -> bool:
    return any("\u3400" <= ch <= "\u9fff" or "\uf900" <= ch <= "\ufaff" for ch in text)


def _split_my_memory_chunks(text: str, max_bytes: int = 450) -> List[str]:
    """Split long Chinese briefs on punctuation so each query fits the free API."""
    chunks: List[str] = []
    current = ""
    for piece in re.split(r"(?<=[，。！？；、,!?;])", text):
        if not piece:
            continue
        if len((current + piece).encode("utf-8")) <= max_bytes:
            current += piece
            continue
        if current:
            chunks.append(current)
            current = ""
        while len(piece.encode("utf-8")) > max_bytes:
            take = ""
            for ch in piece:
                if len((take + ch).encode("utf-8")) > max_bytes:
                    break
                take += ch
            chunks.append(take)
            piece = piece[len(take):]
        current = piece
    if current:
        chunks.append(current)
    return chunks


def _translate_viggle_brief(text: str) -> tuple[str, str]:
    """Translate a Chinese Viggle brief to English for Tela's text encoder.

    Returns (text_to_use, status) where status is 'english', 'translated',
    or 'not_translated'.  Tela follows concrete English film descriptions much
    better than mixed-language templates; the free MyMemory endpoint is only
    contacted for briefs containing Chinese.  Failure never blocks generation.
    """
    text = (text or "").strip()
    if not text or not _contains_cjk(text):
        return text, "english" if text else "empty"
    if text in _VIGGLE_TRANSLATION_CACHE:
        return _VIGGLE_TRANSLATION_CACHE[text], "translated"
    try:
        translated_parts = []
        for chunk in _split_my_memory_chunks(text):
            query = urllib.parse.urlencode({"q": chunk, "langpair": "zh-CN|en"})
            req = urllib.request.Request(
                "https://api.mymemory.translated.net/get?" + query,
                headers={"User-Agent": "MiniMax-H3-Studio/1.0 (local video studio)"},
            )
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
            translated = html.unescape(str((data.get("responseData") or {}).get("translatedText") or "")).strip()
            status = int(data.get("responseStatus") or 200)
            # MyMemory reports quota warnings in translatedText with HTTP 200.
            if status != 200 or not translated or translated.upper().startswith(("MYMEMORY WARNING", "QUERY LENGTH LIMIT", "PLEASE SELECT")):
                raise ValueError("translation unavailable")
            translated_parts.append(translated)
        result = " ".join(translated_parts).strip()
        if not result or _contains_cjk(result):
            raise ValueError("incomplete translation")
        _VIGGLE_TRANSLATION_CACHE[text] = result
        return result, "translated"
    except Exception:
        return text, "not_translated"

CAMERA = {
    "推": "slow dolly-in", "拉": "slow dolly-out", "摇": "gentle pan",
    "移": "smooth tracking shot", "跟": "tracking shot following the subject",
    "环绕": "slow orbit shot", "航拍": "aerial drone shot", "俯拍": "high-angle shot",
    "仰拍": "low-angle shot", "特写": "close-up shot", "中景": "medium shot",
    "远景": "wide shot", "全景": "wide establishing shot", "手持": "handheld camera with subtle movement",
    "第一人称": "first-person POV", "慢动作": "slow motion", "延时": "time-lapse",
    "固定镜头": "locked-off tripod shot", "长镜头": "continuous long take",
}
LIGHT = {
    "夕阳": "warm golden-hour sunlight", "黄昏": "soft dusk light", "日落": "sunset glow",
    "日出": "crisp sunrise light", "清晨": "soft morning light", "夜晚": "moonlit night lighting",
    "夜景": "cinematic night lighting", "霓虹": "neon rim light", "雨": "wet reflective surfaces and rain",
    "雪": "cold blue snow light", "雾": "volumetric fog", "室内": "warm practical interior lighting",
    "逆光": "strong backlight with rim glow", "柔光": "soft diffused light",
    "电影感": "cinematic lighting with rich contrast", "暗调": "low-key moody lighting",
}
STYLE = {
    "写实": "photorealistic cinematic footage", "真实": "photorealistic live-action footage",
    "电影": "cinematic film look, anamorphic lens, shallow depth of field",
    "纪录片": "observational documentary style", "动画": "high-quality animation",
    "动漫": "anime-style animation with expressive motion", "赛博朋克": "cyberpunk aesthetic, neon and rain",
    "古风": "classical Chinese aesthetic, elegant period detail", "武侠": "wuxia film style, dynamic martial arts",
    "科幻": "science-fiction film look, realistic futuristic detail", "广告": "premium commercial look",
    "vlog": "natural vlog camera style", "mv": "music-video visual style",
}
MOTION = {
    "走": "walks forward naturally", "跑": "runs with natural weight and momentum", "飞": "flies smoothly through the air",
    "跳舞": "dances with fluid, rhythmic body motion", "转身": "turns around smoothly", "回头": "turns their head and looks back",
    "微笑": "smiles warmly with a subtle natural expression", "说话": "speaks naturally with lip-sync and expressive gestures",
    "挥手": "waves a hand naturally", "打斗": "performs a fast, physically coherent fight sequence",
    "骑马": "rides a horse with realistic gait", "弹琴": "plays the instrument with accurate finger motion",
    "拥抱": "embraces another person naturally", "风吹": "hair and fabric move in the wind",
    "爆炸": "a controlled cinematic explosion with debris and shockwave", "下雨": "rain falls and splashes naturally",
}
AUDIO = {
    "雨": "steady rain, distant thunder and wet ambience", "风": "soft wind and rustling leaves",
    "海浪": "ocean waves and seagulls", "城市": "distant city traffic and faint crowd ambience",
    "森林": "forest birds and leaves moving in the wind", "脚步": "clear footsteps matching the walk",
    "音乐": "a tasteful instrumental score that matches the mood", "钢琴": "delicate piano music",
    "对话": "natural voice dialogue with accurate lip-sync", "笑": "a natural soft laugh",
    "爆炸": "deep cinematic explosion with low-end rumble", "马": "hoofbeats and horse breathing",
    "夜晚": "quiet night ambience with distant crickets", "室内": "subtle room tone and practical foley",
}
SHOT_BY_DURATION = {
    "5s": "one continuous shot", "6s": "one continuous shot with a gentle camera move",
    "8s": "two connected beats within one continuous shot", "10s": "a clear beginning, middle and end in one continuous take",
}
_DIALOGUE_RE = re.compile(
    r"说话|边说|说道|说[：:，]|道[：:，]|台词|对白|独白|对话|旁白|配音|开口|问道|回答|喊道|"
    r"\bspeaks?\b|\bsays?\b|\bsaid\b|\bdialogue\b|\bmouths?\b",
    re.I,
)
_MANDARIN_RE = re.compile(r"中文原声|中文对白|中文台词|普通话|国语|说中文|\bmandarin\b|\bchinese\b", re.I)


def _hits(text: str, table: Dict[str, str]) -> List[str]:
    out = []
    low = text.lower()
    for k, v in table.items():
        if k in text or k.lower() in low:
            out.append(v)
    # preserve order, dedupe
    return list(dict.fromkeys(out))


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip())


def _ts(seconds: float) -> str:
    seconds = max(0.0, float(seconds))
    m = int(seconds // 60)
    s = seconds - m * 60
    return f"{m:02d}:{s:06.3f}"


def _anti_collapse_prompt(idea: str, mode: str, duration: float, ref_count: int,
                          width: int, height: int, trigger: str,
                          lora_label: str, uncensored: bool) -> Dict[str, Any]:
    """Five-part anti-collapse prompt used by the RelayVSR / multi-reference guide.

    It is intentionally explicit about framing, per-shot timing, identity
    retention and sound.  This is the structure that keeps faces readable and
    avoids the "tiny full-body face -> morph" failure mode shown in the notes.
    """
    duration = max(2.0, float(duration or 5.0))
    w = int(width or 960)
    h = int(height or 544)
    ratio = w / max(1, h)
    if ratio >= 1.55:
        aspect = "16:9 widescreen"
        framing = "medium close-up, chest-up framing; keep the face large, around 30% of the frame height"
    elif ratio <= 0.7:
        aspect = "9:16 vertical"
        framing = "vertical chest-up close-up, face centered in the upper-middle third and clearly readable"
    else:
        aspect = f"{w}:{h}"
        framing = "medium close-up, chest-up framing with the face large and clearly readable"

    count = max(1, min(9, int(ref_count or 0)))
    subject_lines: List[str] = []
    retention_lines: List[str] = []
    if mode == "replace":
        subject_lines.append(
            "<Subject 1> (S1) is the person defined by <Picture 1> — the identity to preserve. "
            "Keep the exact face shape, eyes, nose, lips, skin tone, hairstyle, hairline, body proportions and identifiable features from <Picture 1>."
        )
        if count >= 2:
            subject_lines.append(
                "<Picture 2> defines the target scene, composition, camera angle, pose, lighting and action only. "
                "The performer originally shown in <Picture 2> must be completely replaced by <Subject 1>; do not retain the original performer's facial features."
            )
        retention_lines.append(
            "<Subject 1> (appears in all shots): fully_preserved — exact facial geometry, eyes, nose, lips, skin tone, hairstyle, hairline and body proportions from <Picture 1>."
        )
        retention_lines.append(
            "The original performer in <Picture 2>: fully_replaced — no original facial identity, hairstyle or body silhouette of the original performer should remain."
        )
    else:
        if mode == "i2v":
            subject_lines.append(
                "<Subject 1> (S1) is the person or main subject defined by <Picture 1> (the first frame). "
                "Preserve the exact face, eyes, nose, lips, skin tone, hairstyle, hairline, body proportions and outfit from <Picture 1>."
            )
            retention_lines.append(
                "<Subject 1> (appears in all shots): fully_preserved — exact facial geometry, hairstyle, hairline, outfit, body proportions and starting composition from <Picture 1>."
            )
        elif mode == "ref":
            for i in range(1, max(1, count) + 1):
                role = "the primary character" if i == 1 else f"the subject or supporting reference for picture {i}"
                subject_lines.append(
                    f"<Subject {i}> (S{i}) is {role} defined by <Picture {i}>. Preserve the exact face, eyes, nose, lips, skin tone, hairstyle, hairline and body proportions of <Picture {i}>; keep the fixed wardrobe design and its pure, solid main colors from that picture."
                )
                retention_lines.append(
                    f"<Subject {i}> (appears in all shots where referenced): fully_preserved — exact facial identity, hairstyle, solid-color wardrobe and body proportions from <Picture {i}>."
                )
        else:  # t2v
            subject_lines.append(
                "<Subject 1> (S1) is the main character described by the user's scene direction. "
                "Keep the subject's face, hairstyle, body proportions and wardrobe consistent in every shot; prefer a clean, solid-color main garment over busy prints."
            )
            retention_lines.append(
                "<Subject 1> (appears in all shots): fully_preserved — consistent facial geometry, hairstyle, body proportions and solid-color wardrobe across every shot."
            )

    article = "An" if str(int(round(duration))).startswith("8") or int(round(duration)) % 100 in (11, 18) else "A"

    if mode == "t2v":
        summary = (
            f"[text generation] {article} {duration:.1f}-second, {w}x{h}, {aspect}, 24fps cinematic live-action video. "
            "Premium global-memory short-drama cinematography, natural skin texture, soft rim light, clean emotional storytelling. "
            "Use middle or chest-up close framing for every beat; slow, controlled motion; at most one gentle camera move per shot. "
            f"Scene direction: {idea or 'an emotionally engaging cinematic scene'}."
        )
    elif mode == "i2v":
        summary = (
            f"[image-to-video generation] {article} {duration:.1f}-second, {w}x{h}, {aspect}, 24fps cinematic live-action video starting from <Picture 1>. "
            "Preserve the starting composition, lighting and identity; introduce only gentle, physically coherent motion. "
            "Use middle or chest-up close framing; slow, controlled motion; at most one gentle camera move per shot. "
            f"Scene direction: {idea or 'the subject moves naturally from the first frame'}."
        )
    elif mode == "ref":
        summary = (
            f"[reference generation] {article} {duration:.1f}-second, {w}x{h}, {aspect}, 24fps cinematic live-action video using the supplied reference pictures. "
            "High-end cinematic realism, natural skin texture, clean emotional storytelling, soft rim light and consistent light direction across cuts. "
            "Use middle or chest-up close framing for every beat; slow, controlled motion; at most one gentle camera move per shot. "
            f"Scene direction: {idea or 'the referenced subjects move naturally in a coherent cinematic scene'}."
        )
    else:
        summary = (
            f"[reference generation / character replacement] {article} {duration:.1f}-second, {w}x{h}, {aspect}, 24fps cinematic live-action video. "
            "Replace the performer in <Picture 2> with <Subject 1> from <Picture 1>, preserving <Subject 1>'s exact identity while matching the pose, camera angle, lens, lighting, background and action of <Picture 2>. "
            "Use middle or chest-up close framing for every beat; slow, controlled motion; at most one gentle camera move per shot. "
            f"Scene direction: {idea or 'the replacement character moves naturally in the target scene'}."
        )

    if duration <= 5.8:
        cuts = [0.0, duration]
        beats = [
            ("Shot 1 — chest-up medium close-up", "Begin in a clean chest-up medium close-up, face large and unobstructed, with slow breathing and a subtle natural expression; hold a very slow push-in or gentle handheld drift."),
        ]
    elif duration <= 8.5:
        mid = round(duration / 2.0, 1)
        cuts = [0.0, mid, duration]
        beats = [
            ("Shot 1 — chest-up medium close-up", "Open in a clean chest-up medium close-up with the subject clearly centered and softly lit; a slow, minimal push-in establishes the mood."),
            ("Shot 2 — over-the-shoulder chest-up close-up", "Cut on calm action to an over-the-shoulder chest-up close-up of the main face; keep eyelines and light direction continuous, with only a small head turn or subtle smile."),
        ]
    else:
        a = round(duration / 3.0, 1)
        b = round(duration * 2.0 / 3.0, 1)
        cuts = [0.0, a, b, duration]
        beats = [
            ("Shot 1 — chest-up medium close-up", "Establish the space in a chest-up medium close-up with the main subject's face clearly readable; slow push-in, calm posture, controlled breathing."),
            ("Shot 2 — over-the-shoulder chest-up close-up", "Cut to an over-the-shoulder chest-up close-up of the key character; keep framing tight, the face unobstructed, and motion limited to small natural gestures or a slow glance."),
            ("Shot 3 — chest-up close-up", "End on a clean chest-up close-up of the primary subject; slow gentle push-in, warm eye contact or a soft controlled smile, with no rapid head turn and no hand crossing the face."),
        ]
    if mode == "replace":
        beats = [(title, body + " Match the camera angle, lens, lighting, background and action of <Picture 2>; keep the replaced face fully visible and seamless at every frame.") for title, body in beats]
    detailed = []
    for idx, (title, body) in enumerate(beats):
        start, end = cuts[idx], cuts[idx + 1]
        detailed.append(f"[{title}] From {_ts(start)} to {_ts(end)} ({end - start:.1f}s): {body}")

    audio_text = _hits(idea, AUDIO)
    has_dialogue = bool(re.search(r"对话|说话|台词|对白|speaks|dialogue", idea, re.I))
    has_music = bool(re.search(r"音乐|钢琴|配乐|music|piano|score", idea, re.I))
    sound_parts = []
    if audio_text:
        sound_parts.append("; ".join(audio_text[:2]))
    sound_parts.append(
        "Natural ambient sound only; no background music"
        + ("; dialogue is allowed only when explicitly requested and must stay in clear lip-sync" if has_dialogue else "; no spoken dialogue")
    )
    sound_parts.append("clean foley, gentle room tone, no clipping, no audio artifacts")
    soundscape = "; ".join(sound_parts) + "."
    music = "N/A" if not has_music else "Soft non-diegetic score matching the scene mood, kept low under ambience and dialogue."

    sections = [
        "subject_definitions:",
        *subject_lines,
        "",
        "summary:",
        summary,
        "",
        "retention_analysis:",
        *retention_lines,
        "",
        "detailed_description:",
        *detailed,
        "",
        "overall_soundscape:",
        soundscape,
        "",
        "non_diegetic_music:",
        music,
    ]
    prompt = "\n".join(sections).strip()
    trig = (trigger or "").strip().strip(",")
    if trig:
        prompt = f"{trig}, " + prompt

    negative = (
        "low quality, blurry face, tiny face, distant full-body shot, wide shot with a small face, "
        "rapid head turn, sudden waving, hand crossing face, face covered by hair, facial morphing, "
        "identity drift, swapped identity, inconsistent face between shots, outfit pattern bleed, busy garment prints, "
        "extra fingers, fused fingers, distorted anatomy, duplicate person, flicker, strobing, jump cut, "
        "uneven face lighting, watermark, logo, subtitles, text overlay, audio desync, clipped audio"
    )
    if not uncensored:
        negative += ", nsfw, explicit nudity, graphic violence"
    return {
        "prompt": prompt,
        "negative": negative,
        "tags": {"camera": [], "lighting": [], "style": [], "motion": [], "audio": audio_text,
                 "prompt_template": ["anti_collapse"]},
        "mode": mode,
        "duration": duration,
        "uncensored": bool(uncensored),
        "prompt_template": "anti_collapse",
        "notes": (
            "已套用五段式防崩脸模板：主体定义 → 摘要 → 保留项 → 带时间码的分镜（中近景/胸上特写，脸部占画高约 30%）→ 环境音与非剧情配乐说明；"
            "负面词已加防崩脸约束。建议 960×544、5–10 秒；Tela 路线不含负面词输入，但分镜与保留项同样生效。"
            + (f" 当前 LoRA：{lora_label}。" if lora_label else "")
        ),
    }


PROMPT_TEMPLATE_IDS = ("standard", "anti_collapse", "wushu", "replacement", "mv_lipsync", "viggle_swap")
PROMPT_TEMPLATE_ALIASES = {
    "standard": "standard", "default": "standard",
    "anti_collapse": "anti_collapse", "relayvsr": "anti_collapse",
    "five_part": "anti_collapse", "五段式": "anti_collapse", "防崩脸": "anti_collapse",
    "wushu": "wushu", "action": "wushu", "wuxia": "wushu", "武戏": "wushu",
    "replacement": "replacement", "replace": "replacement",
    "character_replace": "replacement", "character_swap": "replacement",
    "six_section": "replacement", "角色替换": "replacement", "人物替换": "replacement",
    "mv_lipsync": "mv_lipsync", "mv": "mv_lipsync", "lipsync": "mv_lipsync", "对口型": "mv_lipsync",
    "viggle_swap": "viggle_swap", "viggle": "viggle_swap", "video_swap": "viggle_swap", "视频换人": "viggle_swap",
}


def normalize_prompt_template(name: Any) -> str:
    key = _clean(str(name or "standard")).lower().replace("-", "_").replace(" ", "_")
    return PROMPT_TEMPLATE_ALIASES.get(key, key)


def _shot_times(duration: float, count: int) -> List[tuple]:
    step = duration / max(1, count)
    return [(i * step, (i + 1) * step) for i in range(count)]


def _aspect_phrase(width: int, height: int) -> str:
    w, h = int(width or 960), int(height or 544)
    ratio = w / max(1, h)
    if ratio >= 1.55:
        return "16:9 widescreen"
    if ratio <= 0.7:
        return "9:16 vertical"
    return f"{w}:{h}"


def _dialogue_line(idea: str) -> str:
    if re.search(r"无台词|不要台词|no\s+dialogue|without\s+dialogue", idea, re.I):
        return ""
    found = re.findall(r"[“\"]([^”\"]{2,80})[”\"]", idea)
    if not found:
        return ""
    line = _clean(found[0]).replace("<", "").replace(">", "")
    lang = "Chinese" if re.search(r"[\u4e00-\u9fff]", line) else "English"
    return f"<d>[{lang}] {line}</d>"


def _weapon_note(idea: str) -> str:
    specs = [
        ("双刀", "a matched pair of sabers"), ("双剑", "a matched pair of swords"),
        ("长剑", "a longsword"), ("长枪", "a long spear"), ("长棍", "a long staff"),
        ("大刀", "a heavy saber"), ("剑", "a sword"), ("刀", "a saber"),
        ("枪", "a spear"), ("棍", "a staff"), ("弓", "a bow"), ("斧", "an axe"),
        ("拳", "bare-handed boxing"),
    ]
    picked: List[tuple] = []
    for zh, en in specs:
        if zh not in idea:
            continue
        if any(zh in p[0] or p[0] in zh for p in picked):
            continue
        picked.append((zh, en))
    if picked:
        names = ", ".join(en for _, en in picked[:2])
        return (
            f"Keep the weapon setup fixed for the entire sequence: {names}. Each fighter keeps the same weapon count, "
            "shape, scale and gripping hand in every shot; a weapon never disappears, changes form, duplicates or moves to the other hand."
        )
    return (
        "Both fighters use one fixed set of unarmed techniques, clothing and props for the entire sequence; "
        "no new weapons or extra equipment appear."
    )


def _wushu_action_prompt(idea: str, mode: str, duration: float, ref_count: int,
                         width: int, height: int, trigger: str,
                         lora_label: str, uncensored: bool) -> Dict[str, Any]:
    """Official H3-style wushu director prompt.

    T2VA / I2VA uses ``integrated_multimodal_description``; full-reference
    modes use the six-section Ref2VA structure from the upstream prompt skill.
    """
    duration = max(2.0, min(60.0, float(duration or 8.0)))
    aspect = _aspect_phrase(width, height)
    brief = idea or "两名武者在雨夜古院中狭路相逢，以剑试探、格挡、借力反击，最后一击定胜负"
    cut = _shot_times(duration, 3 if duration < 8.5 else 4 if duration < 12.5 else 5)
    n = len(cut)
    beats = [
        "Two-shot standoff at medium-wide framing: both fighters settle into guarded stances, weapons drawn and clearly readable; "
        "their eyes track each other while small probing steps test distance. Use a slow lateral push-in; let rain, dust or fabric move in real time.",
        "Medium tracking shot: the attacker closes first with a committed strike; the defender parries or slips the blow with a clean silhouette, "
        "hips and shoulders rotating with real weight; the weapons meet at a readable point and recoil naturally.",
    ]
    if n == 3:
        beats.append(
            "Medium close-up to medium shot: the defender turns the deflection into a counter-step and lands one decisive counter, "
            "then holds a stable follow-through pose; the attacker absorbs it and the confrontation resolves with clear physical aftermath."
        )
    elif n == 4:
        beats.append(
            "Medium shot from a low angle: the defender borrows the attacker's momentum and drives a counter-step diagonally, "
            "using a sweep or throw that sends the attacker off balance; robe hems, dust and droplets react to the movement."
        )
        beats.append(
            "Medium close-up to medium shot: the defender completes the decisive counter and settles into a controlled follow-through; "
            "the attacker recoils, drops their guard and the exchange resolves with clear cause and effect."
        )
    else:
        beats.append(
            "Medium shot from a low angle: the defender deflects at close quarters and converts the block into a body-weight counter, "
            "forcing the attacker to give ground; footwork, cloth and airborne particles stay physically coherent."
        )
        beats.append(
            "Over-the-shoulder medium shot: the attacker attempts a second, more reckless strike; the defender reads it and changes angle, "
            "letting the strike pass without any weapon swapping or extra limbs."
        )
        beats.append(
            "Medium close-up to medium shot: the defender lands the decisive final counter and holds a stable follow-through; "
            "the attacker's guard breaks and the confrontation settles into a clear final image."
        )
    beats = beats[:n]
    camera_word = (
        "35mm anamorphic widescreen cinematography"
        if aspect == "16:9 widescreen" else
        "vertical 9:16 framing with the fighters centered and readable"
        if aspect == "9:16 vertical" else f"{aspect} cinematic framing"
    )
    style_intro = (
        f"{camera_word}, photorealistic live-action martial-arts cinema, classical Chinese architecture and weather matched to the brief, "
        f"clear silhouettes, strong weight and momentum, no speed ramps, {duration:.1f} seconds total. Scene brief: {brief}."
    )
    weapon_note = _weapon_note(brief)
    dialogue = _dialogue_line(brief)
    detailed_lines: List[str] = []
    for idx, ((start, end), body) in enumerate(zip(cut, beats)):
        line = f"[Shot {idx + 1}] From {_ts(start)} to {_ts(end)} ({end - start:.1f}s): {body}"
        if idx == 1 and dialogue:
            line += f" The lead fighter says, {dialogue}."
        detailed_lines.append(line)
    audio_hits = _hits(brief, AUDIO)
    has_music = bool(re.search(r"音乐|配乐|鼓|古筝|笛|琵琶|music|score|drum|guqin|bamboo flute", brief, re.I))
    ambience = "; ".join(audio_hits[:2]) if audio_hits else "natural open-air room tone matched to the location"
    soundscape = (
        f"{ambience}; crisp synchronous foley: footsteps, cloth rustle, controlled breathing, weapon whoosh and clean metal rings at each contact point; "
        "spatial depth follows the camera distance; clean mix without clipping."
    )
    music = (
        "Restrained non-diegetic percussion and low strings follow the exchange and accent the decisive final beat."
        if has_music else "N/A"
    )

    if mode in {"ref", "replace"}:
        subject_lines = [
            "<Subject 1> (S1) is the first fighter defined by <Picture 1>. Preserve <Subject 1>'s facial identity, build, hairstyle, costume and primary weapon from <Picture 1> in every shot.",
        ]
        retention_lines = [
            "<Subject 1> (appears in all shots): fully_preserved - face, body build, hairstyle, costume silhouette and weapon identity remain consistent.",
        ]
        if ref_count >= 2:
            second = "<Picture 2>" if mode == "ref" else "<Picture 2> (target scene / performance layout)"
            subject_lines.append(
                f"<Subject 2> (S2) is the second fighter or scene anchor defined by {second}. Preserve its defining appearance, placement and movement quality."
            )
            retention_lines.append(
                "<Subject 2> (appears in all shots): fully_preserved - defining appearance, position, lighting and background relationship stay consistent."
            )
        else:
            retention_lines.append(
                "Spatial layout and weather (all shots): partially_preserved - the duelling ground, architecture, lighting and rain/dust continuity stay fixed to the brief."
            )
        summary = (
            f"[reference generation] A {duration:.1f}-second {aspect} wushu duel: two fighters test distance, exchange attacks and parries, "
            f"then resolve the confrontation with one decisive counter. {weapon_note} Scene brief: {brief}."
        )
        sections = [
            "subject_definitions:", *subject_lines, "",
            "summary:", summary, "",
            "retention_analysis:", *retention_lines, "",
            "detailed_description:", style_intro, *detailed_lines, "",
            "overall_soundscape:", soundscape, "",
            "non_diegetic_music:", music,
        ]
        prompt = "\n".join(sections).strip()
    else:
        preamble = ""
        if mode == "i2v":
            if ref_count >= 2:
                preamble = (
                    f"For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced; "
                    f"<Picture 2> (from [Shot {n}]) is fully referenced at the final frame ({duration:.2f} seconds).\n\n"
                )
            else:
                preamble = (
                    "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced; "
                    "preserve its framing, setting and fighter placement at the opening beat.\n\n"
                )
        prompt = (
            f"{preamble}integrated_multimodal_description: {style_intro} "
            + " ".join(detailed_lines)
            + f" Weapon and continuity lock: {weapon_note} "
            + f"overall_soundscape: {soundscape} non_diegetic_music: {music}"
        )

    trig = (trigger or "").strip().strip(",")
    if trig and not prompt.startswith(trig):
        prompt = f"{trig}, " + prompt
    negative = (
        "blurry action, smeared limbs, extra limbs, extra fingers, fused fingers, duplicated fighters, "
        "weapon morphing, disappearing weapon, weapon duplication, swapped weapon hand, extra weapons, "
        "incoherent footwork, floating bodies, broken anatomy, face morphing, identity drift, "
        "mismatched shot continuity, jump in weather or architecture, flicker, watermark, subtitles, text overlay, audio desync"
    )
    if not uncensored:
        negative += ", nsfw, explicit nudity, gore, graphic injury"
    return {
        "prompt": prompt,
        "negative": negative,
        "tags": {"camera": ["tracking", "lateral push-in"], "lighting": _hits(brief, LIGHT),
                 "style": _hits(brief, STYLE), "motion": ["wushu exchange", "weapon continuity"],
                 "audio": audio_hits, "prompt_template": ["wushu"]},
        "mode": mode, "duration": duration, "uncensored": bool(uncensored),
        "prompt_template": "wushu",
        "notes": (
            f"已套用「H3 官方武戏镜表」：{n} 个镜头、{duration:.1f} 秒，先试探/格挡/借力反击/结果，含时间码、兵器与握持手锁定、声音与配乐；"
            f"{'Ref2VA 六段式' if mode in {'ref', 'replace'} else 'integrated_multimodal_description'} 结构。"
            + (f" 当前 LoRA：{lora_label}。" if lora_label else "")
        ),
    }


def _replacement_six_prompt(idea: str, mode: str, duration: float, ref_count: int,
                            width: int, height: int, trigger: str,
                            lora_label: str, uncensored: bool) -> Dict[str, Any]:
    """Six-section full-reference character replacement prompt."""
    duration = max(2.0, min(60.0, float(duration or 5.0)))
    aspect = _aspect_phrase(width, height)
    brief = idea or "将图2中的人物替换为图1的角色，保留原有动作、机位与场景"
    has_scene = ref_count >= 2
    scene_ref = "<Picture 2>" if has_scene else "the target scene described in the brief"
    n = 1 if duration <= 5.6 else 2 if duration <= 10.5 else 3
    cut = _shot_times(duration, n)
    subject_lines = [
        "<Subject 1> (S1) is the replacement character defined by <Picture 1>. Preserve the exact facial identity, head shape, eyes, nose, lips, "
        "skin tone, hairstyle, hairline, body build and recognizable visible features from <Picture 1> in every frame.",
    ]
    retention_lines = [
        "<Subject 1> (appears in all shots): fully_preserved - facial identity, hair, skin tone, body proportions and signature details never drift.",
    ]
    if has_scene:
        subject_lines.append(
            f"<Subject 2> (S2) is the target scene and performance layout defined by {scene_ref}. Its camera angle, lens, framing, pose, gesture, "
            "action path, costume silhouette, lighting, background, props and timing define what happens on screen."
        )
        retention_lines.append(
            "<Subject 2> (appears in all shots): partially_preserved - camera, framing, pose, action, lighting, background and props are retained; "
            "the original performer's face and likeness are replaced by <Subject 1>."
        )
    else:
        subject_lines.append(
            f"The target scene is {scene_ref}: retain its camera angle, framing, pose, lighting, background and action path while replacing its original performer."
        )
        retention_lines.append(
            "Target scene (appears in all shots): partially_preserved - composition, performance layout, lighting and background are retained; the original performer is replaced by <Subject 1>."
        )
    summary = (
        f"[reference generation] A {duration:.1f}-second {aspect} character-replacement video. <Subject 1> from <Picture 1> replaces the original "
        f"on-screen performer in {scene_ref}. Keep the framing, pose, gesture, action path, body silhouette, lighting, background and props of the target scene, "
        f"while the face, head shape, hair, skin tone and identifiable features come from <Picture 1>. Scene brief: {brief}."
    )
    style_intro = (
        f"{aspect} live-action cinematography, natural skin texture under the scene's existing lighting, "
        "consistent perspective, shadows and contact points, clean temporal motion, no beauty-filter smoothing."
    )
    shot_bodies = []
    for idx, (start, end) in enumerate(cut):
        if n == 1:
            body = (
                "Continuous medium shot: <Subject 1> takes over the target performer's pose and action from the first frame, "
                "preserving shoulder, torso and hand positions; the action develops with a small natural weight shift and settles into the reference end pose; "
                "the face remains clearly readable and naturally lit throughout."
            )
        elif idx == 0:
            body = (
                "Medium shot: open on the target framing and pose; <Subject 1> begins the original action with matching body mechanics, "
                "hand placement, foot stance and eyeline while retaining face identity from <Picture 1>."
            )
        elif idx == n - 1:
            body = (
                "Medium shot to medium close-up: <Subject 1> completes the target gesture and settles into its final pose; "
                "lighting, props, background and framing stay matched, with consistent face shape and natural motion blur."
            )
        else:
            body = (
                "Medium tracking shot: <Subject 1> continues the target action path with matched timing, turns and hand gestures; "
                "the surrounding environment and other elements continue from the previous shot without a reset."
            )
        shot_bodies.append(f"[Shot {idx + 1}] From {_ts(start)} to {_ts(end)} ({end - start:.1f}s): {body}")
    audio_hits = _hits(brief, AUDIO)
    keep_audio = bool(re.search(r"原声|原音频|保留音频|对白|台词|voice|dialogue", brief, re.I))
    amb = "; ".join(audio_hits[:2]) if audio_hits else "natural location ambience matching the scene"
    soundscape = (
        f"{amb}; clean synchronous foley from footsteps, cloth and hand contact; gentle room tone; "
        + ("preserve the source clip's vocal timbre, dialogue timing and original ambience where the reference supplies audio; " if keep_audio else "")
        + "no clipping, no audio artifacts."
    )
    has_music = bool(re.search(r"音乐|配乐|music|score|piano", brief, re.I))
    music = "Low, restrained score matching the scene mood; never louder than ambience or dialogue." if has_music else "N/A"
    sections = [
        "subject_definitions:", *subject_lines, "",
        "summary:", summary, "",
        "retention_analysis:", *retention_lines, "",
        "detailed_description:", style_intro, *shot_bodies, "",
        "overall_soundscape:", soundscape, "",
        "non_diegetic_music:", music,
    ]
    prompt = "\n".join(sections).strip()
    trig = (trigger or "").strip().strip(",")
    if trig and not prompt.startswith(trig):
        prompt = f"{trig}, " + prompt
    negative = (
        "original performer's face returning, identity bleed, face swap ghosting, changing face shape, inconsistent hairstyle, "
        "changed outfit design, altered background, shifted camera angle, mismatched lens, mismatched lighting direction, "
        "floating feet, wrong contact shadows, extra limbs, extra fingers, fused fingers, duplicate person, flicker, strobing, "
        "watermark, subtitles, text overlay, audio desync"
    )
    if not uncensored:
        negative += ", nsfw, explicit nudity, graphic violence"
    return {
        "prompt": prompt,
        "negative": negative,
        "tags": {"camera": [], "lighting": _hits(brief, LIGHT), "style": _hits(brief, STYLE),
                 "motion": [], "audio": audio_hits, "prompt_template": ["replacement"]},
        "mode": mode, "duration": duration, "uncensored": bool(uncensored),
        "prompt_template": "replacement",
        "notes": (
            "已套用「人物替换 · 六段式全参考」：subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music；"
            "图1锁定身份与发型，图2提供目标机位、姿态、动作、光线与背景（缺图2时按文字 brief 执行）。"
            + (" 当前 Studio 仅接收参考图；若要直接对原视频做动作迁移，请走 Viggle Remake 路线。" if True else "")
            + (f" 当前 LoRA：{lora_label}。" if lora_label else "")
        ),
    }


def _mv_lipsync_prompt(idea: str, mode: str, duration: float, ref_count: int,
                       width: int, height: int, trigger: str,
                       lora_label: str, uncensored: bool) -> Dict[str, Any]:
    """Six-section MV lip-sync prompt following the 2026-11-19 skill."""
    duration = max(2.0, min(60.0, float(duration or 10.0)))
    aspect = _aspect_phrase(width, height)
    brief = idea or "成年女歌手在霓虹录音棚中对着镜头演唱，中近景，轻微手持，表情自然，随节拍有克制的头部和手势动作"
    has_style = ref_count >= 2
    style_ref = "<Picture 2>" if has_style else "the styling notes in the brief"
    is_rap = bool(re.search(r"说唱|rap|hip[\s-]?hop|饶舌", brief, re.I))
    is_ballad = bool(re.search(r"抒情|慢歌|情歌|民谣|ballad|soft\s+vocal|r\s*&\s*b", brief, re.I))
    genre = "rap" if is_rap else "ballad" if is_ballad else "contemporary pop vocal"
    if is_rap:
        mouth_rule = (
            "Rapid percussive articulation: lips, tongue and jaw stay visibly active through every bar, with forward head rhythm, "
            "crisp plosives and short breaths only at phrase breaks; the mouth never idles in a generic beauty pose while the vocal continues."
        )
    elif is_ballad:
        mouth_rule = (
            "Sustained vowels and soft consonants with clear jaw and lip shapes; take natural breaths at audible phrase gaps, "
            "allow brief relaxed closed lips only during instrumental gaps, and resume the next syllable exactly on the vocal onset."
        )
    else:
        mouth_rule = (
            "Clear natural articulation of consonants, vowels, plosives and breaths; the lips stay visibly connected to each sung syllable "
            "and relax only at explicit phrase gaps or rests."
        )
    subject_lines = [
        "<Subject 1> (S1) is the singer-performer, a clearly adult performer in their mid-twenties, defined by <Picture 1> for facial identity and anatomy. "
        "Preserve the exact face shape, eyes, nose, lips, skin tone, hairstyle, hairline and identifiable features from <Picture 1>.",
    ]
    retention_lines = [
        "<Subject 1> (appears in [Shot 1]): fully_preserved - facial identity, adult age appearance, hairstyle, skin tone and body proportions remain stable; keep natural pores, small asymmetry and subtle micro-expressions.",
    ]
    if has_style:
        subject_lines.append(
            f"<Subject 2> (S2) is the styling and body-language reference defined by {style_ref}. Use its outfit, accessories, makeup language, jewelry and overall styling; "
            "when references conflict, <Picture 1> has priority for face, skull, bone structure, hairline and identity."
        )
        retention_lines.append(
            "<Subject 2> (appears in [Shot 1]): partially_preserved - outfit, accessories, makeup language and styling are retained; facial identity always yields to <Subject 1>."
        )
    else:
        subject_lines.append(
            f"Styling and body language follow {style_ref}; accessories stay minimal around the mouth and jaw so the lip line is never hidden."
        )
        retention_lines.append(
            "Wardrobe and styling (appears in [Shot 1]): fully_preserved - outfit, accessories and silhouette remain continuous, with no jewelry, hair, scarf or microphone covering the lips."
        )
    summary = (
        f"[reference generation, lip-sync music video] A {duration:.1f}-second {aspect} single-take music-video performance by <Subject 1>, "
        f"clearly an adult in their mid-twenties, singing the supplied {genre} song directly to camera. Chest-up medium close-up, face filling about one third of frame height, "
        f"lips unobstructed. Scene brief: {brief}."
    )
    opening = (
        "At 0.00 seconds the performer is already inside the opening vocal state: if the track begins with voice, the first syllable is forming and the lips are already parting; "
        "if the track opens with an instrumental intro or silent lead-in, the lips stay gently closed with a relaxed jaw and a soft anticipatory breath, then begin the first lyric exactly on the vocal onset."
    )
    detailed = (
        f"[Shot 1] From {_ts(0.0)} to {_ts(duration)} ({duration:.1f}s): Single continuous unbroken take, no cuts. {opening} "
        f"Mouth and jaw: {mouth_rule} Keep the camera angle chest-up, the lips visible and the eyeline mostly toward the lens with brief natural glances away on beats. "
        "Micro-expression progression: a subtle brow release on the first phrase, a small nod on the next accent, a calm confident half-smile at a musical lift, then concentrated focus on the final phrase. "
        "Hand rotation across beats: begin with an open relaxed palm near chest level; on the next phrase rotate to a loose half-fist with the knuckles leading; "
        "then unfurl the fingers into a soft upward gesture, with a small wrist turn at the last beat; hands stay below the chin and never touch the lips or cross the face. "
        "Torso, shoulder and head rhythm follow the beat with small, weight-bearing motion while the camera performs a very slow arc or restrained handheld drift; no gimbal-like floating. "
        "Environment progression: soft practical lights breathe slightly behind the performer, haze drifts a little more toward the final third, and a few out-of-focus highlights bloom on accents, "
        "so the room visibly progresses rather than freezing. At the end, the last phonetic mouth shape is still open as if the unfinished phrase could continue; keep eyeline, shoulder angle, "
        "hand position, hair, garment state and light direction ready for seamless continuation in the next segment."
    )
    style_intro = (
        f"{aspect} music-video cinematography, 50mm lens, shallow depth of field, soft practical lighting, natural skin texture with pores and subtle imperfections, "
        "restrained handheld energy, realistic cloth and hair motion, no beauty-filter smoothing."
    )
    constraints = (
        "Continuity constraints: no cuts, transitions, time jumps or scene resets; no identity or wardrobe drift; no beauty-filter smoothing or gimbal-like stabilization; "
        "no subtitles, lyrics captions or watermarks; no new vocal sources. At every seam match the final lip shape, eye line, hand, torso angle, hair, clothing and light to the next segment. "
        "The performer is a consenting adult; keep a natural slightly imperfect human appearance with pores, small asymmetry and micro-expression changes."
    )
    soundscape = (
        "Close, dry lead vocal in the same room as the picture, with clear lip, breath and tongue detail; subtle natural room reflections, "
        "soft cloth movement and small foley on hand accents; no added crowd noise unless requested; clean headroom, no clipping or artefacts."
    )
    music = (
        f"The supplied {genre} song is the single continuous music bed; its tempo, phrasing, instrumental texture and dynamics stay unchanged, "
        "and every visible syllable follows the lead vocal's exact timing."
    )
    sections = [
        "subject_definitions:", *subject_lines, "",
        "summary:", summary, "",
        "retention_analysis:", *retention_lines, "",
        "detailed_description:", style_intro, detailed, constraints, "",
        "overall_soundscape:", soundscape, "",
        "non_diegetic_music:", music,
    ]
    prompt = "\n".join(sections).strip()
    trig = (trigger or "").strip().strip(",")
    if trig and not prompt.startswith(trig):
        prompt = f"{trig}, " + prompt
    negative = (
        "closed mouth while singing, stiff lips, wrong lip sync, lagging lip movement, lip biting, face covered by hand, hair covering mouth, "
        "microphone blocking lips, identity drift, changing hairstyle, changing outfit, face morphing, beauty-filter plastic skin, frozen expression, "
        "cut, jump cut, scene reset, floating gimbal camera, extra fingers, fused fingers, distorted hands, six fingers, flicker, strobing, "
        "subtitles, lyrics captions, watermark, text overlay, lip-sync drift, audio desync"
    )
    if not uncensored:
        negative += ", nsfw, explicit nudity, graphic violence"
    extra = " 时长超过 20 秒请拆段生成，每段不得用尾帧拼接。 " if duration > 20 else " "
    return {
        "prompt": prompt,
        "negative": negative,
        "tags": {"camera": ["slow arc", "restrained handheld"], "lighting": _hits(brief, LIGHT),
                 "style": _hits(brief, STYLE) or ["music video"], "motion": ["lip sync", "micro expressions"],
                 "audio": _hits(brief, AUDIO), "prompt_template": ["mv_lipsync"]},
        "mode": mode, "duration": duration, "uncensored": bool(uncensored),
        "prompt_template": "mv_lipsync",
        "notes": (
            f"已套用「MV 对口型 · 六段式」：明确成年、双图优先级、开场口型、演唱过程、结束仍张着嘴、手部四拍轮换、环境进度与完整禁止项；风格判定 {genre}。"
            + extra
            + "当前 Studio 只传参考图，提示词按「歌曲已作为音频参考」编写；请在后续带音频参考的工作流中附上歌曲。"
            + (f" 当前 LoRA：{lora_label}。" if lora_label else "")
        ),
    }


def _viggle_prompt(idea: str, duration: float) -> Dict[str, Any]:
    duration = max(0.5, min(60.0, float(duration or 5.0)))
    end_ts = _ts(duration)
    raw_direction = (idea or "").strip()
    direction, translation_status = _translate_viggle_brief(raw_direction)
    direction_sentence = (direction if direction.endswith((".", "!", "?")) else direction + ".") if direction else ""
    # Viggle Remake was trained on full six-section descriptions of the *target*
    # film, not short edit commands.  The user's brief is repeated inside every
    # section that decides identity/action so it is rendered as an on-screen
    # fact rather than a request to be ignored.
    target_fact = (
        "Target film, written as on-screen fact: " + direction_sentence
        if direction else
        "The target film follows the complete scene, appearance and performance of <Video 1> from the first frame to the last, with only the performer replaced by <Subject 1>."
    )
    look_clause = (
        " The target film explicitly specifies this appearance and performance: " + direction_sentence
        if direction else ""
    )
    subject_lines = [
        "<Subject 1> is the replacement adult performer defined by <Picture 1>, appearing in the main performer's "
        "place in <Video 1> from the first frame to the last. Facial identity, face shape, forehead, eyebrows, eyes, "
        "nose, lips, skin tone, hairstyle, hair color, hairline, body proportions and visible wardrobe, including "
        "every visible garment and accessory, come from <Picture 1>.<LOOK_CLAUSE> <Subject 1> is clearly an adult "
        "and remains the same person in every frame.".replace("<LOOK_CLAUSE>", look_clause),
        "<Subject 2> is the original performer in <Video 1>. Body pose, head turns, gaze, blinking, mouth movement, "
        "facial expression rhythm, hand positions, gestures, weight shifts and overall performance timing are "
        "retained; the original performer's face, hair, hairline and skin features are replaced and are not kept.",
        "<Video 1> is the source video and the complete reference for shot structure, cuts, camera position, camera "
        "movement, framing, subject placement and scale, timing, background, set, props, lighting and atmosphere.",
        "<Audio 1> is the synchronized soundtrack of <Video 1>, reused as the complete final audio track.",
    ]
    summary = (
        "[video editing + audio reuse] The target video is a live-action remake of <Video 1>. The original shot "
        "structure, camera, framing, blocking, gesture rhythm, timing, background, props, lighting, color palette "
        "and atmosphere are preserved; the main performer is replaced entirely by <Subject 1> from <Picture 1>. "
        + target_fact + " <Subject 1> performs with the same movements as <Subject 2>. The original performer's "
        "face, hair and personal styling are removed completely and do not appear in the target video."
    )
    retention_lines = [
        "<Video 1> (shot structure, camera, framing, timing, background, props, lighting): fully_preserved - "
        "composition, head-and-body placement, background elements, props, weather, color and light sources stay "
        "as in <Video 1> unless explicitly changed by the target film description.",
        "<Subject 1> (appears throughout every shot): attribute_transfer - the facial identity, hairstyle, hair "
        "color, hairline, skin tone, body build and visible costume of <Picture 1> are transferred onto the main "
        "performer in <Video 1>." + look_clause + " The original performer's face, hair and personal styling are "
        "removed and must not return after a blink, turn, occlusion or cut.",
        "<Subject 2> (appears throughout every shot): motion_preserved - head movement, gaze, expression timing, "
        "mouth shapes, gesture, posture, body sway and screen position remain synchronized to the source.",
        "<Audio 1>: fully_copy - the source soundtrack is reused on its original timeline, including ambience, "
        "dialogue, music and incidental sounds already present in <Audio 1>.",
    ]
    detailed = (
        "The target video keeps the realistic live-action cinematography, lens character, depth of field, natural "
        "skin texture, film grain, color grading and lighting direction of <Video 1>. " + target_fact + " The main "
        "performer is always <Subject 1> from <Picture 1>, with the facial structure, hair and visible costume shown "
        "there" + (", and with the target look and styling described above" if direction else "") + "; the original "
        "performer never appears.\n\n"
        f"[Shot 1] From 00:00.000 to {end_ts} ({duration:.2f}s): <Subject 1> is present from the first frame. "
        + target_fact + " <Subject 1> performs the same head turns, eye movements, blinking, breathing, facial "
        "micro-expressions, mouth shapes, hand positions, gestures, posture changes and timing as <Subject 2> in "
        "<Video 1>, at the same screen position and scale. The new hair, styling, clothing, accessories, face "
        "shape and skin tone remain continuous frame to frame. When the performer is briefly hidden by a "
        "foreground object, hair or another person, the hidden region remains locked to <Subject 1>'s appearance "
        "once visible again. All other people, animals, objects, backgrounds and lighting retain their source "
        "appearance and motion."
    )
    soundscape = (
        "<Audio 1> is reused in full as the final soundtrack on its original timeline. Its original spatial "
        "ambience, room tone, foley, voices, dialogue and music are kept with their original timing and character; "
        "no unrelated ambience or extra spoken lines are added."
    )
    sections = [
        "subject_definitions:", *subject_lines, "",
        "summary:", summary, "",
        "retention_analysis:", *retention_lines, "",
        "detailed_description:", detailed, "",
        "overall_soundscape:", soundscape, "",
        "non_diegetic_music:", "N/A",
    ]
    base = "\n".join(sections).strip()
    return {
        "prompt": base,
        "negative": (
            "identity mismatch, deformed face, extra limbs, duplicated subject, frozen motion, wrong subject, "
            "flicker, jitter, morphing, blurred face, watermark, subtitles"
        ),
        "tags": {"template": ["viggle_swap"], "camera": [], "lighting": [], "style": [], "motion": [], "audio": []},
        "mode": "viggle",
        "duration": duration,
        "uncensored": True,
        "camera": {"applied": False, "title": "", "motion": ""},
        "translation_status": translation_status,
        "notes": (
            (
                "已将中文想法自动译为英文（MyMemory 机器翻译，需联网）并写入六段式成片描述；正文可直接编辑。"
                if translation_status == "translated" else
                "机器翻译暂不可用，已保留中文原文；Viggle 对中文指令跟随较弱，建议把正向提示词里的中文改成英文描述，或稍后重试生成。"
                if translation_status == "not_translated" and raw_direction else
                "已套用 Viggle「六段式成片描述」：把你的想法写成目标成片里看得见的事实，源视频负责动作、镜头、构图与节奏，"
            )
            + "建议写清“谁、长什么样、穿什么、在做什么”，例如“一位深棕色长卷发女子穿着红色高领上衣，坐在面馆桌前低头微笑，然后抬眼看橘猫”。"
            "原始人物会被整体替换，不只是换脸；先用 0.5MP 出样，满意后在工作台做 RelayVSR 2× 超分与补帧。"
        ),
    }


def enhance(idea: str, mode: str = "t2v", duration: float = 5.0,
            uncensored: bool = True, ref_count: int = 0,
            trigger: str = "", lora_label: str = "",
            camera_title: str = "", camera_motion: str = "",
            prompt_template: str = "", width: int = 0, height: int = 0) -> Dict[str, Any]:
    idea = _clean(idea)
    camera_motion = _clean(camera_motion)
    camera_title = _clean(camera_title)
    mode = mode if mode in {"t2v", "i2v", "ref", "replace", "viggle"} else "t2v"
    if mode == "viggle":
        return _viggle_prompt(idea, duration)
    cams = _hits(idea, CAMERA)
    lights = _hits(idea, LIGHT)
    styles = _hits(idea, STYLE)
    motions = _hits(idea, MOTION)
    audios = _hits(idea, AUDIO)
    dur_key = f"{int(round(duration))}s"
    shot = SHOT_BY_DURATION.get(dur_key, "one continuous cinematic shot")
    tags = {
        "camera": cams, "lighting": lights, "style": styles,
        "motion": motions, "audio": audios,
    }

    if camera_motion:
        # Camera Motion LoRA's documented order:
        # camera motion, [subject/action], [scene], [camera move], [lighting/style], [quality]
        trig = (trigger or "camera motion").strip().strip(",")
        subject = idea
        if trig:
            subject = re.sub(
                r"^" + re.escape(trig) + r"[\s,，:：]*", "", subject,
                flags=re.IGNORECASE,
            ).strip()
        explicit_lights = _hits(idea, LIGHT)
        explicit_styles = _hits(idea, STYLE)
        explicit_audio = _hits(idea, AUDIO)
        tail: List[str] = []
        tail.extend(explicit_lights[:2])
        if not explicit_lights:
            tail.append("cinematic lighting")
        tail.extend(explicit_styles[:2])
        if not explicit_styles:
            tail.append("photorealistic cinematic detail, shallow depth of field")
        tail.extend([
            "natural coherent motion",
            ", ".join(explicit_audio[:2]) if explicit_audio else "natural ambient sound",
            "24fps", "4k, high quality",
        ])
        parts = [trig]
        if subject:
            parts.append(subject)
        parts.append(camera_motion)
        prompt = ", ".join([p for p in parts if p] + tail)
        camera_tags = dict(tags)
        camera_tags["camera"] = [camera_motion]
        camera_tags["camera_motion"] = [camera_motion]
        camera_tags["camera_preset"] = [camera_title] if camera_title else []
        return {
            "prompt": prompt,
            "negative": (
                "low quality, blurry, out of focus, distorted anatomy, deformed hands, extra limbs, "
                "extra fingers, fused fingers, duplicate person, identity drift, face morphing, flicker, "
                "jitter, strobing, watermark, logo, subtitles, text overlay, black borders, wrong aspect ratio, "
                "audio desync, clipped audio, harsh compression artifacts"
                + ("" if uncensored else ", nsfw, explicit nudity, graphic violence")
            ),
            "tags": camera_tags,
            "mode": mode,
            "duration": duration,
            "uncensored": bool(uncensored),
            "camera": {"applied": True, "title": camera_title, "motion": camera_motion},
            "notes": (
                f"已套用运镜配置「{camera_title or camera_motion}」，按 Camera Motion LoRA 推荐顺序生成："
                f"触发词 {trig} → 主体/动作 → 场景 → 运镜 → 光影/风格 → 质量。"
                "可继续编辑提示词；建议运镜 LoRA 强度 0.8–1.0。"
                + (f" 当前 LoRA：{lora_label}。" if lora_label else "")
            ),
        }

    prompt_template = normalize_prompt_template(prompt_template)
    if prompt_template == "anti_collapse":
        return _anti_collapse_prompt(
            idea=idea, mode=mode, duration=duration, ref_count=ref_count,
            width=width, height=height, trigger=trigger,
            lora_label=lora_label, uncensored=uncensored,
        )
    if prompt_template == "wushu":
        return _wushu_action_prompt(
            idea=idea, mode=mode, duration=duration, ref_count=ref_count,
            width=width, height=height, trigger=trigger,
            lora_label=lora_label, uncensored=uncensored,
        )
    if prompt_template == "replacement":
        return _replacement_six_prompt(
            idea=idea, mode=mode, duration=duration, ref_count=ref_count,
            width=width, height=height, trigger=trigger,
            lora_label=lora_label, uncensored=uncensored,
        )
    if prompt_template == "mv_lipsync":
        return _mv_lipsync_prompt(
            idea=idea, mode=mode, duration=duration, ref_count=ref_count,
            width=width, height=height, trigger=trigger,
            lora_label=lora_label, uncensored=uncensored,
        )

    # If the user wrote a full English sentence, keep it as the spine.
    english = bool(re.search(r"[A-Za-z]{4,}\s+[A-Za-z]{3,}", idea)) and not re.search(r"[\u4e00-\u9fff]", idea)
    if not cams:
        cams = ["slow dolly-in" if mode in {"t2v", "i2v"} else "slow orbit shot"]
    if not lights:
        lights = ["cinematic natural lighting with soft rim light"]
    if not styles:
        styles = ["photorealistic cinematic footage, 35mm lens, shallow depth of field"]
    if not motions:
        # Never replace a concrete Chinese brief with a generic "subject moves"
        # sentence: that used to bury (and effectively lose) the user's story.
        motions = [idea] if idea else ["the subject moves naturally with coherent weight and momentum"]
    has_dialogue = bool(_DIALOGUE_RE.search(idea))
    mandarin_dialogue = has_dialogue and bool(_MANDARIN_RE.search(idea) or _contains_cjk(idea))
    if not audios:
        if mandarin_dialogue:
            audios = ["clear spoken Mandarin Chinese dialogue with accurate lip-sync, expressive vocal performance and clean room tone"]
        else:
            audios = ["subtle natural ambience and room tone, soft wind, no music unless it fits the scene"]
    elif mandarin_dialogue:
        audios = ["clear spoken Mandarin Chinese dialogue with accurate lip-sync and expressive vocal performance"] + audios

    motion_text = "; ".join(motions[:4])
    cam_text = ", ".join(cams[:3])
    light_text = ", ".join(lights[:3])
    style_text = ", ".join(styles[:3])
    audio_text = ", ".join(audios[:3])

    if mode == "t2v":
        if english:
            prompt = (
                f"{shot.capitalize()} of {idea}. "
                f"Subject and action: {motion_text}. {style_text}. Camera: {cam_text}. "
                f"Lighting: {light_text}. Natural physics, coherent motion, detailed textures, "
                f"strong composition, 24fps, high detail. Audio: {audio_text}."
            )
        elif idea:
            # H3's text encoder is multilingual. For a non-English brief, put the
            # full concrete story FIRST instead of appending it after boilerplate.
            prompt = (
                f"{shot.capitalize()} lasting about {max(1, int(round(duration)))} seconds. "
                f"Follow this scene, character performance and dialogue in order: {idea} "
                f"{style_text}. Camera: {cam_text}. Lighting: {light_text}. "
                f"Natural physics, coherent motion, detailed textures, strong composition, 24fps, high detail. "
                f"Audio: {audio_text}."
            )
        else:
            # The API rejects an empty T2V brief before reaching here; this is
            # only a safe deterministic fallback for direct library calls.
            prompt = (
                f"{shot.capitalize()} of a cinematic scene. {style_text}. Camera: {cam_text}. "
                f"Lighting: {light_text}. Natural physics, coherent motion, 24fps, high detail. Audio: {audio_text}."
            )
    elif mode == "i2v":
        prompt = (
            f"Start from the provided first frame. {motion_text.capitalize()}. "
            f"Preserve the subject's identity, face, hairstyle, clothing, composition, color palette and lighting "
            f"from the first frame. {style_text}. Camera: {cam_text}. Lighting: {light_text}. "
            f"Natural physics and coherent temporal motion, no identity drift, 24fps. Audio: {audio_text}."
        )
        if idea:
            prompt += f" Scene intent: {idea}."
    elif mode == "ref":
        prompt = (
            f"Use the reference images as identity and style guides ({ref_count or 1} reference image(s) supplied). "
            f"<Picture 1> is the primary character identity reference: preserve the face, hairstyle, body proportions "
            f"and overall look of <Picture 1>. {motion_text.capitalize()}. "
            f"{style_text}. Camera: {cam_text}. Lighting: {light_text}. "
            f"Natural physics, coherent motion, detailed skin and fabric, no identity drift, 24fps. Audio: {audio_text}."
        )
        if idea:
            prompt += f" Action and scene: {idea}."
    else:  # replace
        scene_ref = "<Picture 2>" if ref_count >= 2 else "the scene"
        prompt = (
            f"<Picture 1> is the identity reference for the main character. {scene_ref} is the scene and composition reference. "
            f"Replace the original person in {scene_ref} with the person from <Picture 1>, preserving the face shape, "
            f"hairstyle, body proportions and recognizable identity of <Picture 1>, while matching the pose, camera angle, "
            f"lens, lighting, background and action of {scene_ref}. {motion_text.capitalize()}. "
            f"Seamless compositing, consistent shadows and contact points, natural motion, detailed skin texture, "
            f"no identity drift, no flicker, 24fps. Camera: {cam_text}. Lighting: {light_text}. Audio: {audio_text}."
        )
        if idea:
            prompt += f" Additional direction: {idea}."

    negative = (
        "low quality, blurry, out of focus, distorted anatomy, deformed hands, extra limbs, extra fingers, "
        "fused fingers, duplicate person, identity drift, face morphing, flicker, jitter, strobing, "
        "watermark, logo, subtitles, text overlay, black borders, wrong aspect ratio, audio desync, "
        "clipped audio, harsh compression artifacts"
    )
    if not uncensored:
        negative += ", nsfw, explicit nudity, graphic violence"

    trig = (trigger or "").strip().strip(",")
    if trig:
        head = prompt[:max(len(trig) + 12, 80)].lower()
        if not re.search(r"(?<![a-z0-9_])" + re.escape(trig.lower()) + r"(?![a-z0-9_])", head):
            prompt = trig + ", " + prompt

    tags = {
        "camera": cams, "lighting": lights, "style": styles,
        "motion": motions, "audio": audios,
    }
    notes = (
        "本地提示词导演已生成；可直接编辑后提交。无审查开关只移除审查型负面词，不改变模型权重能力。"
        + (f" 已按「{lora_label or trig}」要求把触发词 {trig} 放在开头。" if trig else "")
    )
    if mode == "t2v" and mandarin_dialogue and duration <= 6:
        notes += " 注意：当前是约 5–6 秒的单镜头，容纳不了多轮对白或完整小短剧；需要完整剧情请拆成多段，或至少选更长时长后检查表演是否完整。"
    elif mode == "t2v" and not english and idea and duration <= 6 and len(re.findall(r"[\u4e00-\u9fff]", idea)) > 50:
        notes += " 注意：当前是约 5–6 秒的单镜头，剧情较长时只能呈现其中一部分；完整小短剧建议拆成多段依次生成。"
    return {
        "prompt": prompt,
        "negative": negative,
        "tags": tags,
        "mode": mode,
        "duration": duration,
        "uncensored": bool(uncensored),
        "notes": notes,
    }
