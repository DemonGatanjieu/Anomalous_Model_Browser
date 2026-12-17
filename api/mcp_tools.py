"""The MCP endpoint's (mcp_server.py) reading tools: views of the library (mcp_actions.py acts).

`call_tool` runs any tool of a registry, these and mcp_actions.py's. search_models and get_model
are offered through mcp_model_use.py, which adds what loads each model.

Each tool is a plain function over the same stores the browser's pages use (model catalog
and sidecars, output gallery, combos, workflow recipes, saved prompts, generated audio, scan
results, activity log). They never write. Results are small, already-summarised JSON (an AI
reads them), with ids the detail tools take back: model_id "type:path_idx:relative/path" and
image "subfolder/file.png" under ComfyUI's output folder. A tool's mistake (bad id, missing
file) comes back as a tool error the AI can read and correct, never as an exception.
"""

import base64
import datetime
import html
import json
import logging
import os
import re

import folder_paths

from .activity_log import list_entries
from .audio_catalog import _gallery_page as _audio_page
from .gallery_routes import GALLERY_IMAGE_EXTENSIONS, _gallery_listing
from .image_search import _load_json, prompt_nodes, read_png_text
from .kept_images import _kept_images, kept_page
from .material_schema import prompt_plan_text
from .material_store import _list_materials, _read_material, get_materials_dir
from .media_routes import attachment_webp
from .metadata import get_metadata
from .picture_mask import input_facts
from .mcp_arguments import prepare_arguments, renaming_note
from .model_catalog import _iter_search_models
from .model_constants import MEDIA_EXTENSIONS, MODEL_EXTENSIONS, PREVIEW_SUFFIXES
from .mcp_combo_view import candidate, combo_view
from .notebooks import _list_notebooks, search_notebooks
from .parameters import _read_parameter_notebooks, get_parameters_dir
from .path_utils import model_file_within, resolve_folder_subdir, resolve_within
from .recipe_store import _list_recipes, get_recipes_dir
from .scan_report import last_scan_path
from .scan_summary import _summarize
from . import example_workflows, media_veils, official_templates, workflow_route

MAX_LIMIT = 50
MAX_SEARCH_PICTURES = 6  # search_images(with_pictures): the first few attached
MAX_TEXT = 1500
MAX_PLANS = 12  # 方案 listed for one workflow
MAX_IMAGE_BYTES = 1_500_000
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}
SOURCES = {"civitai": "civitai", "link": "model_page", "local": "inferred_from_file", "": "not_scanned"}


class ToolError(Exception):
    """A problem the AI can fix (bad id, nothing there); shown to it as the tool's result."""


# ---------------------------------------------------------------- helpers

def _text(value, limit=MAX_TEXT):
    """Plain text from HTML-ish Civitai descriptions, shortened."""
    value = html.unescape(re.sub(r"<[^>]+>", " ", str(value or "")))
    value = re.sub(r"\s+", " ", value).strip()
    return value if len(value) <= limit else value[:limit] + "…"


def _when(seconds):
    try:
        return datetime.datetime.fromtimestamp(float(seconds)).isoformat(timespec="seconds")
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def _limit(value, default=20):
    try:
        return max(1, min(MAX_LIMIT, int(value)))
    except (TypeError, ValueError):
        return default


def _terms(query):
    return [term for term in str(query or "").lower().split() if term]


def _matches(terms, *texts):
    haystack = " ".join(str(text or "") for text in texts).lower()
    return all(term in haystack for term in terms)


def _model_id(folder_type, path_idx, base_dir, file_path):
    return f"{folder_type}:{path_idx}:{os.path.relpath(file_path, base_dir).replace(os.sep, '/')}"


