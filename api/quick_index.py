"""Every model file in a few words, for the canvas's quick search (GET /anomalous/quick_index,
web/modules/quick_search_data.js): its folder type, place and file, the name it shows, its
base model, a few trigger words and its cover's URL. Read once when the search bar opens;
the bar keeps it a little while. Files a folder type shares with another (unet and
diffusion_models) are listed once; node packs' own files are not models."""

import asyncio

from aiohttp import web

from . import media_veils
from .model_catalog import _collect_all_scan_models

MAX_WORDS = 6
# What a card's top-left badge reads (web/modules/model_source.js): scanned or not, found on Civitai or not, the
# user's scan choice. Only lists that draw cards ask for it (the materials catalog, ai_toolbox_catalog.py).
SCAN_FIELDS = ("info_source", "unmatched_reason", "scan_choice", "not_drawing")


def _words(meta):
    words = meta.get("trainedWords") or meta.get("trigger_words") or []
    if isinstance(words, str):
        words = [words]
    return [str(word) for word in words if str(word).strip()][:MAX_WORDS]


def compact_models(models, scan_state=False):
    """`models` (the shape GET /anomalous/all_scan_models gives) in a few words each; with `scan_state`, also
    what its card badge needs (`scan`, SCAN_FIELDS) and what tells one file under two names (`sha256`, `size`, `site_file`:
    what Civitai calls the file). `veil`: what you hid yourself (media_veils.py); a list
    that offers models leaves out "hide", a name lookup keeps it."""
    seen, found = set(), []
    veils = media_veils.state()
    for model in models:
        if model.get("type") == "custom_nodes":
            continue
        folder = {"unet": "diffusion_models", "clip": "text_encoders"}.get(model.get("type"), model.get("type"))
        key = (folder, model.get("path_idx", 0), model.get("subfolder") or "", model.get("filename"), model.get("size_bytes"))
        if key in seen:
            continue
        seen.add(key)
        meta = model.get("metadata") or {}
        entry = {
            "type": model.get("type"),
            "path_idx": model.get("path_idx", 0),
            "subfolder": model.get("subfolder") or "",
            "filename": model.get("filename"),
            "name": str(meta.get("custom_name") or "").strip(),
            "civitai_name": str(meta.get("name") or "").strip(),
            "base": str(meta.get("baseModel") or "").strip(),
            "base_guess": str(meta.get("base_guess") or "").strip(),
            "page": meta.get("model_id") or 0,
            "version": meta.get("version_id") or 0,
            "version_name": str(meta.get("version_name") or "").strip(),
            "words": _words(meta),
            "preview_url": model.get("preview_url") or "",
            "ai_name": meta.get("ai_name") or "",  # the user's choice for AIs (ai_model_choice.py)
            "veil": media_veils.model_veil(model.get("type"), model.get("path_idx", 0),
                                           f"{model.get('subfolder') or ''}/{model.get('filename')}", meta.get("civitai_tags") or (), veils),
        }
        if model.get("root_label"):
            entry["root_label"] = model["root_label"]
        if scan_state:
            entry["group"] = model.get("group") or folder
            entry["group_order"] = model.get("group_order")
            entry["scan"] = {field: meta.get(field) for field in SCAN_FIELDS}
            entry.update(sha256=str(meta.get("hash") or "").lower(), size=model.get("size_bytes") or 0, site_file=meta.get("site_file") or "")
        found.append(entry)
    return found


async def api_quick_index(request):
    payload = await asyncio.to_thread(_collect_all_scan_models, 1, 0)
    scan = request.query.get("scan") in ("1", "true")
    return web.json_response({"models": compact_models(payload.get("models") or [], scan_state=scan)})
