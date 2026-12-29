# -*- coding: utf-8 -*-
"""Build the 55-entry Camera Motion preset library from the local guide.

Source: ../docs/camera-motion-guide.md (copied from the LoRA author's guide).
Run:    python build_camera_presets.py
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent
GUIDE = ROOT.parent / "docs" / "camera-motion-guide.md"
OUT = ROOT / "camera_presets.json"

CATEGORY_RANGES = [
    (12, "push", "推近 · Push-in"),
    (18, "pull", "拉远 · Pull-back"),
    (22, "pushpull", "推拉结合 · Push / Pull"),
    (28, "orbit", "环绕 · Orbit"),
    (36, "tracking", "跟随 · Tracking"),
    (44, "aerial", "航拍 · Aerial"),
    (48, "crane", "升降 · Crane"),
    (51, "pan", "横摇 / 滑轨 · Pan"),
    (55, "closeup", "特写 · Close-up"),
]

# Sequential indices 1..55 in document order. These are concise camera-move
# clauses extracted from the guide's full English templates so the subject and
# scene can be replaced cleanly by the user's own idea.
MOTIONS = [
    "slow push-in to medium shot transitioning to slight pull-back as the subject falls",
    "slow push-in combined with a subtle lateral tracking move following the fighters' footwork",
    "slow push-in with slight orbit around the fighters",
    "slow push-in to tight close-up on the neck grab",
    "slow push-in dolly moving forward as the fighting intensifies from striking to grappling",
    "slow push-in to close-up then dramatic pull-back to wide reveal",
    "slow push-in and low-angle tracking shot with a slight tilt-down toward the feet then pull-back to a wide two-shot",
    "aggressive push-in dolly zoom from wide to extreme close-up",
    "slow push-in through foreground willow leaves transitioning to extreme close-up",
    "slow push-in dolly glide across the diorama surface revealing each season transition",
    "rising upward through a dense urban canyon then orbiting around a central skyscraper, dramatic tilt-up combined with aerial orbit and push-in toward the building facade",
    "dynamic handheld camera with slight push-in following the action",
    "slow pull-back combined with gentle orbit around the fighters revealing the full scale of the environment",
    "slow dramatic pull-back from a tight close-up to a wide establishing shot revealing the full environment",
    "dynamic tracking shot with low-angle close-up on the wheels then pulling back to follow the ascent",
    "aerial drone descent with smooth downward tilt and forward tracking through the central void",
    "aerial drone pull-back revealing the full scale of the bridge and skyline with smooth ascending reveal motion",
    "slow forward dolly push-in then cut to a static wide aerial drone shot",
    "slow push-in transitioning to a tighter two-shot with slight orbit",
    "slow pull-back revealing the wider environment then a subtle push-in",
    "slow push-in to close-up then dramatic pull-back to wide reveal",
    "aerial drone pull-back ascending reveal shot from close-up to wide vista",
    "slow smooth orbit around the pair from left to right",
    "slow orbiting camera around the fighters with subtle push-in and pull-back",
    "slow orbit around the subjects with subtle push-in",
    "aerial tracking shot following the subject with smooth gimbal glide and slight push-in",
    "dynamic tracking shot with lateral pan and speed blur",
    "dynamic pull-back from close-up to wide establishing shot revealing the full environment",
    "dynamic handheld camera with push-in and slight tracking following the action",
    "slow lateral tracking shot from left to right",
    "dynamic handheld camera with slight push-in following the action",
    "handheld tracking shot transitioning to high-angle drone pull-back orbit",
    "handheld camera with slight shake moving between scenes",
    "close-up push-in transitioning to tracking shot following from behind then cutting to a static medium shot",
    "handheld tracking shot following the subject then tilting up to macro on the stalactite",
    "tracking/dolly push-in following the army from behind",
    "aerial drone descending over cloud-wrapped ridges, then slow aerial push-in, water-level tracking and a static wide",
    "aerial drone tracking shot following the bird then tilting down to a narrow mountain path",
    "aerial drone pull-back ascending reveal shot from close-up to wide vista",
    "descending aerial drone and forward tracking shot revealing the scene",
    "rising upward through a dense urban canyon then orbiting around a central skyscraper, dramatic tilt-up combined with aerial orbit and push-in toward the building facade",
    "aerial drone pull-back revealing the full scale of the bridge and skyline with smooth ascending reveal motion",
    "aerial tracking shot following the subject with smooth gimbal glide and slight push-in",
    "aerial drone pull-back ascending reveal shot from close-up to wide vista",
    "rising upward through a dense urban canyon then orbiting around a central skyscraper, dramatic tilt-up combined with aerial orbit and push-in toward the building facade",
    "slow push-in and low-angle tracking shot with dolly-in, tilt-down to feet then pull-back to wide two-shot",
    "aerial drone descent with smooth downward tilt and forward tracking",
    "dynamic tracking shot with low-angle close-up on the wheels then pulling back to follow",
    "slow push-in with slight pan-right and cinematic gimbal glide toward the fighters",
    "slow gimbal glide forward with subtle push-in and slight pan right across the room",
    "slow gimbal glide forward and gentle pan right across the detailed tabletop scene",
    "smooth pull-back revealing wider scene then rapid motion blur tracking the dragonfly",
    "slow push-in through foreground willow leaves transitioning to extreme close-up",
    "slow push-in to tight close-up then pull-back to medium two-shot, handheld feel with subtle drift",
    "close-up tilting up to macro on the stalactite",
]

BLOCK_RE = re.compile(
    r"\*\*(\d+)\.\s*(.+?)\*\*\s*（(.*?)）\s*\n+```[^\n]*\n(.*?)```",
    re.S,
)


def category_for(index: int) -> Dict[str, Any]:
    prev = 0
    for end, slug, label in CATEGORY_RANGES:
        if index <= end:
            return {"slug": slug, "label": label, "start": prev + 1}
        prev = end
    raise ValueError(f"preset index out of range: {index}")


def build() -> Dict[str, Any]:
    text = GUIDE.read_text(encoding="utf-8")
    blocks = BLOCK_RE.findall(text)
    if len(blocks) != 55:
        raise ValueError(f"expected 55 guide blocks, found {len(blocks)}")
    if len(MOTIONS) != len(blocks):
        raise ValueError("MOTIONS count does not match guide blocks")

    presets: List[Dict[str, Any]] = []
    categories: Dict[str, Dict[str, Any]] = {}
    for i, ((local_number, title, tags_raw, original), motion) in enumerate(
        zip(blocks, MOTIONS), start=1
    ):
        cat = category_for(i)
        local_index = i - cat["start"] + 1
        if int(local_number) != local_index:
            raise ValueError(
                f"guide numbering mismatch at #{i}: {local_number} != {local_index}"
            )
        original_prompt = " ".join(original.split())
        if not original_prompt.lower().startswith("camera motion,"):
            raise ValueError(f"guide prompt #{i} is missing the camera motion trigger")
        title = " ".join(title.split())
        tags = [x.strip() for x in re.split(r"[/／、,，]", tags_raw) if x.strip()]
        preset_id = f"cam-{cat['slug']}-{local_index:02d}"
        entry = {
            "id": preset_id,
            "index": i,
            "localIndex": local_index,
            "category": cat["slug"],
            "categoryLabel": cat["label"],
            "title": title,
            "tags": tags,
            "motion": motion,
            "originalPrompt": original_prompt,
        }
        presets.append(entry)
        bucket = categories.setdefault(
            cat["slug"],
            {"id": cat["slug"], "label": cat["label"], "count": 0},
        )
        bucket["count"] += 1

    return {
        "version": 1,
        "source": "docs/camera-motion-guide.md",
        "sourceSha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "trigger": "camera motion",
        "loraStrengthRange": [0.8, 1.0],
        "count": len(presets),
        "categories": list(categories.values()),
        "presets": presets,
    }


def main() -> None:
    data = build()
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"wrote {OUT} ({data['count']} presets, {len(data['categories'])} categories)")
    for cat in data["categories"]:
        print(f"  {cat['id']:<9} {cat['count']:>2}  {cat['label']}")


if __name__ == "__main__":
    main()