def _resolve_model(model_id):
    """(type, path_idx, base_dir, file_path) for a model_id from search_models."""
    parts = str(model_id or "").split(":", 2)
    if len(parts) != 3:
        raise ToolError("model_id looks like 'loras:0:folder/file.safetensors'; take it from search_models.")
    folder_type, path_idx, rel = parts
    rel = rel.replace("\\", "/").strip("/")
    subfolder, filename = os.path.split(rel)
    try:
        path_idx = int(path_idx)
        base_dir, target_dir = resolve_folder_subdir(folder_type, path_idx, "/" + subfolder)
        file_path = model_file_within(target_dir, filename)
    except (ValueError, KeyError, TypeError):
        raise ToolError(f"No models folder for {model_id}.")
    if not filename.lower().endswith(MODEL_EXTENSIONS) or not os.path.isfile(file_path) or media_veils.hidden_model(folder_type, path_idx, base_dir, file_path):
        raise ToolError(f"No model file at {model_id}; it may have been moved or renamed.")
    return folder_type, path_idx, base_dir, file_path


def _resolve_image(image, extensions=IMAGE_TYPES):
    """The output image at `image` ('subfolder/file.png'), checked to stay inside the output folder."""
    rel = str(image or "").replace("\\", "/").strip("/")
    try:
        path = resolve_within(folder_paths.get_output_directory(), rel)
    except ValueError:
        raise ToolError("image is a path under ComfyUI's output folder, as search_images returns it.")
    if os.path.splitext(path)[1].lower() not in extensions or not os.path.isfile(path) or media_veils.hidden_output(rel, path):
        raise ToolError("No output image found. Use search_images to find a current picture.")
    return rel, path


def _resolve_folder_image(image, folder):
    """(rel, path) of picture `image` ('subfolder/file.png') in ComfyUI's output, input (where
    LoadImage reads) or temp folder (where PreviewImage writes), checked to stay inside it."""
    if folder == "output":
        return _resolve_image(image)
    if folder not in ("input", "temp"):
        raise ToolError("folder is output, input or temp.")
    rel = str(image or "").replace("\\", "/").strip("/")
    try:
        path = resolve_within(getattr(folder_paths, f"get_{folder}_directory")(), rel)
    except ValueError:
        raise ToolError(f"image is a path under ComfyUI's {folder} folder.")
    if os.path.splitext(path)[1].lower() not in IMAGE_TYPES or not os.path.isfile(path):
        raise ToolError(f"Picture unavailable in ComfyUI's {folder} folder.")
    return rel, path


def _image_content(path):
    """An MCP image item: the 512 px thumbnail the gallery uses, or None when too big or unreadable."""
    data = attachment_webp(path, MAX_IMAGE_BYTES)
    return {"type": "image", "data": base64.b64encode(data).decode("ascii"), "mimeType": "image/webp"} if data else None


def _kept_lookup(page=None):
    return {(item["subfolder"], item["filename"]): {kind: (value or {}).get("name") for kind, value in item.items()
                                                    if kind in ("recipe", "combo", "prompt") and value}
            for item in (_kept_images() if page is None else kept_page(page))}


def _model_brief(folder_type, path_idx, base_dir, file_path, meta):
    rel_dir = os.path.relpath(os.path.dirname(file_path), base_dir).replace(os.sep, "/")
    try:
        size_mb = round(os.path.getsize(file_path) / 1048576, 1)
    except OSError:
        size_mb = None
    return {
        **({"note_for_ai": meta["ai_note"]} if meta.get("ai_note") else {}),  # the user's words on what it is for
        "model_id": _model_id(folder_type, path_idx, base_dir, file_path),
        "name": meta.get("custom_name") or meta.get("name") or os.path.basename(file_path),
        "file": os.path.basename(file_path),
        "type": folder_type,
        "folder": "" if rel_dir == "." else rel_dir,
        "base_model": meta.get("baseModel") or "",
        "source": SOURCES.get(meta.get("info_source", ""), "not_scanned"),
        "trigger_words": list(meta.get("trainedWords") or [])[:8],
        "size_mb": size_mb,
    }


def _each_model():
    """Every model file once (folders registered twice, like unet and diffusion_models, count once).
    ComfyUI also registers custom_nodes, whose node packs carry files of their own: not the library."""
    seen = set()
    for folder_type, path_idx, base_dir, file_path in _iter_search_models():
        if folder_type == "custom_nodes" or not file_path.lower().endswith(MODEL_EXTENSIONS):
            continue
        real = os.path.normcase(os.path.realpath(file_path))
        if real in seen or media_veils.hidden_model(folder_type, path_idx, base_dir, file_path):  # you hid it
            continue
        seen.add(real)
        yield folder_type, path_idx, base_dir, file_path


