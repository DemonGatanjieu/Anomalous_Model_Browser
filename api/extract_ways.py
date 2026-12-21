"""How a skeleton and a depth map are read from a picture: the built-in block, or one saved workflow the user set as
their own way (user/anomalous/extract_ways.json, a file name each). A saved workflow that is gone falls back to the
built-in way, and says so."""
import json
import os
import threading

from . import control_extract, sandbox
from .path_utils import atomic_write_json, require_filename, resolve_within

_lock = threading.Lock()


def _path():
    return resolve_within(sandbox.home(sandbox.real_user_directory()), "anomalous", "extract_ways.json")


def _saved():
    try:
        with open(_path(), encoding="utf-8") as file:
            data = json.load(file)
    except (OSError, ValueError):
        return {}
    return {kind: name for kind, name in data.items() if kind in control_extract.BLOCK_OF and isinstance(name, str)} if isinstance(data, dict) else {}


def _recipe(filename):
    """The saved workflow's name, or None when it is not there."""
    from .recipe_store import _read_recipe, get_recipes_dir

    try:
        data = _read_recipe(resolve_within(get_recipes_dir(), require_filename(filename)))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get("workflow"), dict):
        return None
    return str(data.get("name") or filename)


def _laid_out(kind, info):
    """The built-in way's nodes for a workflow tab of the user's own, its picture left to ComfyUI's first one."""
    nodes = control_extract.builtin_prompt(kind, info)
    for spec in nodes.values():
        if spec["class_type"] == "LoadImage":
            spec["inputs"] = {}
    return nodes


def ways(info=None):
    """{pose, depth}: the built-in way here with its `nodes`, and the user's own one ({filename, name}; `gone` when it
    was deleted)."""
    info = control_extract.installed() if info is None else info
    saved, out = _saved(), {}
    for kind in control_extract.BLOCK_OF:
        name = _recipe(saved[kind]) if kind in saved else None
        builtin = control_extract.builtin(kind, info)
        if builtin["usable"] and builtin["on"]:
            builtin["nodes"] = _laid_out(kind, info)
        out[kind] = {"builtin": builtin, "own": {"filename": saved[kind], "name": name} if name else None,
                     "gone": kind in saved and not name}
    return out


def choose(data):
    """Sets or (filename null) clears the user's own way for `kind`."""
    kind, filename = data.get("kind"), data.get("filename")
    if not isinstance(kind, str) or kind not in control_extract.BLOCK_OF or (filename is not None and not (isinstance(filename, str) and filename.endswith(".json"))):
        raise ValueError("Expected kind pose or depth, and a saved workflow or null.")
    if filename is not None and _recipe(filename) is None:
        raise FileNotFoundError
    with sandbox.store_switch_lock, _lock:
        saved = _saved()
        saved.pop(kind, None)
        if filename is not None:
            saved[kind] = filename
        os.makedirs(os.path.dirname(_path()), exist_ok=True)
        atomic_write_json(_path(), saved)
    return ways()


async def api_ways(request):
    return await control_extract.handle(ways)


async def api_choose(request):
    return await control_extract.handle(choose, await control_extract.body_of(request) or {})


def register_routes(app):
    app.router.add_get("/anomalous/extract/ways", api_ways)
    app.router.add_post("/anomalous/extract/ways", api_choose)
