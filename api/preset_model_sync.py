"""A card's presets (anomalous_parameters, each a copy of the card's workflow with other values) kept in step
when one of the card's missing models is fixed, so a preset saved with the same values as the card does not
turn up as "1 处不同" pointing at the dead file.

plan_fix(card workflow, presets, fixes): for each fix {from, to, identity}, the slots of the card's workflow
holding `from` (model_slots: scope, node id, index; a Power Lora Loader row its own); a preset whose node of
that scope and id holds `from` at that index gets `to` there, its hash records re-keyed as the card's are, its
saved summary and references renamed, its parameter_signature computed again. A preset holding another model
in that slot is left as it was. Each change is noted ({file, scope, node, index, from, to, hashes}) in the
version the card keeps before the fix (recipe_store, `_archived.presets`), so restoring that version puts
the presets back too (revert): only a slot still holding `to` goes back; the backup kept before the restore
notes the reverse, so restoring the backup makes the fix again.

stale(card, presets, history, listed): presets of a card fixed before presets were kept in step (or by hand)
still holding a file this computer does not have, where the card now holds a file it does at the same slot
and the card once held the preset's file there (a version in its history) or recorded the same hash for both:
offered on the details page, aligned on the person's press. Presets are read and written in the folder
parameters.get_parameters_dir() gives, at most MAX_PRESETS of one card.
"""

import copy
import json
import os

from .model_slots import _hash_record, _hashes, _put_back_hashes, _rekey_hashes, _swap, model_slots, node_at, set_slot, slot_value, slots_of
from .parameters import _invalidate_parameter_notebooks_cache, get_parameters_dir
from .recipe_constants import MAX_RECIPE_BYTES
from .recipe_store import _write_recipe
from .utils import resolve_within
from .workflow_schema import _parameter_signature

MAX_PRESETS = 200
MODEL_FILE = (".safetensors", ".ckpt", ".pt", ".bin", ".pth", ".sft", ".gguf")
PARAMS_SKIPPED = ("model_references", "focusParams")


def is_model_file(value):
    return isinstance(value, str) and value.lower().endswith(MODEL_FILE)


def card_presets(recipe_filename):
    """[(file, data)]: the presets saved for card `recipe_filename` (unreadable or too large ones skipped)."""
    folder = get_parameters_dir()
    found = []
    try:
        names = sorted(name for name in os.listdir(folder) if name.endswith(".json"))
    except OSError:
        return found
    for name in names:
        try:
            path = resolve_within(folder, name)
            if os.path.getsize(path) > MAX_RECIPE_BYTES:
                continue
            with open(path, "r", encoding="utf-8") as preset_file:
                data = json.load(preset_file)
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and data.get("recipe_filename") == recipe_filename and isinstance(data.get("workflow"), dict):
            found.append((name, data))
            if len(found) >= MAX_PRESETS:
                break
    return found


def _rename(data, old, new):
    """A preset's saved summary and references naming `old` now name `new` (its notes are the person's words)."""
    params = data.get("params") if isinstance(data.get("params"), dict) else None
    if params is None:
        return
    for key in [key for key in params if key not in PARAMS_SKIPPED]:
        params[key], _ = _swap(params[key], old, new)
    for reference in params.get("model_references") if isinstance(params.get("model_references"), list) else []:
        if isinstance(reference, dict) and reference.get("saved_value") == old:
            reference["saved_value"] = new
            for field in ("identity", "origin", "preview"):
                reference.pop(field, None)


def _apply(data, file, changes):
    """Makes `changes` (each {scope, node, index, from, to, identity?}) in preset `data`; the notes of what it did."""
    workflow = data["workflow"]
    done = []
    for change in changes:
        node = node_at(workflow, change["scope"], change["node"])
        if node is None or slot_value(node, change["index"]) != change["from"]:
            continue
        set_slot(node, change["index"], change["to"])
        done.append({"file": file, "scope": change["scope"], "node": change["node"], "index": change["index"],
                     "from": change["from"], "to": change["to"], "hashes": []})
    for note in done:
        identity = next((change.get("identity") for change in changes if change["from"] == note["from"] and change.get("identity")), None)
        if identity and not any(earlier["from"] == note["from"] and earlier["hashes"] for earlier in done):
            note["hashes"] = _rekey_hashes(workflow, note["from"], note["to"], identity)
        _rename(data, note["from"], note["to"])
    if done:
        data["parameter_signature"] = _parameter_signature(workflow)
    return done