# ---------------------------------------------------------------- models and scans

def search_models(query="", type="", base_model="", source="", limit=20):
    terms, wanted_base, found = _terms(query), str(base_model or "").lower(), []
    total = 0
    type = str(type or "").lower()
    for folder_type, path_idx, base_dir, file_path in _each_model():
        if type and type not in (folder_type, folder_type.rstrip("s")):  # "checkpoint" finds the checkpoints too
            continue
        meta = get_metadata(file_path)
        if wanted_base and wanted_base not in str(meta.get("baseModel") or "").lower():
            continue
        if source and SOURCES.get(meta.get("info_source", ""), "not_scanned") != source:
            continue
        if not _matches(terms, os.path.relpath(file_path, base_dir), meta.get("name"), meta.get("custom_name"),
                        meta.get("baseModel"), meta.get("ai_note"), " ".join((meta.get("trainedWords") or []) + (meta.get("headerWords") or []))):
            continue
        total += 1
        if len(found) < _limit(limit):
            found.append(_model_brief(folder_type, path_idx, base_dir, file_path, meta))
    return {"total_matches": total, "models": found}


def get_model(model_id, include_cover=False):
    location = _resolve_model(model_id)
    return _model_detail(location, get_metadata(location[3]), include_cover)


def _model_detail(location, meta, include_cover):
    folder_type, path_idx, base_dir, file_path = location
    detail = _model_brief(folder_type, path_idx, base_dir, file_path, meta)
    detail["trigger_words"] = list(meta.get("trainedWords") or [])
    optional = {
        "civitai_name": meta.get("name") or "",
        "version": meta.get("version_name") or "",
        "civitai_url": meta.get("civitai_url") or "",
        "download_link": meta.get("source_url") or "",
        "user_notes": meta.get("custom_notes") or "",
        "fields_set_by_user": list(meta.get("user_fields") or []),
        "description": _text(meta.get("description")),
        "sha256": meta.get("hash") or "",
    }
    detail.update((key, value) for key, value in optional.items() if value)
    if meta.get("info_source") == "local":
        detail["why_not_on_civitai"] = meta.get("unmatched_reason") or "unknown"
    if meta.get("ai_about"):
        detail["about_for_ai"] = meta["ai_about"]  # what the user picked of the description: all that goes where it stays home
    extra = []
    if include_cover and meta.get("ai_name") == "hidden":
        detail["cover"] = "kept: the user keeps this model to themselves"
    elif include_cover:
        base = os.path.splitext(file_path)[0]
        cover = next((base + suffix for suffix in PREVIEW_SUFFIXES + MEDIA_EXTENSIONS
                      if os.path.splitext(suffix)[1].lower() in IMAGE_TYPES and os.path.isfile(base + suffix)), None)
        item = _image_content(cover) if cover else None
        detail["cover"] = "attached" if item else "none"
        extra = [item] if item else []
    return detail, extra


def library_overview():
    by_type, by_base, drawing = {}, {}, {}
    for folder_type, _idx, _base, file_path in _each_model():
        by_type[folder_type] = by_type.get(folder_type, 0) + 1
        base = get_metadata(file_path).get("baseModel") or "unknown"
        by_base[base] = by_base.get(base, 0) + 1
        if base != "unknown" and folder_type in ("checkpoints", "diffusion_models", "unet", "loras"):
            group = drawing.setdefault(base, {})
            group[folder_type] = group.get(folder_type, 0) + 1
    largest = sorted(drawing, key=lambda base: (-sum(drawing[base].values()), base))[:8]
    summary = _summarize()
    return {
        **({"top_drawing_families": {base: drawing[base] for base in largest}} if largest else {}),
        "models_by_type": dict(sorted(by_type.items(), key=lambda item: -item[1])),
        "models_by_base_model": dict(sorted(by_base.items(), key=lambda item: -item[1])[:20]),
        "scan": {key: summary[key] for key in ("total", "matched", "unmatched", "new", "pending")},
        "combos": len(_list_notebooks()),
        "workflow_recipes": len(_list_recipes(get_recipes_dir())),
        "saved_prompts": sum(1 for item in _list_materials(get_materials_dir()) if item.get("kind") == "prompt_plan"),
    }


