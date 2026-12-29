"""Validate generated H3 workflows against the live ComfyUI object_info schema.

Usage: python validate_workflows.py [--url http://127.0.0.1:8188]
Exits non-zero when a node, required input, enum value, or link type is invalid.
This catches graph/API mismatches before spending GPU time on a render.
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import server  # noqa: E402

PRIMITIVES = {"INT", "FLOAT", "STRING", "BOOLEAN"}
TYPE_ALIASES = {"COMBO": "COMBO"}
WARNINGS: List[str] = []
STRICT_LORAS = False


def spec_options(spec: Any) -> Optional[List[str]]:
    """Return allowed values for a COMBO / enum / dynamic combo, else None."""
    if not isinstance(spec, list) or not spec:
        return None
    kind = spec[0]
    if isinstance(kind, list):
        return list(kind)
    meta = spec[1] if len(spec) > 1 and isinstance(spec[1], dict) else {}
    if kind == "COMBO":
        return [o if isinstance(o, str) else o.get("key") for o in meta.get("options", [])]
    if kind == "COMFY_DYNAMICCOMBO_V3":
        return [o.get("key") for o in meta.get("options", [])]
    return None


def is_link(value: Any) -> bool:
    return isinstance(value, list) and len(value) == 2 and isinstance(value[0], str) and isinstance(value[1], int)


def validate_link(graph: Dict[str, Any], info: Dict[str, Any], src: List[Any], expected: str) -> List[str]:
    errs: List[str] = []
    node_id, slot = src
    if node_id not in graph:
        return [f"link source node {node_id} does not exist"]
    cls = graph[node_id]["class_type"]
    node_info = info.get(cls)
    if not node_info:
        return [f"link source class {cls} has no object_info"]
    outputs = node_info.get("output") or []
    if slot < 0 or slot >= len(outputs):
        return [f"link source {cls}#{node_id} slot {slot} out of range (outputs={outputs})"]
    actual = outputs[slot]
    if expected in PRIMITIVES or expected in ("COMBO", "COMFY_DYNAMICCOMBO_V3", "COMFY_AUTOGROW_V3"):
        return errs
    if actual != expected and "*" not in (actual, expected):
        errs.append(f"link type mismatch: {cls}#{node_id}[{slot}] is {actual!r}, target wants {expected!r}")
    return errs


def validate_value(node_label: str, key: str, spec: Any, value: Any, graph: Dict[str, Any], info: Dict[str, Any]) -> List[str]:
    errs: List[str] = []
    is_autogrow = isinstance(spec, list) and spec and spec[0] == "COMFY_AUTOGROW_V3"
    if is_autogrow:
        # Nested autogrow inputs are represented in the graph as dotted keys.
        if not is_link(value):
            return [f"{node_label}.{key}: autogrow input must be a link, got {value!r}"]
        template = spec[1].get("template", {}).get("input", {}).get("required", {})
        nested_spec = next(iter(template.values())) if template else ["IMAGE", {}]
        return validate_link(graph, info, value, nested_spec[0])
    kind = spec[0] if isinstance(spec, list) and spec else None
    if isinstance(kind, list) or kind == "COMBO" or kind == "COMFY_DYNAMICCOMBO_V3":
        allowed = spec_options(spec)
        if value not in allowed:
            errs.append(f"{node_label}.{key}: value {value!r} not in allowed {allowed}")
        return errs
    if kind in PRIMITIVES:
        ok = {
            "INT": isinstance(value, int) and not isinstance(value, bool),
            "FLOAT": isinstance(value, (int, float)) and not isinstance(value, bool),
            "STRING": isinstance(value, str),
            "BOOLEAN": isinstance(value, bool),
        }[kind]
        if not ok:
            errs.append(f"{node_label}.{key}: expected {kind}, got {type(value).__name__} {value!r}")
        meta = spec[1] if len(spec) > 1 and isinstance(spec[1], dict) else {}
        if ok and kind in ("INT", "FLOAT"):
            if "min" in meta and value < meta["min"]:
                errs.append(f"{node_label}.{key}: {value} < min {meta['min']}")
            if "max" in meta and value > meta["max"]:
                errs.append(f"{node_label}.{key}: {value} > max {meta['max']}")
        return errs
    # A typed input such as MODEL/CLIP/IMAGE/etc. must be a link.
    if not is_link(value):
        errs.append(f"{node_label}.{key}: expected link of type {kind}, got {value!r}")
        return errs
    return validate_link(graph, info, value, kind)


def validate_workflow(name: str, graph: Dict[str, Any], info: Dict[str, Any]) -> List[str]:
    errors: List[str] = []
    for node_id, node in graph.items():
        cls = node["class_type"]
        label = f"{name}:{node_id}({cls})"
        if cls not in info:
            errors.append(f"{label}: class not installed in ComfyUI")
            continue
        schema = info[cls]["input"]
        required = schema.get("required", {})
        optional = schema.get("optional", {})
        inputs = node.get("inputs", {})
        allowed = {}
        allowed.update(optional)
        allowed.update(required)
        for key, spec in optional.items():
            if isinstance(spec, list) and spec and spec[0] == "COMFY_AUTOGROW_V3":
                for nested_key in list(inputs.keys()):
                    if nested_key.startswith(key + "."):
                        allowed[nested_key] = spec
        for key, value in inputs.items():
            if key not in allowed:
                errors.append(f"{label}: unknown input '{key}' (allowed: {sorted(allowed)})")
                continue
            spec = allowed[key]
            # Uploaded image names are added to LoadImage's enum only after
            # /upload/image; accept any non-empty string here.
            if cls == "LoadImage" and key == "image" and isinstance(value, str) and value.strip():
                continue
            # A catalog adapter whose download has not finished yet is absent
            # from ComfyUI's enum. Report it as pending, not as a schema bug.
            if cls == "LoraLoaderModelOnly" and key == "lora_name" and isinstance(value, str):
                options = spec[0] if isinstance(spec, list) and spec and isinstance(spec[0], list) else []
                if value not in options:
                    msg = f"{label}: LoRA file not available yet -> {value}"
                    if STRICT_LORAS:
                        errors.append(msg)
                    else:
                        WARNINGS.append(msg)
                    continue
            if isinstance(spec, list) and spec and spec[0] == "COMFY_AUTOGROW_V3":
                errors.extend(validate_value(label, key, spec, value, graph, info))
            else:
                errors.extend(validate_value(label, key, spec, value, graph, info))
        for key in required:
            if key not in inputs:
                errors.append(f"{label}: missing required input '{key}'")
        # SaveVideo.format is a nested dynamic combo: validate the top-level
        # codec value against the codec choices of the selected format.
        if cls == "SaveVideo" and "format" in inputs:
            fmt_spec = required["format"]
            fmeta = fmt_spec[1]
            selected = next((o for o in fmeta.get("options", []) if o.get("key") == inputs["format"]), None)
            if selected:
                codec_spec = selected.get("inputs", {}).get("required", {}).get("codec")
                if codec_spec is not None:
                    allowed_codecs = spec_options(codec_spec)
                    if inputs.get("codec") not in allowed_codecs:
                        errors.append(f"{label}: codec {inputs.get('codec')!r} not valid for format {inputs['format']!r} (allowed {allowed_codecs})")
    return errors


def build_cases() -> List[tuple[str, Dict[str, Any], List[str]]]:
    base: Dict[str, Any] = {
        "prompt": "A cinematic shot of a red fox walking through fresh snow at sunrise, soft golden light, slow dolly forward.",
        "negative": "low quality, blurry, distorted, watermark, text, flicker",
        "width": 1344, "height": 768, "frames": 124, "seed": 424242,
        "steps": 8, "cfg": 1.0, "sampler_name": "res_multistep", "scheduler": "simple",
        "lora_name": "", "lora_strength": 1.0, "ref_image_size": "match",
    }
    cases: List[tuple[str, Dict[str, Any], List[str]]] = []
    cases.append(("t2v-default", {**base, "mode": "t2v"}, []))
    cases.append(("i2v-first", {**base, "mode": "i2v"}, ["h3_validation_first.png"]))
    cases.append(("i2v-first-last", {**base, "mode": "i2v"}, ["h3_validation_first.png", "h3_validation_last.png"]))
    cases.append(("ref-realism", {**base, "mode": "ref", "lora_name": "h3-realism-people-t2v-i2v-r2v.safetensors", "lora_strength": 0.8,
                                   "turbo_family": "ref2v", "steps": 8, "sampler_name": "res_multistep", "scheduler": "simple"},
                  ["h3_validation_identity.png", "h3_validation_scene.png"]))
    cases.append(("replace-character-swap", {**base, "mode": "replace", "lora_name": "h3_character_swap_v1.5.safetensors", "lora_strength": 1.0,
                                              "turbo_family": "fl2v", "steps": 8, "sampler_name": "er_sde", "scheduler": "normal"},
                  ["h3_validation_identity.png", "h3_validation_target.png"]))
    cases.append(("t2v-no-turbo", {**base, "mode": "t2v", "turbo_family": "none", "steps": 30, "sampler_name": "euler", "scheduler": "simple"}, []))
    cases.append(("camera-t2v-1000", {**base, "mode": "t2v", "lora_name": "camera_motion_h3_lora_v1_1000_pruned.safetensors",
                                       "lora_strength": 0.9, "turbo_family": "fl2v", "steps": 8,
                                       "sampler_name": "res_multistep", "scheduler": "simple"}, []))
    cases.append(("camera-i2v-3000", {**base, "mode": "i2v", "lora_name": "camera_motion_h3_lora_v1_3000_pruned.safetensors",
                                       "lora_strength": 1.0, "turbo_family": "fl2v", "steps": 8,
                                       "sampler_name": "res_multistep", "scheduler": "simple"}, ["h3_validation_first.png"]))
    # Every catalog adapter must produce a schema-valid graph for every mode it claims.
    catalog = json.loads((HERE / "lora_catalog.json").read_text(encoding="utf-8"))["loras"]
    for filename, meta in catalog.items():
        for mode in meta.get("modes", []):
            use_ref = mode in ("ref", "replace")
            params = {**base, "mode": mode, "lora_name": filename, "lora_strength": float(meta.get("strength", 1.0)),
                      "steps": int(meta.get("steps", 8)),
                      "sampler_name": meta.get("sampler") or "res_multistep",
                      "scheduler": meta.get("scheduler") or "simple",
                      "turbo_family": meta.get("turbo") or ("ref2v" if use_ref else "fl2v")}
            images = ["h3_validation_identity.png", "h3_validation_scene.png"] if use_ref else ([] if mode == "t2v" else ["h3_validation_first.png"])
            cases.append((f"catalog:{meta.get('label', filename)}:{mode}", params, images))
    return cases


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8188")
    parser.add_argument("--dump", default="")
    parser.add_argument("--strict-loras", action="store_true", help="treat catalog LoRA files not yet visible to ComfyUI as errors")
    args = parser.parse_args()
    global STRICT_LORAS
    STRICT_LORAS = args.strict_loras
    with urllib.request.urlopen(args.url.rstrip("/") + "/object_info", timeout=30) as resp:
        info = json.loads(resp.read().decode("utf-8"))
    all_errors: List[str] = []
    built: Dict[str, Any] = {}
    for name, params, images in build_cases():
        graph = server.build_workflow(params, "validate/" + name.replace(":", "-"), images)
        # build_workflow returns API prompt dict directly; make sure no UI-only wrapper slipped in.
        assert all(isinstance(v, dict) and "class_type" in v for v in graph.values())
        built[name] = {"params": params, "images": images, "graph": graph}
        errors = validate_workflow(name, graph, info)
        print(f"[{'OK' if not errors else 'FAIL'}] {name}: {len(graph)} nodes, {sum(1 for n in graph.values() if n['class_type']=='LoraLoaderModelOnly')} LoRA node(s)")
        all_errors.extend(errors)
    # Print the sampler list once so missing sampler names are diagnosable.
    samplers = info.get("KSamplerAdvanced", {}).get("input", {}).get("required", {}).get("sampler_name", [[]])[0]
    print("Available samplers:", ", ".join(samplers) if isinstance(samplers, list) else samplers)
    if args.dump:
        Path(args.dump).write_text(json.dumps(built, ensure_ascii=False, indent=2), encoding="utf-8")
    if WARNINGS:
        print(f"\n{len(WARNINGS)} pending warning(s):")
        for warning in WARNINGS:
            print(" -", warning)
    if all_errors:
        print(f"\n{len(all_errors)} ERROR(S):")
        for err in all_errors:
            print(" -", err)
        return 1
    print(f"\nAll {len(built)} workflows passed live schema validation.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
