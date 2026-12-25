"""A preset's values saved over, and the set of a card's own values kept in step with it.

`POST /anomalous/update_parameter` {filename, workflow, params} puts new values in a preset; its name, tags and
notes stay. The file as it was goes to the Recycle Bin first, so nothing is lost to a press on "Save back".

Saving a card also keeps a set of its own values (recipe_save.js persistRecipe), which the pages leave out while
it equals the card. When the card's values change, by an update or a version put back, that set follows
(follow_card); it would otherwise turn up as a preset nobody made.
"""
import asyncio
import json
import os
import time

from aiohttp import web

from .parameters import _invalidate_parameter_notebooks_cache, get_parameters_dir
from .path_utils import file_creation
from .preset_model_sync import card_presets, write
from .recipe_constants import MAX_RECIPE_BYTES
from .trash import move_to_trash, trash_failure
from .utils import require_filename, resolve_within
from .workflow_schema import _parameter_signature


def _signature(data):
    workflow = data.get("workflow") if isinstance(data, dict) else None
    return _parameter_signature(workflow)["value"] if isinstance(workflow, dict) else ""


def follow_card(filename, before, after):
    """The set saved with card `filename` (its name, its values as `before`) takes the values it has in `after`; how many did."""
    old, new = _signature(before), _signature(after)
    if not old or old == new:
        return 0
    planned = []
    for file, data in card_presets(filename):
        if data.get("name") == before.get("name") and _signature(data) == old:
            planned.append((file, {**data, "workflow": after["workflow"], "params": after.get("params") or {},
                                   "parameter_signature": _parameter_signature(after["workflow"])}, []))
    return write(planned)


def save_over(folder, filename, workflow, params):
    """Writes `workflow`'s values into preset `filename`, the old file in the Recycle Bin."""
    path = resolve_within(folder, filename)
    if os.path.getsize(path) > MAX_RECIPE_BYTES:
        raise ValueError("Preset is too large")
    with open(path, "r", encoding="utf-8") as preset_file:
        data = json.load(preset_file)
    if not isinstance(data, dict) or not isinstance(data.get("workflow"), dict):
        raise ValueError("Invalid preset")
    data.update(workflow=workflow, params=params, parameter_signature=_parameter_signature(workflow), timestamp=int(time.time() * 1000))
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) > MAX_RECIPE_BYTES:
        raise ValueError("Preset is too large")
    handle, temp_path = file_creation.mkstemp(prefix=".parameter-", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(handle, "wb") as temp_file:
            temp_file.write(encoded)
            temp_file.flush()
            os.fsync(temp_file.fileno())
        move_to_trash(path)
        os.replace(temp_path, path)
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


async def api_update_parameter(request):
    try:
        payload = await request.json()
        filename = require_filename(payload.get("filename", ""))
        workflow, params = payload.get("workflow"), payload.get("params") or {}
        if not filename.endswith(".json") or not isinstance(workflow, dict) or not isinstance(params, dict):
            raise ValueError("Invalid preset")
        await asyncio.to_thread(save_over, get_parameters_dir(), filename, workflow, params)
    except FileNotFoundError:
        return web.json_response({"status": "error", "message": "Preset not found"}, status=404)
    except (AttributeError, ValueError):
        return web.json_response({"status": "error", "message": "Invalid preset"}, status=400)
    except OSError as exc:
        return web.json_response({"status": "error", "message": trash_failure(exc)}, status=500)
    _invalidate_parameter_notebooks_cache()
    return web.json_response({"status": "success", "filename": filename})
