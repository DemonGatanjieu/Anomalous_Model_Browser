"""Putting another local file in place of a model a saved workflow (a recipe card) names, in the card itself.

A fix is {from, to, folders}: `from` the model value the card names now (a file this computer no longer
has under that name), `to` a value ComfyUI lists in one of `folders` (folder_paths.get_filename_list),
the only kind of value taken: never a path. The details page sends one for a missing model it found a
candidate for or the person picked (web/modules/workflow_model_fix.js); Model Check's sync on the
canvas sends the ones it put in, for the card the canvas came from and any others the person ticks.

`POST /anomalous/recipe_model_fix` {filename, fixes} keeps the card as it was in its version history
first (recipe_store._archive_recipe, the same history every update keeps; one press there brings it
back), then swaps each `from` for `to` everywhere the card names it: every node's values, also inside
subgraphs and a Power Lora Loader's rows, the saved parameter summary, the hash records the workflow
carries (extra.anomalous_hashes, re-keyed and, unless the new file is the same by hash, set to the new
file's hash and size), the reading view's models; then its model references are built again, each
fixed one with the new file's identity and the note it had. A `from` ComfyUI lists is refused: only a
file this computer lacks is fixed. The card's presets holding the same dead file in the same slot follow
(preset_model_sync.py), noted with the version kept so a restore puts them back; combos stay as they were.

`POST /anomalous/recipe_stale_presets` {filename, align} names the presets an older fix left on the dead
file (preset_model_sync.stale) and, with `align`, puts them right.

`POST /anomalous/recipe_model_users` {values} names the cards whose workflow names any of `values`,
with the hash each recorded for it, so a sync can offer them (unticked) beside the card it came from.
Both only from this computer (local_guard: a POST under /anomalous/ is local unless listed open).
"""

import asyncio
import copy
import json
import os
import time

import folder_paths
import nodes
from aiohttp import web

from .folder_types import LEGACY_TYPE_ALIASES
from .local_guard import may_change
from .metadata import get_metadata
from .model_slots import _hash_record, _nodes, _record_keys, _rekey_hashes, _slashes, _swap
from . import preset_model_sync
from .recipe_constants import MAX_HISTORY_VERSIONS, MAX_RECIPE_BYTES, SHA256_PATTERN
from .recipe_schema import _enrich_recipe
from .recipe_store import _archive_recipe, _history_dir, _list_recipes, _read_recipe, _write_recipe, get_recipes_dir
from .utils import require_filename, resolve_within
from .workflow_schema import _recipe_receipt

MAX_FIXES = 32
MAX_VALUE = 500
MAX_USERS = 200


def _listed_value(folders, wanted):
    """(folder, value) for `wanted` as ComfyUI lists it in one of `folders` (every folder when none is given), slashes
    either way; ValueError when none lists it. A folder's old name ("unet") is the one ComfyUI keeps it under."""
    known = getattr(folder_paths, "folder_names_and_paths", {})
    for folder in folders or list(known):
        if not isinstance(folder, str):
            continue
        folder = folder if folder in known else LEGACY_TYPE_ALIASES.get(folder)
        if folder not in known:
            continue
        for value in folder_paths.get_filename_list(folder):
            if _slashes(value) == _slashes(wanted):
                return folder, value
    raise ValueError("Not a model file this computer lists")


def _file_identity(folder, value):
    """{hash, size} of the local file `value` in `folder`: its hash from its scanned sidecar when known, else ''."""
    path = folder_paths.get_full_path(folder, value)
    if not path or not os.path.isfile(path):
        raise ValueError("Not a model file this computer has")
    record = {"hash": "", "size": os.path.getsize(path)}
    try:
        candidate = str(get_metadata(path).get("hash") or "").strip()
        if SHA256_PATTERN.fullmatch(candidate):
            record["hash"] = candidate.lower()
    except Exception:
        pass
    return record


