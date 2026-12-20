"""One model type as a single list: a models folder and all its subfolders (the models page's type chips).

Listing a type also queues its covers' card images for the background (media_routes).
"""

import asyncio
import os
import urllib.parse

from aiohttp import web
import folder_paths

from .path_utils import walk_models
from .folder_types import get_active_model_groups
from .model_catalog import _collect_folder_models
from .model_constants import is_model_file
from .metadata import get_metadata
from .media_routes import queue_card_images
from . import media_veils


def _collect_dir_models(base_dir, folder_type, path_idx, seen=None):
    if not os.path.isdir(base_dir):
        return []
    models = []
    for root, dirs, _files in walk_models(base_dir):
        dirs[:] = sorted(dirs, key=str.lower)
        rel = os.path.relpath(root, base_dir).replace('\\', '/')
        for model in _collect_folder_models(root, folder_type, path_idx, '' if rel == '.' else rel, 1, 0)["models"]:
            if seen is not None:
                key = os.path.normcase(os.path.realpath(model["file_path"]))
                if key in seen:
                    continue
                seen.add(key)
            models.append(model)
    return models


def _collect_type_models(folder_type, path_idx):
    """Every model under one registered models folder, folder by folder in name order."""
    try:
        base_dir = folder_paths.get_folder_paths(folder_type)[path_idx]
    except Exception:
        return []
    return _collect_dir_models(base_dir, folder_type, path_idx)


def _collect_registered_models(folder_type):
    """Combo slots use all the registered paths for one loader, in ComfyUI order."""
    try:
        paths = folder_paths.get_folder_paths(folder_type)
    except KeyError:
        return []
    seen = set()
    return [model for index, base in enumerate(paths)
            for model in _collect_dir_models(base, folder_type, index, seen)]


def _collect_group_models(group_id):
    """Every model across all roots of one active model group (abstract type or disk folder)."""
    groups = get_active_model_groups()["groups"]
    group = next((item for item in groups if item["group_id"] == group_id), None)
    if not group:
        return []
    models = []
    seen = set()
    for root in group["roots"]:
        batch = _collect_dir_models(root["base_dir"], root["type"], root["path_idx"], seen)
        for model in batch:
            model["root_label"] = root["root_label"]
        models.extend(batch)
    return models


async def api_get_type_models(request):
    """GET /anomalous/type_models?group=<id>, ?type&all_roots=1 or ?type&path_idx - {models, total}."""
    group_id = request.query.get('group', '')
    if group_id or request.query.get("all_roots") == "1":
        models = (await asyncio.to_thread(_collect_group_models, group_id) if group_id else
                  await asyncio.to_thread(_collect_registered_models, request.query.get("type", "")))
        queue_card_images(_cover_paths(models))
        return web.json_response({"models": models, "total": len(models)})
    try:
        path_idx = int(request.query.get('path_idx', 0))
    except ValueError:
        path_idx = -1
    if path_idx < 0:
        return web.json_response({"status": "error", "message": "Invalid path_idx"}, status=400)
    models = await asyncio.to_thread(_collect_type_models, request.query.get('type', ''), path_idx)
    queue_card_images(_cover_paths(models))
    return web.json_response({"models": models, "total": len(models)})


def _collect_gone_models():
    """All models across active groups set to 「不显示」 (by id or Civitai tag)."""
    veils = media_veils.state()
    if not media_veils.has_hidden_models(veils):
        return {"models": [], "total": 0, "by_group": {}}
    groups = get_active_model_groups()["groups"]
    gone = []
    by_group = {}
    seen = set()
    for group in groups:
        group_id = group["group_id"]
        group_hits = 0
        for root in group["roots"]:
            batch = _collect_dir_models(root["base_dir"], root["type"], root["path_idx"], seen)
            for model in batch:
                rel_sub = (model.get("subfolder") or "").strip("/\\")
                rel_path = f"{rel_sub}/{model['filename']}" if rel_sub else model["filename"]
                tags = (model.get("metadata") or {}).get("civitai_tags") or ()
                if media_veils.model_veil(root["type"], root["path_idx"], rel_path, tags, veils) != "hide":
                    continue
                model["veil"] = "hide"
                model["group_id"] = group_id
                model["root_label"] = root["root_label"]
                gone.append(model)
                group_hits += 1
        if group_hits:
            by_group[group_id] = group_hits
    return {"models": gone, "total": len(gone), "by_group": by_group}


