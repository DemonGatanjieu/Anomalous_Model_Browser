"""Project saved combos into the same model references and previews as the native index."""
from pathlib import Path
from typing import NamedTuple

from .card_items import item_models
from .engine_model_scan import ascii_lower

_ALIASES = {"unet": "diffusion_models", "clip": "text_encoders"}
_FIXED = {
    "CheckpointLoader": {"ckpt_name": "checkpoints"},
    "CheckpointLoaderSimple": {"ckpt_name": "checkpoints"},
    "LoraLoader": {"lora_name": "loras"},
    "LoraLoaderModelOnly": {"lora_name": "loras"},
    "UNETLoader": {"unet_name": "diffusion_models"},
    "VAELoader": {"vae_name": "vae"},
    "CLIPLoader": {"clip_name": "text_encoders"},
    "DualCLIPLoader": {"clip_name1": "text_encoders", "clip_name2": "text_encoders"},
    "CLIPVisionLoader": {"clip_name": "clip_vision"},
    "ControlNetLoader": {"control_net_name": "controlnet"},
    "UpscaleModelLoader": {"model_name": "upscale_models"},
}


class Ref(NamedTuple):
    folder: str
    rel: str
    root: int | None = None
    model: float | None = None
    clip: float | None = None
    off: bool = False
    mode: int | None = None


def _category(folder):
    return _ALIASES.get(folder, folder)


def _number(value):
    return value if type(value) in (int, float) else None


def _strength(widgets, names):
    return next((number for key in names if (number := _number(widgets.get(key))) is not None), None)


def _strengths(key, widgets):
    number = None
    if key.startswith("lora_name_"):
        number = key.removeprefix("lora_name_")
    elif key.startswith("lora_") and key[5:].endswith("_name"):
        number = key[5:-5]
    if number is None:
        return _number(widgets.get("strength_model")), _number(widgets.get("strength_clip"))
    return (
        _strength(widgets, (f"lora_{number}_strength", f"lora_{number}_model_strength", f"lora_model_strength_{number}")),
        _strength(widgets, (f"lora_{number}_clip_strength", f"lora_clip_strength_{number}")),
    )


def _structured_refs(note, structure, *, fixed_only=False):
    values = note.get("values", {})
    slots = {(s["node"], s["widget"]): s for s in structure.get("slots", []) if s.get("kind") == "model" and "node" in s and "widget" in s}
    linked = {(link["to"], link.get("toName") or "") for link in structure.get("links", [])}
    for node in structure.get("nodes", []):
        if fixed_only and (not isinstance(node, dict) or "key" not in node):
            continue  # Older summaries can name a node without identifying its widgets.
        key = node["key"]
        mode = node.get("mode")
        fixed = {} if (key, "") in linked else _FIXED.get(node.get("type"), {})
        widgets = {k: v for k, v in node.get("widgets", []) if (key, k) not in linked}
        for name, saved in node.get("widgets", []):
            slot = slots.get((key, name), {})
            if (key, name) in linked or slot.get("field") is not None or (fixed_only and slot):
                continue
            folder = slot.get("folder") or fixed.get(name)
            rel = values.get(slot.get("id"), saved)
            if folder and isinstance(rel, str):
                model, clip = _strengths(name, widgets) if folder == "loras" else (None, None)
                yield Ref(_category(folder), rel, model=model, clip=clip, mode=mode)
        for index, row in enumerate(node.get("rows", []), 1):
            name = f"lora_{index}"
            if (key, name) in linked or not isinstance(row, dict) or (fixed_only and (key, name) in slots):
                continue
            rel = values.get(slots.get((key, name), {}).get("id"), row.get("lora"))
            if isinstance(rel, str):
                yield Ref("loras", rel, model=_number(row.get("strength")),
                          clip=_number(row.get("strengthTwo")), off=row.get("on") is False, mode=mode)


def fixed_model_refs(note, structure):
    """Known loader widgets and stack rows the user kept as fixed parts instead of slots."""
    return [(ref.folder, ref.rel) for ref in _structured_refs(note, structure, fixed_only=True)
            if ref.rel.strip().lower() not in ("", "none")]


def _references(note):
    if note.get("kind") == "nodes":
        if note.get("structure") is not None:
            yield from _structured_refs(note, note["structure"])
        own = []
    else:
        own = [(note.get("mainModel"), "checkpoints"), *((layer, "loras") for layer in note.get("loras", []))]
    for record, default in [*own, *item_models(note)]:
        if record is None:
            continue
        name = record.get("filename", "")
        subfolder = record.get("subfolder", "").strip("/\\")
        yield Ref(_category(record.get("type") or default), f"{subfolder}/{name}" if subfolder else name,
                  record.get("path_idx"))


def model_combos(root, read_notebook, folder, rel, index, offset, search):
    folder, search = _category(folder), ascii_lower(search)
    needle = search.replace("\\", "/")
    matches = []
    parsed, skipped = 0, 0
    for path in Path(root).iterdir():
        if path.name.startswith(".") or path.suffix != ".json" or not path.is_file():
            continue
        parsed += 1
        if parsed > 100_000:
            raise ValueError("Combo store exceeds traversal limit")
        try:
            location = path.resolve(strict=True)
            if not location.is_relative_to(root):
                raise ValueError("Combo link leaves its folder")
            data = read_notebook(location)
            name = data.get("name")
            name = path.stem if name is None else name
            if not isinstance(name, str):
                raise ValueError("Invalid combo name")
            refs = [r._replace(rel=r.rel.replace("\\", "/")) for r in _references(data)
                    if r.rel.strip() and ascii_lower(r.rel) != "none"]
            matched_roots = {r.root for r in refs if r.folder == folder and r.rel == rel
                             and r.root in (None, index)}
        except (OSError, AttributeError, KeyError, TypeError, ValueError, RecursionError):
            skipped += 1
            continue
        if not matched_roots:
            continue
        layers = [r for r in refs if r.folder == "loras"]
        hit = next((r.rel for r in layers if needle in ascii_lower(r.rel)), None) if search else None
        if search and search not in ascii_lower(name) and hit is None:
            continue
        fields = ("rel", "model", "clip", "off", "mode")
        matches.append({"filename": path.name, "name": name, "root": index if index in matched_roots else None,
                        "loras": [{field: getattr(layer, field) for field in fields} for layer in layers[:8]],
                        "layers": len(layers), "matching_lora": hit if len(layers) > 8 else None})
    matches.sort(key=lambda row: (ascii_lower(row["name"]), row["filename"]))
    return {"matches": matches[offset:offset + 12], "total": len(matches), "skipped": skipped, "parsed": parsed}