def _listed_in(folders, value):
    """Whether one of `folders` (any model folder when none is given) lists `value`, slashes either way. A file of the
    same name in another folder does not count: the loader would not find it there."""
    try:
        _listed_value(folders, value)
        return True
    except ValueError:
        return False


def _node_choices(node_type):
    """The model files a node of `node_type` offers in its drop-downs, as ComfyUI's own node definition lists them
    (slashes made /), or None when ComfyUI has no such node or it offers no model file (then any folder counts)."""
    node_class = nodes.NODE_CLASS_MAPPINGS.get(node_type)
    if node_class is None:
        return None
    try:
        inputs = node_class.INPUT_TYPES()
    except Exception:  # another pack's node: its definition is its own code
        return None
    choices = set()
    for group in ("required", "optional"):
        for spec in (inputs.get(group) or {}).values() if isinstance(inputs, dict) else []:
            if isinstance(spec, (list, tuple)) and spec and isinstance(spec[0], (list, tuple)):
                choices.update(_slashes(value) for value in spec[0] if preset_model_sync.is_model_file(value))
    return choices or None


def _listed_for_node():
    """listed(value, node_type) for preset_model_sync.stale: in that node's drop-downs, else in any folder."""
    known = {}

    def listed(value, node_type):
        if node_type not in known:
            known[node_type] = _node_choices(node_type)
        choices = known[node_type]
        return _slashes(value) in choices if choices is not None else _listed_in([], value)
    return listed


def parse_fixes(raw):
    """The fixes of a request, each {from, to, folder, identity}, `to` checked against ComfyUI's lists."""
    if not isinstance(raw, list) or not raw or len(raw) > MAX_FIXES:
        raise ValueError("Invalid fixes")
    fixes = []
    for item in raw:
        if not isinstance(item, dict):
            raise ValueError("Invalid fix")
        old, new, folders = item.get("from"), item.get("to"), item.get("folders")
        if not isinstance(old, str) or not old.strip() or len(old) > MAX_VALUE:
            raise ValueError("Invalid model value")
        if not isinstance(new, str) or not new.strip() or len(new) > MAX_VALUE:
            raise ValueError("Invalid model value")
        if not isinstance(folders, list) or len(folders) > 4:
            raise ValueError("Invalid model folder")
        if _listed_in(folders, old):
            raise ValueError("That model is on this computer")
        folder, value = _listed_value(folders, new)
        if value != old:
            fixes.append({"from": old, "to": value, "folder": folder, "identity": _file_identity(folder, value)})
    return fixes


def apply_fixes(recipe, fixes):
    """`recipe` with each fix made (as the module says); the number of places changed."""
    workflow = recipe["workflow"]
    params = recipe.get("params") if isinstance(recipe.get("params"), dict) else {}
    references = params.get("model_references") if isinstance(params.get("model_references"), list) else []
    changed = 0
    for fix in fixes:
        old, new = fix["from"], fix["to"]
        for node in _nodes(workflow):
            node["widgets_values"], found = _swap(node.get("widgets_values"), old, new)
            changed += found
        for key in [key for key in params if key not in ("model_references", "focusParams")]:
            params[key], found = _swap(params[key], old, new)
            changed += found
        _rekey_hashes(workflow, old, new, fix["identity"])
        for reference in references:
            if isinstance(reference, dict) and reference.get("saved_value") == old:
                # its note goes with it; its identity and cover are the new file's, read again below
                reference.update(saved_value=new)
                for field in ("identity", "origin", "preview"):
                    reference.pop(field, None)
        view = recipe.get("reading_view")
        for block in view.get("blocks", []) if isinstance(view, dict) else []:
            if isinstance(block, dict) and block.get("type") == "models":
                for item in block.get("items", []):
                    if isinstance(item, dict) and item.get("value") == old:
                        item["value"] = new
                        changed += 1
    recipe["params"] = params
    return changed


