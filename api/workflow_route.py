"""A saved workflow's route in one line for the AI (list_workflows): its passes in the order they run,
each with what it does (makes a base, edits a picture, a video from a picture, a sound, a 3D model), the
model file it draws with and its LoRAs, the part of a split it runs, its redraw strength, an enlargement
before it and the control models patched in, then the picture nodes after the samplers and what a video,
sound or 3D flow puts out. So an AI picking a card sees "one pass" from "base, then a Tile redraw on a
second model" without opening it. Read by workflow_flow.py, the same reading the workflow page
(web/modules/recipe_flow.js) and Current node (node_context.py) share: split samplers, subgraphs,
switches, Power Lora Loader rows, videos. Widget names come from ComfyUI's node types (`names` in tests)."""

import re

from .workflow_flow import read_flow

LOADER_VALUE = re.compile(r"\.(safetensors|ckpt|pt|pth|bin|gguf|sft)$", re.I)
WIDGET_KINDS = ("INT", "FLOAT", "STRING", "BOOLEAN", "COMBO")
SEEDS = ("seed", "noise_seed")
JOBS = {  # (media, what the base starts from) -> its words
    ("picture", "edit"): "edit picture", ("picture", "ref"): "from picture", ("video", ""): "video",
    ("video", "picture"): "video from picture", ("video", "video"): "change video", ("audio", ""): "audio",
    ("audio", "audio"): "change audio", ("3d", ""): "3D model", ("3d", "picture"): "3D from picture",
}


def widget_names(node_type):
    """A node type's widget names in the order its values are saved, or [] for a type not loaded."""
    import nodes  # ComfyUI's registry, filled once ComfyUI has loaded the packs

    cls = nodes.NODE_CLASS_MAPPINGS.get(node_type)
    try:
        spec = cls.INPUT_TYPES() if cls else {}
    except Exception:  # noqa: BLE001 - a pack's own code; its values stay unnamed
        return []
    return schema_widget_names(spec)


def schema_widget_names(spec):
    """Serialized widget order for an already loaded input definition."""
    names = []
    for group in ("required", "optional"):
        for name, item in (spec.get(group) or {}).items():
            kind = item[0] if isinstance(item, (list, tuple)) and item else item
            options = item[1] if isinstance(item, (list, tuple)) and len(item) > 1 and isinstance(item[1], dict) else {}
            if options.get("forceInput") or not (isinstance(kind, list) or kind in WIDGET_KINDS):
                continue
            names.append(name)
            if kind == "INT" and (options.get("control_after_generate") or name in SEEDS):
                names.append("control_after_generate")
    return names


def _short(file):
    return LOADER_VALUE.sub("", re.split(r"[\\/]", str(file))[-1])


def _strength(value):
    return f" {round(value, 2):g}" if isinstance(value, (int, float)) and value != 1 else ""


def route(workflow, names=widget_names):
    """[{model, loras, controls, steps, window, denoise, upscale, kind, job, state}] in the order the samplers
    run (models and LoRAs by file name, with their strengths), the picture nodes after them, and the flow:
    (stages, after, flow)."""
    flow = read_flow(workflow, names)
    stages = []
    for stage in flow["stages"]:
        start = "edit" if stage["input"] == "picture" and flow["media"] == "picture" else "ref" if stage["reference"] == "picture" and flow["media"] == "picture" \
            else stage["input"] or stage["reference"]
        job = JOBS.get((flow["media"], start)) or JOBS.get((flow["media"], ""), "base") if stage["kind"] == "base" else stage["kind"]
        stages.append({**stage, "job": job, "model": _short(stage["model"]) if stage["model"] else "",
                       "loras": [_short(file) + _strength(strength) for file, strength in stage["loras"]],
                       "controls": [(_short(item["file"]) if item["file"] else item["name"]) + _strength(item["strength"]) for item in stage["controls"]]})
    return stages, flow["after"], flow


def _output(flow):
    video = flow["video"]
    if video:
        facts = [f"{video['frames']} frames" if video.get("frames") is not None else "", f"{video['fps']:g} fps" if video.get("fps") else ""]
        return "makes a video" + (f" ({', '.join(filter(None, facts))})" if any(facts) else "")
    return {"audio": "makes audio", "3d": "makes a 3D model"}.get(flow["media"], "")


def line(workflow, names=widget_names):
    """The route as one line for the AI, or "" when it has no sampler that runs."""
    stages, after, flow = route(workflow, names)
    parts = []
    for stage in stages:
        if stage["state"] != "run":
            continue
        words = ["redraw" if stage["upscale"] else stage["job"]]
        if stage["upscale"]:
            words.insert(0, f"enlarge {round(stage['upscale'], 2):g}x," if stage["upscale"] is not True else "enlarge,")
        if stage["window"]:
            words.append(f"steps {stage['window'][0]}-{stage['window'][1]}")
        elif isinstance(stage["steps"], int):
            words.append(f"{stage['steps']} steps")
        if isinstance(stage["denoise"], (int, float)) and stage["denoise"] < 1:
            words.append(f"denoise {round(stage['denoise'], 2):g}")
        words.append(f"on {stage['model'] or 'its model'}")
        if stage["loras"]:
            words.append("+ LoRA " + ", ".join(dict.fromkeys(stage["loras"])))
        if stage["controls"]:
            words.append("with " + ", ".join(dict.fromkeys(stage["controls"])))
        parts.append(" ".join(words))
    if not parts:
        return ""
    tail = [f"then {', '.join(after)}" if after else "", _output(flow)]
    passes = f"{len(parts)} pass{'es' if len(parts) > 1 else ''}: "
    return passes + " -> ".join(parts + [item for item in tail if item])
