"""User-owned Workflow Recipe records and bounded history persistence."""

import json
import math
import os
import time
import uuid
from functools import lru_cache
from pathlib import Path
from threading import Lock

from . import sandbox
from .evolution_engine import index_db, invoke, native_or

import folder_paths

from .path_utils import file_creation, rename_new
from .recipe_constants import MAX_HISTORY_VERSIONS
from .recipe_images import _recipe_assets_dir
from .trash import move_to_trash
from .utils import require_filename, resolve_within
from .workflow_schema import _parameter_signature, _with_current_signature, _workflow_fingerprint, own_id

_MAX_INDEXED_RECIPE_BYTES = 32 * 1024 * 1024

def get_recipes_dir():
    """Return the user-owned recipe directory, creating it if needed."""
    user_dir = (
        folder_paths.get_user_directory()
        if hasattr(folder_paths, "get_user_directory")
        else os.path.join(folder_paths.base_path, "user", "default")
    )
    recipes_dir = os.path.join(sandbox.home(user_dir), "workflows", "anomalous_recipes")
    file_creation.ensure_directory(recipes_dir)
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
                    data = _with_current_signature(_read_recipe(location))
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
    fd, temp_path = file_creation.mkstemp(prefix=".recipe-", suffix=".tmp", dir=recipes_dir)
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
        file_creation.ensure_directory(history_dir)
    return history_dir


# The note a kept version carries (never part of a card): when it was kept and why, {at, kind, ...}. kind:
# "workflow" (its workflow or default values changed), "model_fix" (fixes: [{from, to}]), "restore" (the backup
# kept before another version was restored); presets: the preset changes made right after (preset_model_sync.py).
HISTORY_NOTE = "_archived"
REASONS = {"workflow", "model_fix", "restore"}


def _same_state(one, other):
    """Whether two states of a card hold the same workflow and values (so keeping both would show one version twice)."""
    keys = ("workflow", "params", "reading_view", "name")
    return all(json.dumps(one.get(key), sort_keys=True) == json.dumps(other.get(key), sort_keys=True) for key in keys)


def _version_key(recipe):
    """What makes a version: the workflow (its nodes, links, groups, subgraphs; not the hash records and other notes in
    `extra`) and its default values."""
    workflow = recipe.get("workflow") if isinstance(recipe.get("workflow"), dict) else {}
    return (_workflow_fingerprint({name: value for name, value in workflow.items() if name != "extra"})["value"],
            _parameter_signature(workflow)["value"])


def _workflow_changed(before, after):
    """Whether an update changed the card's workflow or its default values (_version_key): only then is a version kept."""
    return _version_key(before) != _version_key(after)


def _kept_at(name, path):
    """When version file `name` was kept: the time in its name (version_<ms>_…), else the file's."""
    parts = name.split("_")
    return int(parts[1]) if len(parts) > 2 and parts[0] == "version" and parts[1].isdigit() else int(os.path.getmtime(path) * 1000)


def _repeated_versions(recipes_dir, filename):
    """The kept versions of card `filename` that repeat the one kept just before them (same _version_key), oldest first:
    left by renames, covers and notes before only workflow changes kept a version. The first of each run stays."""
    history_dir = _history_dir(recipes_dir, filename)
    if not os.path.isdir(history_dir):
        return []
    kept = []
    with os.scandir(history_dir) as scan:
        for entry in scan:
            if entry.is_file() and entry.name.endswith(".json"):
                kept.append((_kept_at(entry.name, entry.path), entry.name, entry.path))
    repeats, last = [], None
    for _, name, path in sorted(kept):
        try:
            data = _read_recipe(path)
        except (OSError, ValueError):
            continue
        if not isinstance(data, dict):
            continue
        key = _version_key(data)
        if key == last:
            repeats.append(name)
        last = key
    return repeats


def _tidy_recipe_history(recipes_dir, filename):
    """Moves the repeated versions of card `filename` (_repeated_versions) to the Recycle Bin; returns how many."""
    history_dir = _history_dir(recipes_dir, filename)
    names = _repeated_versions(recipes_dir, filename)
    if names:
        move_to_trash(*(resolve_within(history_dir, name) for name in names))
    return len(names)