def scan_report():
    summary = _summarize()
    try:
        with open(last_scan_path(), encoding="utf-8") as source:
            last = json.load(source)
    except (OSError, ValueError):
        last = None
    report = {
        "counts": {key: summary[key] for key in ("total", "matched", "unmatched", "new", "pending")},
        "meaning": "matched: found on Civitai; unmatched: base model inferred from the file (reason says why); "
                   "new: never scanned; pending: unmatched only because Civitai was not asked (offline or no connection).",
        "unmatched_models": summary["unmatched_models"][:MAX_LIMIT],
        "not_scanned_models": summary["new_models"][:MAX_LIMIT],
    }
    if isinstance(last, dict) and last.get("counts"):
        report["last_scan"] = {"finished": _when(last.get("finished")), "kind": last.get("kind"),
                               "counts": last.get("counts"), "civitai_unreachable": bool(last.get("civitai_down")),
                               "models": (last.get("files") or [])[:30]}
    return report


# ---------------------------------------------------------------- outputs

def search_images(query="", limit=20, page=1, with_pictures=False, kept_only=False):
    if not isinstance(kept_only, bool):
        raise ToolError("kept_only takes JSON true or false.")
    images = _gallery_listing(folder_paths.get_output_directory(), False, str(query or "").strip())
    limit = _limit(limit)
    try:
        page = max(1, int(page))
    except (TypeError, ValueError):
        page = 1
    if kept_only:
        kept = _kept_lookup()
        images = [row for row in images if (row["subfolder"], row["filename"]) in kept]
    chosen = images[(page - 1) * limit:page * limit]
    if not kept_only:
        kept = _kept_lookup(chosen)
    found = {
        "total_matches": len(images), "page": page, "kept_checked": True,
        "images": [{"image": "/".join(part for part in (item["subfolder"], item["filename"]) if part),
                    "created": _when(item.get("mtime")),
                    **({"kept_as": kept[(item["subfolder"], item["filename"])]}
                       if (item["subfolder"], item["filename"]) in kept else {})}
                   for item in chosen],
    }
    if not with_pictures:
        return found
    pictures = []  # the first few themselves, in the order listed, so an AI that sees pictures need not ask for each
    for entry in found["images"][:MAX_SEARCH_PICTURES]:
        try:
            _, path = _resolve_image(entry["image"], GALLERY_IMAGE_EXTENSIONS)
        except ToolError:  # missing since the listing, or outside the output root
            entry["attached"] = False
            continue
        item = _image_content(path)
        entry["attached"] = bool(item)
        if item:
            pictures.append(item)
    return found, pictures