def fix_recipe(recipes_dir, filename, fixes):
    """Makes `fixes` in card `filename`, its old state kept in its history first; (receipt, changed)."""
    path = resolve_within(recipes_dir, filename)
    if os.path.getsize(path) > MAX_RECIPE_BYTES:
        raise ValueError("Recipe is too large")
    existing = _read_recipe(path)
    if not isinstance(existing, dict) or not isinstance(existing.get("workflow"), dict):
        raise ValueError("Invalid recipe")
    recipe = copy.deepcopy(existing)
    changed = apply_fixes(recipe, fixes)
    if not changed:
        raise ValueError("The workflow does not name that model")
    recipe = _enrich_recipe(recipe, recipes_dir, filename, False)
    recipe["timestamp"] = recipe["updated_timestamp"] = int(time.time() * 1000)
    # its presets holding the same dead file in the same slot follow; noted with the version kept, so a restore undoes them
    presets = preset_model_sync.plan_fix(existing["workflow"], preset_model_sync.card_presets(filename), fixes)
    reason = {"kind": "model_fix", "fixes": [{"from": fix["from"], "to": fix["to"]} for fix in fixes],
              "presets": [note for _, _, notes in presets for note in notes]}
    _archive_recipe(recipes_dir, filename, existing, reason)
    _write_recipe(recipes_dir, filename, recipe)
    preset_model_sync.write(presets)
    return _recipe_receipt(recipe, filename), changed, len(presets)


def _kept_versions(recipes_dir, filename):
    """The card's kept versions (dicts), newest first, each read once; unreadable ones skipped."""
    folder = _history_dir(recipes_dir, filename)
    versions = []
    try:
        names = sorted((name for name in os.listdir(folder) if name.endswith(".json")), reverse=True)
    except OSError:
        return versions
    for name in names[:MAX_HISTORY_VERSIONS]:
        try:
            path = resolve_within(folder, name)
            if os.path.getsize(path) <= MAX_RECIPE_BYTES:
                data = _read_recipe(path)
                if isinstance(data, dict):
                    versions.append(data)
        except (OSError, ValueError):
            continue
    return versions


def stale_presets(recipes_dir, filename, align=False):
    """The card's presets still on a dead file it was fixed away from (preset_model_sync.stale); with `align`, also put right."""
    path = resolve_within(recipes_dir, filename)
    if os.path.getsize(path) > MAX_RECIPE_BYTES:
        raise ValueError("Recipe is too large")
    recipe = _read_recipe(path)
    if not isinstance(recipe, dict) or not isinstance(recipe.get("workflow"), dict):
        raise ValueError("Invalid recipe")
    presets = preset_model_sync.card_presets(filename)
    found = preset_model_sync.stale(recipe, presets, _kept_versions(recipes_dir, filename), _listed_for_node()) if presets else []
    if align and found:
        preset_model_sync.write(preset_model_sync.plan_stale(found, presets, lambda value: _file_identity(*_listed_value([], value))))
    return [{"file": entry["file"], "name": entry["name"], "swaps": [{"from": change["from"], "to": change["to"]} for change in entry["changes"]]}
            for entry in found]


def _named(node, values):
    """The values of `values` a node names (a value of its own, or a Power Lora Loader row's)."""
    found = set()
    raw = node.get("widgets_values")
    for item in raw if isinstance(raw, list) else list(raw.values()) if isinstance(raw, dict) else []:
        if isinstance(item, str) and item in values:
            found.add(item)
        elif isinstance(item, dict) and isinstance(item.get("lora"), str) and item["lora"] in values:
            found.add(item["lora"])
    return found