def _archive_recipe(recipes_dir, filename, recipe, reason=None):
    """Atomically retain a bounded pre-update snapshot before replacing a recipe, with why (`reason`, see HISTORY_NOTE).
    Not when the newest kept version is the same state and no preset change rides on it."""
    history_dir = _history_dir(recipes_dir, filename, create=True)
    reason = dict(reason or {"kind": "workflow"})
    entries = []
    with os.scandir(history_dir) as scan:
        for entry in scan:
            if entry.is_file() and entry.name.endswith(".json"):
                entries.append(entry)
    entries.sort(key=lambda entry: entry.stat().st_mtime_ns, reverse=True)
    if entries and not reason.get("presets"):
        try:
            newest = _read_recipe(entries[0].path)
            if isinstance(newest, dict) and _same_state(newest, recipe):
                return False
        except (OSError, ValueError):
            pass
    now = int(time.time() * 1000)
    snapshot = {key: value for key, value in recipe.items() if key != HISTORY_NOTE}
    snapshot[HISTORY_NOTE] = {**reason, "at": now}
    version_name = f"version_{now}_{uuid.uuid4().hex[:8]}.json"
    _write_recipe(history_dir, version_name, snapshot)

    entries = []
    with os.scandir(history_dir) as scan:
        for entry in scan:
            if entry.is_file() and entry.name.endswith(".json"):
                entries.append(entry)
    entries.sort(key=lambda entry: entry.stat().st_mtime_ns, reverse=True)
    for entry in entries[MAX_HISTORY_VERSIONS - 1:-1]:  # the first stays: how the card began
        try:
            os.remove(resolve_within(history_dir, entry.name))
        except OSError:
            pass
    return True


def _history_reason(note):
    """A kept version's reason as the page shows it: {kind, fixes: [{from, to}] (at most 8), presets: count}."""
    if not isinstance(note, dict) or note.get("kind") not in REASONS:
        return None
    fixes = [{"from": str(fix.get("from"))[:500], "to": str(fix.get("to"))[:500]} for fix in note.get("fixes") or []
             if isinstance(fix, dict) and fix.get("from") and fix.get("to")][:8]
    presets = note.get("presets") if isinstance(note.get("presets"), list) else []
    return {"kind": note["kind"], "fixes": fixes, "presets": len({item.get("file") for item in presets if isinstance(item, dict)})}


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
                    note = data.get(HISTORY_NOTE) if isinstance(data.get(HISTORY_NOTE), dict) else {}
                    archived_at = note.get("at") if isinstance(note.get("at"), int) else _kept_at(entry.name, entry.path)
                    versions.append({
                        "version": version,
                        "timestamp": data.get("timestamp", 0),
                        "archived_at": archived_at,
                        "reason": _history_reason(note),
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
    versions.sort(key=lambda item: max(item["archived_at"] or 0, item["timestamp"] if isinstance(item["timestamp"], (int, float)) else 0), reverse=True)
    return versions


@lru_cache(maxsize=4096)
def _version_signature(path, _stamp):
    workflow = _read_recipe(path).get("workflow")
    return _parameter_signature(workflow)["value"] if isinstance(workflow, dict) else ""


@lru_cache(maxsize=1024)
def _file_workflow_id(path, _stamp):
    return own_id(_read_recipe(path).get("workflow"))


def _workflow_id(recipes_dir, filename):
    """The id the card's workflow has of its own, each file read once until it changes; "" when it has none."""
    try:
        path = resolve_within(recipes_dir, filename)
        stat = os.stat(path)
        return _file_workflow_id(path, (stat.st_mtime_ns, stat.st_size))
    except (AttributeError, OSError, ValueError):
        return ""


def _kept_signatures(recipes_dir, filename):
    """The parameter signatures of the card's kept versions, each file read once: what the workflow was before."""
    found = set()
    try:
        with os.scandir(_history_dir(recipes_dir, filename)) as entries:
            for entry in entries:
                if not entry.is_file(follow_symlinks=False) or not entry.name.endswith(".json"):
                    continue
                stat = entry.stat()
                if stat.st_size > _MAX_INDEXED_RECIPE_BYTES:
                    continue
                try:
                    found.add(_version_signature(entry.path, (stat.st_mtime_ns, stat.st_size)))
                except (AttributeError, OSError, ValueError):
                    continue
    except OSError:
        return []
    return sorted(found - {""})


def _delete_recipe_with_history(recipes_dir, filename):
    """Moves an explicitly selected recipe, its history and its images to the Recycle Bin."""
    path = resolve_within(recipes_dir, filename)
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    move_to_trash(path, _history_dir(recipes_dir, filename), _recipe_assets_dir(recipes_dir, filename))