def get_image_info(image, include_image=False, folder="output"):
    if folder != "output":
        rel, path = _resolve_folder_image(image, folder)
        info = {"image": rel, "folder": folder, "created": _when(os.path.getmtime(path)), **input_facts(path)}
        extra = [item for item in [_image_content(path)] if include_image and item]
        if include_image:
            info["image_attached"] = bool(extra)
        return info, extra
    rel, path = _resolve_image(image, GALLERY_IMAGE_EXTENSIONS)
    info = {"image": rel, "created": _when(os.path.getmtime(path))}
    chunks = read_png_text(path) if path.lower().endswith(".png") else {}
    prompt = _load_json(chunks.get("prompt"))
    workflow = _load_json(chunks.get("workflow"))
    info["workflow_embedded"] = isinstance(workflow, dict) and isinstance(workflow.get("nodes"), list)
    if isinstance(prompt, dict):
        nodes, models = [], set()
        readable = 0
        for node_id, kind, values in prompt_nodes(prompt):
            readable += 1
            if len(nodes) >= 80:
                continue
            inputs = {}
            for key, value in values.items():
                if isinstance(value, str):
                    inputs[key] = _text(value, 2000) if len(value) > 2000 else value
                    if value.lower().endswith(MODEL_EXTENSIONS):
                        models.add(value.replace("\\", "/"))
                elif isinstance(value, (int, float, bool)):
                    inputs[key] = value
            nodes.append({"id": node_id, "type": kind, "inputs": inputs})
        if readable < len(prompt):
            info["unreadable_nodes"] = len(prompt) - readable
        if readable > len(nodes):
            info["more_nodes"] = readable - len(nodes)
        info.update(models_used=sorted(models), nodes=nodes)
    if chunks.get("workflow") and not info["workflow_embedded"]:
        info["workflow_note"] = "Stored workflow has no readable canvas node list."
    if info["workflow_embedded"]:
        info["to_change_it"] = f"open_workflow(workflow='{rel}') opens the workflow that made it, as it was"
    elif chunks.get("parameters"):
        raw = chunks["parameters"]
        info["parameters"] = raw[:4000]
        if len(raw) > 4000:
            info["parameters_truncated"] = True
    elif not info.get("nodes"):
        info["note"] = ("Stored prompt metadata is unreadable." if chunks.get("prompt") and not isinstance(prompt, dict)
                        else "No supported PNG generation settings found.")
    subfolder, _, filename = rel.rpartition("/")
    kept = _kept_lookup([{"subfolder": subfolder, "filename": filename}]).get((subfolder, filename))
    if kept:
        info["kept_as"] = kept
    extra = []
    if include_image:
        item = _image_content(path)
        info["image_attached"] = bool(item)
        extra = [item] if item else []
    return info, extra


def search_audio(query="", limit=20):
    items, total, _more = _audio_page(folder_paths.get_output_directory(), 1, _limit(limit), str(query or "").lower().strip())
    return {"total_matches": total, "audio": [{
        "file": "/".join(part for part in (item["subfolder"], item["filename"]) if part),
        "created": _when(item.get("mtime")),
        "speech": (item.get("generation") or {}).get("speech") or "",
        "voice_sample": (item.get("generation") or {}).get("sample") or "",
        "seed": (item.get("generation") or {}).get("seed"),
    } for item in items]}


# ---------------------------------------------------------------- what the user kept

def list_combos(query="", limit=20, *, exact_name=False):
    hits, named = search_notebooks(query, _terms(query), exact_name)
    folded = len(hits) > 1 and not named
    cards = [combo_view(note, controls=not folded)[0] for note in hits[:_limit(limit)]]
    return {"total_matches": len(hits), "combos": [candidate(card) for card in cards] if folded else cards}



def plans(recipes=None):
    """Each saved workflow's 方案: the parameter sets saved under it with values unlike its own (saving a workflow
    keeps one equal to them, which the Workflows page leaves out too): {workflow file name: [(set file name, set name)]}."""
    if recipes is None:
        recipes = _list_recipes(get_recipes_dir())
    own = {recipe["filename"]: (recipe["data"].get("parameter_signature") or {}).get("value") for recipe in recipes}
    out = {}
    for notebook in _read_parameter_notebooks(get_parameters_dir()):
        workflow = notebook["data"].get("recipe_filename")
        if workflow in own and not (own[workflow] and (notebook["data"].get("parameter_signature") or {}).get("value") == own[workflow]):
            out.setdefault(workflow, []).append((notebook["filename"], notebook["name"]))
    return out


@official_templates.with_official
def list_workflows(query="", limit=20, *, exact_name=False):
    recipes = _list_recipes(get_recipes_dir(), with_workflow=True)
    named = [r for r in recipes if (r["data"].get("name") or r["filename"]) == query]
    terms, found, saved_plans = _terms(query), [], plans(recipes)
    for recipe in (named if named or exact_name else recipes):
        data = recipe.get("data") or {}
        name = data.get("name") or recipe["filename"]
        params = json.dumps(data.get("params") or {}, ensure_ascii=False)
        own = [f"{name} / {plan}" for _file, plan in saved_plans.get(recipe["filename"], [])][:MAX_PLANS]
        if not named and not _matches(terms, name, " ".join(data.get("tags") or []), data.get("notes"), params, " ".join(own)):
            continue
        found.append({"name": name, "route": workflow_route.line(data.get("workflow")), "tags": data.get("tags") or [],
                      "notes": _text(data.get("notes"), 500), "saved": _when((data.get("timestamp") or 0) / 1000),
                      "settings": params if len(params) <= MAX_TEXT else params[:MAX_TEXT] + "…",
                      **({"plans": own} if own else {})})  # run_workflow(workflow=one of them) runs it with that set
    if named:
        return {"total_matches": len(found), "workflows": found[:_limit(limit)]}
    fits = (lambda item: item["name"] == query) if exact_name else (lambda item: _matches(terms, item["name"], item["title"], item["notes"]))
    return example_workflows.answer(found, fits, _limit(limit))


