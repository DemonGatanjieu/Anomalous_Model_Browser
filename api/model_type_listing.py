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
from .media_routes import queue_card_images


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