def model_users(recipes_dir, values):
    """[{filename, name, values: [{value, sha256}]}]: the cards whose workflow names any of `values`."""
    wanted = set(values)
    cards = []
    for record in _list_recipes(recipes_dir, with_workflow=True):
        data = record["data"]
        workflow = data.get("workflow") if isinstance(data.get("workflow"), dict) else {}
        named = set().union(*[_named(node, wanted) for node in _nodes(workflow)]) if workflow else set()
        if not named:
            continue
        hashes = (workflow.get("extra") or {}).get("anomalous_hashes") if isinstance(workflow.get("extra"), dict) else None
        references = (data.get("params") or {}).get("model_references") if isinstance(data.get("params"), dict) else None

        def recorded(value):
            for reference in references if isinstance(references, list) else []:
                if isinstance(reference, dict) and reference.get("saved_value") == value:
                    found = _hash_record((reference.get("identity") or {}).get("sha256", ""))
                    if found:
                        return found
            for key in _record_keys(workflow, hashes, value) if isinstance(hashes, dict) else []:
                found = _hash_record(hashes[key])
                if found:
                    return found
            return ""

        cards.append({"filename": record["filename"], "name": str(data.get("name") or "")[:200],
                      "values": [{"value": value, "sha256": recorded(value)} for value in sorted(named)]})
        if len(cards) >= MAX_USERS:
            break
    return cards


def _local_only(request):
    return None if may_change(request) else web.json_response({"status": "error", "message": "Only from this computer"}, status=403)


async def api_recipe_model_fix(request):
    """{filename, fixes: [{from, to, folders}]} → the card fixed, its old state in its version history."""
    refused = _local_only(request)
    if refused:
        return refused
    try:
        payload = await request.json()
        if not isinstance(payload, dict):
            raise ValueError("Invalid request")
        filename = require_filename(payload.get("filename", ""))
        if not filename.endswith(".json"):
            raise ValueError("Invalid filename")
        fixes = await asyncio.to_thread(parse_fixes, payload.get("fixes"))
        if not fixes:
            raise ValueError("Nothing to change")
        receipt, changed, presets = await asyncio.to_thread(fix_recipe, get_recipes_dir(), filename, fixes)
    except FileNotFoundError:
        return web.json_response({"status": "error", "message": "File not found"}, status=404)
    except (AttributeError, TypeError, ValueError, json.JSONDecodeError) as error:
        return web.json_response({"status": "error", "message": str(error) or "Invalid request"}, status=400)
    except OSError:
        return web.json_response({"status": "error", "message": "Could not update recipe"}, status=500)
    return web.json_response({"status": "success", "filename": filename, "changed": changed, "receipt": receipt, "presets": presets,
                              "fixed": [{"from": fix["from"], "to": fix["to"]} for fix in fixes]})


async def api_recipe_model_users(request):
    """{values: [model value, …]} → {cards}: the saved workflows naming any of them."""
    refused = _local_only(request)
    if refused:
        return refused
    try:
        payload = await request.json()
        values = payload.get("values") if isinstance(payload, dict) else None
        if not isinstance(values, list) or not values or len(values) > MAX_FIXES \
                or not all(isinstance(value, str) and value.strip() and len(value) <= MAX_VALUE for value in values):
            raise ValueError("Invalid model values")
        cards = await asyncio.to_thread(model_users, get_recipes_dir(), values)
    except (AttributeError, TypeError, ValueError, json.JSONDecodeError) as error:
        return web.json_response({"status": "error", "message": str(error) or "Invalid request"}, status=400)
    return web.json_response({"status": "success", "cards": cards})


async def api_recipe_stale_presets(request):
    """{filename, align?} → {presets: [{file, name, swaps}]}: the card's presets still on a file it was fixed away from; aligned when asked."""
    refused = _local_only(request)
    if refused:
        return refused
    try:
        payload = await request.json()
        if not isinstance(payload, dict):
            raise ValueError("Invalid request")
        filename = require_filename(payload.get("filename", ""))
        if not filename.endswith(".json"):
            raise ValueError("Invalid filename")
        presets = await asyncio.to_thread(stale_presets, get_recipes_dir(), filename, payload.get("align") is True)
    except FileNotFoundError:
        return web.json_response({"status": "error", "message": "File not found"}, status=404)
    except (AttributeError, TypeError, ValueError, json.JSONDecodeError) as error:
        return web.json_response({"status": "error", "message": str(error) or "Invalid request"}, status=400)
    except OSError:
        return web.json_response({"status": "error", "message": "Could not update the presets"}, status=500)
    return web.json_response({"status": "success", "presets": presets})