def saved_prompts(query="", *, exact_name=False, local_picker=False):
    """Exact saved names win over substring matches, as for combos and workflows."""
    directory = get_materials_dir()
    plans = [s for s in _list_materials(directory) if s.get("kind") == "prompt_plan" and not s.get("moved_to_recipe")]
    named = [s for s in plans if s["name"] == query]
    terms = _terms(query)
    for summary in (named if named or exact_name else plans):
        try:
            plan = _read_material(os.path.join(directory, summary["filename"])).get("plan") or {}
        except (OSError, ValueError) as error:
            logging.getLogger(__name__).warning("Skipping saved prompt %s: %s", summary["filename"], error)
            continue
        positive, negative = prompt_plan_text(plan, "positive"), prompt_plan_text(plan, "negative")
        tags = summary.get("tags") or []
        if terms and not named and not _matches(terms, summary["name"], " ".join(tags), positive, negative):
            continue
        row = {"name": summary["name"], "tags": tags}
        for key, text, limit in (("positive", positive, 1200), ("negative", negative, 600)):
            if len(text) > limit:
                row.setdefault("truncated", []).append(key)
                text = text[:limit] + "…"
            row[key] = text
        if local_picker and "truncated" in row:
            row["material_file"] = summary["filename"]
        yield row


def list_saved_prompts(query="", limit=20):
    page, total, size = [], 0, _limit(limit)
    for row in saved_prompts(query):
        total += 1
        if len(page) < size:
            page.append(row)
    return {"total_matches": total, "prompts": page}


def recent_activity(limit=10, source=""):
    entries = list_entries(_limit(limit), source if source in ("canvas", "file") else None)
    return {"entries": [{"time": _when(entry.get("time")), "source": entry.get("source"), "action": entry.get("action"),
                         "target": entry.get("target") or "", "detail": entry.get("detail") or {}} for entry in entries]}


# ---------------------------------------------------------------- registry

def _schema(properties=None, required=()):
    schema = {"type": "object", "properties": properties or {}, "additionalProperties": False}
    if required:
        schema["required"] = list(required)
    return schema


_QUERY = {"type": "string", "description": "Match all words; empty lists all."}
_LIMIT = {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "default": 20}


def _tool(name, title, description, run, properties=None, required=()):
    return name, {"run": run, "spec": {
        "name": name, "title": title, "description": description,
        "inputSchema": _schema(properties, required),
        "annotations": {"title": title, "readOnlyHint": True, "destructiveHint": False,
                        "idempotentHint": True, "openWorldHint": False},
    }}