def plan_fix(workflow, presets, fixes):
    """[(file, data, notes)] of the presets the fixes change, `data` already changed (not yet written)."""
    changes = []
    for fix in fixes:
        for scope, node_id, index in slots_of(workflow, fix["from"]):
            changes.append({"scope": scope, "node": node_id, "index": index, "from": fix["from"], "to": fix["to"], "identity": fix["identity"]})
    planned = []
    for file, data in presets:
        data = copy.deepcopy(data)
        notes = _apply(data, file, changes)
        if notes:
            planned.append((file, data, notes))
    return planned


def write(planned):
    """Writes each planned preset; the number written."""
    folder = get_parameters_dir()
    for file, data, _ in planned:
        _write_recipe(folder, file, data)
    if planned:
        _invalidate_parameter_notebooks_cache()
    return len(planned)


def plan_revert(recipe_filename, notes):
    """[(file, data, reverse notes)]: the preset changes `notes` (kept with a version) undone where a slot still holds the new file."""
    if not isinstance(notes, list) or not notes:
        return []
    presets = dict(card_presets(recipe_filename))
    planned = []
    for file in sorted({note.get("file") for note in notes if isinstance(note, dict) and isinstance(note.get("file"), str)}):
        if file not in presets:
            continue
        data = copy.deepcopy(presets[file])
        workflow = data["workflow"]
        reverse = []
        for note in [note for note in notes if isinstance(note, dict) and note.get("file") == file]:
            node = node_at(workflow, str(note.get("scope") or ""), note.get("node"))
            index, old, new = note.get("index"), note.get("from"), note.get("to")
            if node is None or not isinstance(old, str) or not isinstance(new, str) or slot_value(node, index) != new:
                continue
            set_slot(node, index, old)
            made = _put_back_hashes(workflow, note.get("hashes"))
            _rename(data, new, old)
            reverse.append({"file": file, "scope": note.get("scope") or "", "node": note.get("node"), "index": index,
                            "from": new, "to": old, "hashes": made})
        if reverse:
            data["parameter_signature"] = _parameter_signature(workflow)
            planned.append((file, data, reverse))
    return planned


def stale(recipe, presets, history, listed):
    """[{file, name, changes}]: presets still holding a file this computer lacks where the card was fixed (as the module says).
    `history`: the card's kept versions (dicts); `listed(value, node_type)`: whether that node finds the value here."""
    workflow = recipe.get("workflow") if isinstance(recipe.get("workflow"), dict) else {}
    own = model_slots(workflow, is_model_file)
    once = {}
    for version in history:
        for slot, value in model_slots(version.get("workflow") or {}, is_model_file).items() if isinstance(version, dict) else []:
            once.setdefault(slot, set()).add(value)
    card_hashes = _hashes(workflow) or {}

    def recorded(hashes, node_id, value):
        return _hash_record((hashes or {}).get(f"{node_id}_{value}") or (hashes or {}).get(value))

    found = []
    for file, data in presets:
        changes = []
        preset_workflow = data["workflow"]
        for slot, value in model_slots(preset_workflow, is_model_file).items():
            now = own.get(slot)
            node_type = str((node_at(preset_workflow, slot[0], slot[1]) or {}).get("type") or "")
            if not now or now == value or listed(value, node_type) or not listed(now, node_type):
                continue
            same_hash = recorded(_hashes(preset_workflow), slot[1], value) and \
                recorded(_hashes(preset_workflow), slot[1], value) == recorded(card_hashes, slot[1], now)
            if value in once.get(slot, set()) or same_hash:
                changes.append({"scope": slot[0], "node": slot[1], "index": slot[2], "from": value, "to": now})
        if changes:
            found.append({"file": file, "name": str(data.get("name") or "")[:200], "changes": changes})
    return found


def plan_stale(found, presets, identity_of):
    """[(file, data, notes)] aligning the `found` presets (stale()), each new file's identity from `identity_of(value)`."""
    by_file = dict(presets)
    planned = []
    for entry in found:
        data = copy.deepcopy(by_file[entry["file"]])
        changes = [{**change, "identity": identity_of(change["to"])} for change in entry["changes"]]
        notes = _apply(data, entry["file"], changes)
        if notes:
            planned.append((entry["file"], data, notes))
    return planned
