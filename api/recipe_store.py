"""User-owned Workflow Recipe records and bounded history persistence."""

import json
import math
import os
import shutil
import tempfile
import time
import uuid
from pathlib import Path
from threading import Lock

from . import sandbox
from .evolution_engine import index_db, invoke, native_or

import folder_paths

from .path_utils import rename_new
from .recipe_constants import MAX_HISTORY_VERSIONS
from .recipe_images import _recipe_assets_dir
from .trash import move_to_trash
from .utils import require_filename, resolve_within

_MAX_INDEXED_RECIPE_BYTES = 32 * 1024 * 1024

def get_recipes_dir():
    """Return the user-owned recipe directory, creating it if needed."""
    user_dir = (
        folder_paths.get_user_directory()
        if hasattr(folder_paths, "get_user_directory")
        else os.path.join(folder_paths.base_path, "user", "default")
    )
    recipes_dir = os.path.join(sandbox.home(user_dir), "workflows", "anomalous_recipes")
    os.makedirs(recipes_dir, exist_ok=True)
    return os.path.realpath(recipes_dir)


def _read_recipe(path):
    with open(path, "r", encoding="utf-8") as recipe_file:
        return json.load(recipe_file)


def _list_recipes(recipes_dir, with_workflow=False):
    recipes = []
    try:
        recipes_dir = os.path.realpath(recipes_dir)
        with os.scandir(recipes_dir) as entries:
            for entry in entries:
                if not entry.is_file() or not entry.name.endswith(".json"):
                    continue
                try:
                    filename = require_filename(entry.name)
                    # A file listed in the folder is in it; only a link is resolved (it must point inside).
                    location = resolve_within(recipes_dir, filename) if entry.is_symlink() else entry.path
                    if os.path.getsize(location) > _MAX_INDEXED_RECIPE_BYTES:
                        continue
                    data = _read_recipe(location)
                    if not isinstance(data, dict):
                        continue
                    timestamp = data.get("timestamp", 0)
                    if type(timestamp) not in (int, float) or (type(timestamp) is float and not math.isfinite(timestamp)):
                        continue
                    # The graph can be much larger than all card data combined.
                    summary = data if with_workflow else {key: value for key, value in data.items() if key != "workflow"}
                    recipes.append({"filename": filename, "data": summary})
                except (OSError, ValueError, json.JSONDecodeError):
                    continue
    except OSError:
        return []
    recipes.sort(key=lambda item: (-item["data"].get("timestamp", 0), item["filename"]))
    return recipes


_lookup_lock = Lock()


def recipe_for_image(recipes_dir, source):
    root = Path(recipes_dir).resolve()

    def native():
        with _lookup_lock:
            return invoke({"op": "recipe_source", "root": str(root), "db": index_db("recipe-sources-v1", root),
                           "filename": source["filename"], "subfolder": source.get("subfolder", "")})["recipe"]

    return native_or(native, lambda: _python_recipe_for_image(recipes_dir, source))


def _python_recipe_for_image(recipes_dir, source):
    for entry in _list_recipes(recipes_dir):
        image = entry["data"].get("source_image")
        if isinstance(image, dict) and (image.get("filename"), image.get("subfolder", "")) == (source["filename"], source.get("subfolder", "")):
            name = entry["data"].get("name", "")
            return {"filename": entry["filename"], "name": name if isinstance(name, str) else ""}
    return None


def _write_recipe(recipes_dir, filename, recipe, *, create_only=False):
    path = resolve_within(recipes_dir, filename)
    fd, temp_path = tempfile.mkstemp(prefix=".recipe-", suffix=".tmp", dir=recipes_dir)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as recipe_file:
            json.dump(recipe, recipe_file, ensure_ascii=False, separators=(",", ":"))
            recipe_file.flush()
            os.fsync(recipe_file.fileno())
        if create_only:
            rename_new(temp_path, path)
        else:
            os.replace(temp_path, path)
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


def _history_dir(recipes_dir, filename, create=False):
    """Return the contained, user-data-only history directory for one recipe."""
    stem = os.path.splitext(require_filename(filename))[0]
    history_dir = resolve_within(recipes_dir, ".history", stem)
    if create:
        os.makedirs(history_dir, exist_ok=True)
    return history_dir


def _archive_recipe(recipes_dir, filename, recipe):
    """Atomically retain a bounded pre-update snapshot before replacing a recipe."""
    history_dir = _history_dir(recipes_dir, filename, create=True)
    version_name = f"version_{int(time.time() * 1000)}_{uuid.uuid4().hex[:8]}.json"
    _write_recipe(history_dir, version_name, recipe)

    entries = []
    with os.scandir(history_dir) as scan:
        for entry in scan:
            if entry.is_file() and entry.name.endswith(".json"):
                entries.append(entry)
    entries.sort(key=lambda entry: entry.stat().st_mtime_ns, reverse=True)
    for entry in entries[MAX_HISTORY_VERSIONS:]:
        try:
            os.remove(resolve_within(history_dir, entry.name))
        except OSError:
            pass


def _list_recipe_history(recipes_dir, filename):
    history_dir = _history_dir(recipes_dir, filename)
    versions = []
    try:
        with os.scandir(history_dir) as entries:
            for entry in entries:
                if not entry.is_file() or not entry.name.endswith(".json"):
                    continue
                try:
                    version = require_filename(entry.name)
                    data = _read_recipe(resolve_within(history_dir, version))
                    if not isinstance(data, dict):
                        continue
                    versions.append({
                        "version": version,
                        "timestamp": data.get("timestamp", 0),
                        "name": data.get("name", ""),
                        "workflow_fingerprint": data.get("workflow_fingerprint"),
                        "model_reference_count": len(
                            (data.get("params") or {}).get("model_references", [])
                            if isinstance(data.get("params"), dict)
                            else []
                        ),
                    })
                except (OSError, ValueError, json.JSONDecodeError):
                    continue
    except OSError:
        return []
    versions.sort(key=lambda item: item["timestamp"], reverse=True)
    return versions


def _delete_recipe_with_history(recipes_dir, filename):
    """Moves an explicitly selected recipe, its history and its images to the Recycle Bin."""
    path = resolve_within(recipes_dir, filename)
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    move_to_trash(path, _history_dir(recipes_dir, filename), _recipe_assets_dir(recipes_dir, filename))
