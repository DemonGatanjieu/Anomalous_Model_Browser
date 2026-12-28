"""What the user has gathered, for Home's shelf (web/modules/ui_home_shelf.js): how many drafts and poses, saved prompts,
models, cards of characters, styles and scenes, workflows and pictures there are, and the latest few of each for their covers, in the shape their own
lists give. GET /anomalous/shelf: {controls, words, models, cast, workflows, pictures}, each {count, items}, or null
when that store cannot be read (the others still come). Only a read, and only of names and those few files."""
import asyncio
import logging
import os

import folder_paths
from aiohttp import web

from . import gallery_routes, materials, model_catalog, notebooks, pose_presets, recipe_store, usage_ledger
from .folder_types import get_active_model_roots
from .model_constants import is_model_file
from .path_utils import walk_models

KEEP = 4  # covers each kind shows
LOOK_AT = 16  # files read to find them: some have no cover, or cannot be read


def _first(rows, read):
    """The first KEEP of `rows` that `read` gives something for."""
    found = []
    for row in rows[:LOOK_AT]:
        try:
            item = read(row)
        except (ValueError, OSError):
            continue
        if item:
            found.append(item)
        if len(found) == KEEP:
            break
    return found


def controls():
    """The user's own drafts, poses and depth maps; AMB's built-in poses are not theirs."""
    own = {}
    for prefix, (_kind, _folder, files) in pose_presets.KINDS.items():
        root = pose_presets.library(prefix)
        for path in root.iterdir() if root.is_dir() else ():
            if path.suffix in files:
                asset = f"{prefix}:{path.stem}"
                own[asset] = max(own.get(asset, 0), path.lstat().st_mtime_ns)

    def read(asset):
        found = pose_presets.summary(pose_presets.read(asset))
        return None if found.get("veil") else found

    return {"count": len(own), "items": _first(sorted(own, key=own.get, reverse=True), read)}


def words():
    found = materials._query_materials(materials.get_materials_dir(), {"category": "prompts", "limit": str(KEEP), "page": "1"})
    return {"count": found["total"], "items": [{"name": item["name"]} for item in found["materials"]]}


def models():
    """Those drawn with last come first."""
    used = usage_ledger.read()["models"]
    files = {}
    for root in get_active_model_roots():
        for folder, _folders, names in walk_models(root["base_dir"]):
            for name in names:
                if is_model_file(name):
                    path = os.path.join(folder, name)
                    ref = os.path.relpath(path, root["base_dir"]).replace(os.sep, "/")
                    files[os.path.normcase(path)] = (used.get(ref.lower(), [0])[0], ref, root)

    def read(row):
        _when, ref, root = row
        found = model_catalog._resolve_paths_to_model_info_sync([ref], [root["type"]], True).get(ref) or {}
        if found.get("veil") or not found.get("preview_url"):
            return None
        return {key: found[key] for key in ("type", "path_idx", "subfolder", "filename", "preview_url")}

    return {"count": len(files), "items": _first(sorted(files.values(), key=lambda row: -row[0]), read)}


def cast():
    """The cards of the Characters page, the characters first."""
    folder = notebooks.get_notebooks_dir()
    notes = [note for note in notebooks._list_notebooks({}) if note["data"].get("about") in notebooks.PARTS]
    notes.sort(key=lambda note: -os.path.getmtime(os.path.join(folder, note["filename"])))
    notes.sort(key=lambda note: note["data"]["about"] != "character")
    return {"count": len(notes), "items": _first(notes, notebooks._card)}


def workflows():
    with os.scandir(recipe_store.get_recipes_dir()) as found:
        files = [entry for entry in found if entry.name.endswith(".json") and entry.is_file(follow_symlinks=False)]
    files.sort(key=lambda entry: -entry.stat().st_mtime)

    def read(entry):
        if entry.stat().st_size > recipe_store._MAX_INDEXED_RECIPE_BYTES:
            return None
        data = recipe_store._read_recipe(entry.path)
        return {"filename": entry.name, "data": {key: data.get(key) for key in ("name", "presentation", "thumbnail", "source_image")}}

    return {"count": len(files), "items": _first(files, read)}


def pictures():
    images, _videos = gallery_routes._gallery_page_source(folder_paths.get_output_directory(), False, [], "image", frozenset())
    return {"count": len(images), "items": images[:KEEP]}


KINDS = {"controls": controls, "words": words, "models": models, "cast": cast, "workflows": workflows, "pictures": pictures}


def shelf():
    found = {}
    for kind, read in KINDS.items():
        try:
            found[kind] = read()
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            logging.getLogger(__name__).warning("Home's shelf could not read %s: %s", kind, error)
            found[kind] = None
    return found


async def api_shelf(_request):
    return web.json_response(await asyncio.to_thread(shelf))


def register_routes(app):
    app.router.add_get("/anomalous/shelf", api_shelf)
