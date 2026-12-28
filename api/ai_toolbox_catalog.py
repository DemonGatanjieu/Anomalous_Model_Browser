"""Everything the materials picker (web/modules/ui_ai_toolbox.js) lists besides node types, in
one answer (GET /anomalous/ai_toolbox?kind=all): combos with their cover and prompt, saved
workflows with their cover, tags and prompts, prompts (the saved ones, and the ones inside
combos and workflows, ids "combo:<name>" and "workflow:<name>"), and models with their cover and
what the Models page groups them by and its card badge reads (`metadata`: its version page, its base model,
whether it was scanned and found), and whether AIs
may know it by name (`ai_name`, ai_model_choice.py),
by the names and ids the AI's tools use, and what the ways are called, for a picked way's chip. Read in one
go and kept a few seconds, so the picker opens at once; node types come from the page's own node definitions. prompt_entries() also
gives get_toolbox the text of picked prompts."""

import threading
import time

from . import folder_types, mcp_tools, reference_blocks
from .model_catalog import _collect_all_scan_models
from .notebooks import _list_notebooks
from .quick_index import compact_models
from .recipe_store import _list_recipes, get_recipes_dir

CACHE_SECONDS = 15
MAX_TEXT = 1500
MAX_THUMBNAIL = 60_000  # an inline thumbnail larger than this is left out; the cover asset or the default stands in
_cache = {"at": 0.0, "data": None}
_lock = threading.Lock()
_model_lock = threading.Lock()
_model_cache = {"at": 0.0, "data": None}


def _join(texts, limit=MAX_TEXT):
    text = "\n".join(str(item).strip() for item in texts or [] if str(item or "").strip())
    return text if len(text) <= limit else text[:limit] + "…"


def _combos():
    out = []
    for note in _list_notebooks():
        data = note.get("data") or {}
        combo, loras = mcp_tools.combo_view(note)
        own, main = data.get("cover_pic"), data.get("mainModel")
        out.append({"name": combo["name"], "model": combo["main_model"], "loras": loras[:12], "base": combo.get("base_model") or "",
                    "prompt": combo["prompt"], "structure": data.get("kind") == "nodes",
                    "cover": f"/anomalous/card_picture?name={own}" if own else main.get("preview_url") or "" if isinstance(main, dict) else "",
                    "image": None if own else next((image for image in (data.get("cover_image"), data.get("source_image")) if isinstance(image, dict)), None)})
    return out


def _workflows():
    out = []
    for recipe in _list_recipes(get_recipes_dir()):
        data = recipe.get("data") or {}
        params = data.get("params") if isinstance(data.get("params"), dict) else {}
        thumbnail = data.get("thumbnail") if isinstance(data.get("thumbnail"), str) and len(data["thumbnail"]) <= MAX_THUMBNAIL else None
        out.append({"name": data.get("name") or recipe["filename"], "filename": recipe["filename"], "tags": (data.get("tags") or [])[:8],
                    "notes": str(data.get("notes") or "")[:300], "partial": data.get("workflow_scope") == "partial",
                    "nodes": len(params.get("nodes") or []), "base": params.get("baseModel") or "",
                    "prompt": _join(params.get("promptPositive")), "negative": _join(params.get("promptNegative"), 600),
                    "cover_asset": (data.get("presentation") or {}).get("cover_asset_id"), "thumbnail": thumbnail,
                    "image": data.get("source_image") if isinstance(data.get("source_image"), dict) else None,
                    "saved": data.get("timestamp") or 0})
    return out


def _models():
    out = []
    for model in compact_models(_collect_all_scan_models(1, 0).get("models") or [], scan_state=True):
        if model["veil"] == "hide":
            continue  # you set it to 「不显示」
        place = f"{model['subfolder']}/{model['filename']}" if model["subfolder"] else model["filename"]
        out.append({"id": f"{model['type']}:{model['path_idx']}:{place}", "name": model["name"] or model["civitai_name"] or model["filename"],
                    "file": model["filename"], "type": model["type"], "group": model.get("group") or model["type"],
                    "group_order": model.get("group_order"), "base": model["base"], "words": model["words"],
                    "cover": model["preview_url"], "folder": model["subfolder"], "ai_name": model["ai_name"], "veil": model["veil"],
                    "metadata": {"model_id": model["page"], "version_id": model["version"], "version_name": model["version_name"],
                                 "baseModel": model["base"], "base_guess": model["base_guess"], **model["scan"]}})
    return out


def prompt_entries(combos, workflows):
    """The prompts the picker lists: saved ones (id = name), then those of combos and workflows."""
    return [{"id": row["name"], "source": "saved", **row} for row in mcp_tools.saved_prompts(local_picker=True)] + _embedded_prompts(combos, workflows)


def _embedded_prompts(combos, workflows):
    entries = [{"id": f"combo:{combo['name']}", "name": combo["name"], "source": "combo", "tags": [],
                 "positive": combo["prompt"], "negative": ""} for combo in combos if combo["prompt"]]
    entries += [{"id": f"workflow:{flow['name']}", "name": flow["name"], "source": "workflow", "tags": flow["tags"],
                 "positive": flow["prompt"], "negative": flow["negative"]} for flow in workflows if flow["prompt"] or flow["negative"]]
    return entries


def prompt_by_id(name):
    """A picked prompt, including the existing combo: and workflow: namespaces."""
    with _lock:
        if _cache["data"] is not None and time.monotonic() - _cache["at"] <= CACHE_SECONDS:
            row = next((item for item in _cache["data"]["prompts"] if item["id"] == name), None)
            return {key: value for key, value in row.items() if key != "material_file"} if row else None
    row = next(mcp_tools.saved_prompts(name, exact_name=True), None)
    if row:
        return {"id": row["name"], "source": "saved", **row}
    prefix = name.partition(":")[0] if ":" in name else ""
    if prefix in ("combo", "workflow"):
        embedded = _embedded_prompts(_combos() if prefix == "combo" else [], _workflows() if prefix == "workflow" else [])
        return next((row for row in embedded if row["id"] == name), None)
    return None


def models(fresh=False):
    """Model rows shared by privacy, model selection and the full materials picker."""
    with _model_lock:
        if fresh or _model_cache["data"] is None or time.monotonic() - _model_cache["at"] > CACHE_SECONDS:
            rows = _models()
            _model_cache.update(at=time.monotonic(), data=rows)
        return _model_cache["data"]


def forget():
    """Read anew next time: what the user lets AIs see of a model changed (ai_model_choice.py)."""
    with _lock:
        with _model_lock:
            _model_cache["data"] = None
            _cache["data"] = None


def everything(fresh=False):
    """{combos, workflows, prompts, models, ways}, read at most every CACHE_SECONDS."""
    with _lock:
        rows = models(fresh)
        if fresh or _cache["data"] is None or time.monotonic() - _cache["at"] > CACHE_SECONDS:
            combos, workflows = _combos(), _workflows()
            _cache.update(at=time.monotonic(), data={"combos": combos, "workflows": workflows,
                                                     "ways": {name: block["title"] for name, block in reference_blocks.BLOCKS.items()},
                                                     "prompts": prompt_entries(combos, workflows), "models": rows,
                                                     "model_groups": folder_types.get_group_summary()})
        elif _cache["data"]["models"] is not rows:
            _cache["data"] = {**_cache["data"], "models": rows, "model_groups": folder_types.get_group_summary()}
        return _cache["data"]