TOOLS = dict([
    _tool("library_overview", "Library overview",
          "Explore inventory: top drawing families by component, model/scan counts and saved assets. For a name, search_models.", library_overview),
    _tool("scan_report", "Scan status",
          "Civitai matches, unmatched reasons, unscanned models and last scan results.",
          scan_report),
    _tool("search_images", "Search output images",
          "Prompt/model/seed:123, newest first. No kept_as = unkept; skip get_image_info for keeps. "
          "model_id: get_model(recent_outputs=true). with_pictures: 6 previews.",
          search_images, {"query": _QUERY, "limit": _LIMIT, "page": {"type": "integer", "minimum": 1, "default": 1},
                          "with_pictures": {"type": "boolean", "default": False}, "kept_only": {"type": "boolean", "default": False}}),
    _tool("get_image_info", "Image generation settings",
          "Output prompts, models, seed, sampler and keeps. "
          "folder=input: a picture LoadImage reads; folder=temp: a run's preview; both with their size and MASK "
          "area. include_image attaches a 512 px copy; zoom_image shows a part larger.",
          get_image_info, {"image": {"type": "string", "description": "From search_images; for folder=input, the name LoadImage takes."},
                           "include_image": {"type": "boolean", "default": False},
                           "folder": {"type": "string", "enum": ["output", "input", "temp"], "default": "output"}}, ["image"]),
    _tool("list_combos", "Combos",
          "Browse without query to choose by model/prompt. Exact name reads slots and recorded LoRA weights/switches.", list_combos,
          {"query": _QUERY, "limit": _LIMIT}),
    _tool("list_workflows", "Workflow recipes",
          "Saved routes/plans; search adds official templates (official: ready; not_ready: what others lack). official: lists all ready.", list_workflows,
          {"query": _QUERY, "limit": _LIMIT}),
    _tool("list_saved_prompts", "Saved prompts",
          "Saved positive/negative prompts. Exact name wins.", list_saved_prompts,
          {"query": _QUERY, "limit": _LIMIT}),
    _tool("search_audio", "Generated audio",
          "Generated speech, newest first, with text, voice and seed.", search_audio,
          {"query": _QUERY, "limit": _LIMIT}),
    _tool("recent_activity", "Activity log",
          "Recent canvas edits and saved, scanned or deleted files, newest first.",
          recent_activity, {"limit": {**_LIMIT, "default": 10}, "source": {"type": "string", "enum": ["canvas", "file"]}}),
])


def tool_text(data):
    """A result as the AI reads it: JSON without spaces. Apps keep a long one out of the chat and
    have the AI open it as a file (Antigravity past about 4,000 characters), so every character counts."""
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def call_tool(tools, name, arguments, ctx=None):
    """An MCP tools/call result for tool `name` of `tools` (run in a worker thread). Tools marked
    `context` get `ctx` ({base_url} of this server) first."""
    tool = tools[name]
    spec = tool["spec"]["inputSchema"]
    arguments, renamed = prepare_arguments(spec, arguments)
    unknown = set(arguments) - set(spec["properties"])
    missing = [key for key in spec.get("required", []) if key not in arguments]
    if unknown or missing:
        wrong = "; ".join(part for part in (unknown and f"Unknown arguments {sorted(unknown)}", missing and f"missing {missing}") if part)
        takes = ", ".join(key + (" (needed)" if key in spec.get("required", []) else "") for key in spec["properties"] if key != "task")
        if name == "search_images" and unknown.intersection({"model_id", "model"}):
            return _failure(f"{wrong}. Use get_model(model_id=…, recent_outputs=true) for that model's count and latest paths. "
                            "For text search use search_images(query=…, limit=…).")
        if name == "set_prompt" and unknown.intersection({"positive", "negative"}):
            return _failure(f'{wrong}. Set one box per call: set_prompt(prompt="...", role="negative"); use role="positive" for the other box.')
        return _failure(f"{wrong}. {name} takes: {takes or 'nothing'}.")
    try:
        value = tool["run"](ctx, **arguments) if tool.get("context") else tool["run"](**arguments)
    except ToolError as error:
        return _failure(str(error))
    except Exception as error:  # noqa: BLE001 - an AI app gets a readable failure, never a dropped request
        logging.getLogger(__name__).warning("Anomalous MCP tool %s failed", name, exc_info=True)
        return _failure(f"{name} failed: {error}")
    data, extra = value if isinstance(value, tuple) else (value, [])
    if renamed and isinstance(data, dict):
        data = {**data, "arguments_note": renaming_note(name, renamed)}
    return {"content": [{"type": "text", "text": tool_text(data)}, *extra],
            "structuredContent": data, "isError": False}


def retext(result, data):
    """A tool result with `data` as its structured content and as its text (the rest of its content kept)."""
    result["structuredContent"] = data
    content = list(result.get("content") or [])
    text = {"type": "text", "text": tool_text(data)}
    if content and isinstance(content[0], dict) and content[0].get("type") == "text":
        content[0] = text
    else:
        content.insert(0, text)
    result["content"] = content


def _failure(message):
    return {"content": [{"type": "text", "text": message}], "isError": True}