async def api_get_gone_models(request):
    """GET /anomalous/gone_models - {models, total, by_group} for the Models 「不显示」 view."""
    payload = await asyncio.to_thread(_collect_gone_models)
    queue_card_images(_cover_paths(payload["models"]))
    return web.json_response(payload, headers={"Cache-Control": "no-store"})


def _hidden_model_counts(groups, trees):
    """Attach hidden_count to folders/groups and return total unique hidden models across active roots.
    O(0) when no model is hidden; O(K) stat lookups when only single-item hides exist."""
    veils = media_veils.state()
    if not media_veils.has_hidden_models(veils):
        return {}, 0
    model_tags_hide = any(v == "hide" for v in (veils.get("modelTags") or {}).values())
    by_root = {}
    unique_total = set()
    if not model_tags_hide:
        root_map = {}
        for group in groups:
            for root in group["roots"]:
                root_map[(root["type"], root["path_idx"])] = root
        for item_id, val in (veils.get("items") or {}).items():
            if val != "hide" or str(item_id).startswith("output:"):
                continue
            parts = str(item_id).split(":", 2)
            if len(parts) != 3:
                continue
            try:
                pidx = int(parts[1])
            except ValueError:
                continue
            root = root_map.get((parts[0], pidx))
            if not root:
                continue
            rel = parts[2].replace("\\", "/").strip("/")
            full = os.path.join(root["base_dir"], rel)
            if not os.path.isfile(full) or not is_model_file(os.path.basename(full)):
                continue
            sub = os.path.dirname(rel).replace("\\", "/")
            folder_key = "/" if not sub or sub == "." else f"/{sub}"
            counts = by_root.setdefault((parts[0], pidx), {})
            counts[folder_key] = counts.get(folder_key, 0) + 1
            unique_total.add(os.path.normcase(os.path.realpath(full)))
    else:
        for group in groups:
            for root in group["roots"]:
                base_dir = root["base_dir"]
                if not os.path.isdir(base_dir):
                    continue
                counts = by_root.setdefault((root["type"], root["path_idx"]), {})
                for dirpath, _dirs, files in walk_models(base_dir):
                    rel_dir = os.path.relpath(dirpath, base_dir).replace("\\", "/")
                    folder_key = "/" if rel_dir == "." else f"/{rel_dir}"
                    for fname in files:
                        if not is_model_file(fname):
                            continue
                        full = os.path.join(dirpath, fname)
                        rel_path = fname if rel_dir == "." else f"{rel_dir}/{fname}"
                        tags = get_metadata(full).get("civitai_tags") or ()
                        if media_veils.model_veil(root["type"], root["path_idx"], rel_path, tags, veils) == "hide":
                            counts[folder_key] = counts.get(folder_key, 0) + 1
                            unique_total.add(os.path.normcase(os.path.realpath(full)))
    return by_root, len(unique_total)


def _cover_paths(models):
    """The cover file of each listed model: it sits beside the model, named in its preview URL."""
    paths = []
    for model in models:
        query = urllib.parse.urlparse(model.get("preview_url") or "").query
        name = urllib.parse.parse_qs(query).get("filename", [""])[0]
        if name and model.get("file_path"):
            path = os.path.join(os.path.dirname(model["file_path"]), name)
            if not os.path.islink(path):
                paths.append(path)
    return paths
