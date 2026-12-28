"""The workflows ComfyUI itself keeps (its own list, user/<who>/workflows), for the Workflows page
(web/modules/ui_comfy_workflows.js): name, folder, when it was saved, and what tells one from another when
the names do not (the model, steps, LoRAs, how many nodes, a sketch of where they stand). Read only: opening
one and putting a copy there go through ComfyUI's own page and routes (web/modules/comfy_workflows.js).
The newest are looked into, each once until its file changes; the rest are listed by name. One file is read whole for its
details page (web/modules/comfy_card.js), with the signatures its pictures are found by. And for AMB's cards: which of them
began as one of these (note_copies)."""

import asyncio
import math
import os
import re
import threading

from aiohttp import web

from .next_nodes import read_workflow
from .path_utils import resolve_within
from .recipe_store import _kept_signatures, _workflow_id
from .workflow_flow import read_flow
from .workflow_route import widget_names
from .workflow_schema import _parameter_signature, _workflow_node_signature, own_id

MAX_LISTED = 2000
MAX_READ = 300      # the newest, looked into
SKETCH = 60         # nodes drawn in a sketch, the largest
_lock = threading.Lock()
_seen = {}          # path -> (stamp, facts)


def folder_of(request):
    """Where ComfyUI keeps the workflows of who is asking, or None."""
    from server import PromptServer

    try:
        return PromptServer.instance.user_manager.get_request_user_filepath(request, "workflows", create_dir=False)
    except KeyError:
        return None  # --multi-user, and nobody is signed in


def _files(folder):
    """[(when, size, path from `folder`)], newest first. Neither ComfyUI's own notes (.index.json) nor subgraphs."""
    found = []
    for place, folders, names in os.walk(folder):
        folders[:] = [name for name in folders if not name.startswith(".") and not (place == folder and name == "subgraphs")]
        for name in names:
            if name.startswith(".") or not name.lower().endswith(".json"):
                continue
            path = os.path.join(place, name)
            try:
                stat = os.stat(path)
            except OSError:
                continue
            found.append((stat.st_mtime_ns, stat.st_size, os.path.relpath(path, folder).replace(os.sep, "/")))
    return sorted(found, reverse=True)[:MAX_LISTED]


def _pair(value):
    """Two finite numbers of a node's pos or size, saved as a list or as {"0": x, "1": y}; None when they are not."""
    pair = [value.get("0"), value.get("1")] if isinstance(value, dict) else value
    if isinstance(pair, list) and len(pair) >= 2 and all(type(item) in (int, float) and math.isfinite(item) for item in pair[:2]):
        return pair[:2]
    return None


def sketch(nodes):
    """Where the nodes stand, [[x, y, width, height]] in hundredths of the longer side, and the sketch's own [width, height]."""
    boxes = [(*pos, *size) for pos, size in ((_pair(node.get("pos")), _pair(node.get("size"))) for node in nodes) if pos and size and min(size) >= 0]
    if not boxes:
        return None
    left, top = min(box[0] for box in boxes), min(box[1] for box in boxes)
    wide, high = max(box[0] + box[2] for box in boxes) - left, max(box[1] + box[3] for box in boxes) - top
    unit = max(wide, high, 1) / 100
    largest = sorted(boxes, key=lambda box: box[2] * box[3], reverse=True)[:SKETCH]
    return {"size": [round(wide / unit, 1), round(high / unit, 1)],
            "boxes": [[round((x - left) / unit, 1), round((y - top) / unit, 1), round(w / unit, 1), round(h / unit, 1)] for x, y, w, h in largest]}


def _nodes(workflow):
    return [node for node in workflow["nodes"] if isinstance(node, dict)] if isinstance(workflow, dict) and isinstance(workflow.get("nodes"), list) else []


def facts(workflow, names=widget_names):
    """What a saved workflow is made of, or {} for a file that is none."""
    nodes = _nodes(workflow)
    if not nodes:
        return {}
    found = {"nodes": len(nodes), "sketch": sketch(nodes), "signature": _parameter_signature(workflow)["value"], "id": own_id(workflow)}
    try:
        flow = read_flow(workflow, names)
    except Exception as error:  # noqa: BLE001 - one odd file must not empty the list
        print(f"[Anomalous Browser] A ComfyUI workflow could not be read for its settings: {error!r}")
        return found
    stages = [stage for stage in flow["stages"] if stage["state"] == "run"]
    first = next((stage for stage in stages if stage["model"]), None)
    return {**found, "media": flow["media"], "model": first["model"] if first else "",
            "steps": next((stage["steps"] for stage in stages if isinstance(stage["steps"], int)), None),
            "loras": len({file for stage in stages for file, _strength in stage["loras"]})}


def listing(folder, names=widget_names):
    """{total, workflows: [{path, name, folder, modified (seconds), size, and its facts}]}, newest first."""
    rows = []
    with _lock:
        files = _files(folder) if folder and os.path.isdir(folder) else []
        kept = {}
        for at, (when, size, path) in enumerate(files):
            place, _, name = path.rpartition("/")
            row = {"path": path, "name": name[:-5].removesuffix(".app"), "folder": place, "modified": when // 10**9, "size": size}
            if at < MAX_READ:
                full = os.path.join(folder, path)
                stamp, known = _seen.get(full, (None, None))
                if stamp != (when, size):
                    known = read_workflow(full, lambda data: facts(data, names)) or {}
                kept[full] = ((when, size), known)
                row.update(known)
            rows.append(row)
        _seen.clear()
        _seen.update(kept)
    return {"total": len(rows), "workflows": rows}


def _bare(name):
    """A workflow's name to compare: without the number of a copy (as comfy_twins.js bare)."""
    return re.sub(r"\s*\(\d+\)$", "", str(name or "").strip()[:120].strip()).lower()


def note_copies(folder, recipes_dir, recipes):
    """Gives AMB's cards named like a workflow in `folder` what they were before AMB changed them (`earlier_signatures`) and
    their workflow's own id (`workflow_id`), so the page knows ComfyUI's file, as it was or changed there, for the same workflow
    (web/modules/comfy_twins.js)."""
    if not folder or not os.path.isdir(folder):
        return recipes
    names = {_bare(path.rpartition("/")[2][:-5].removesuffix(".app")) for _when, _size, path in _files(folder)}
    for recipe in recipes:
        if _bare(recipe["data"].get("name")) in names:
            earlier = _kept_signatures(recipes_dir, recipe["filename"])
            if earlier:
                recipe["data"]["earlier_signatures"] = earlier
            own = _workflow_id(recipes_dir, recipe["filename"])
            if own:
                recipe["data"]["workflow_id"] = own
    return recipes


def page(folder, path):
    """The workflow at `path` of `folder` for its details page, or None when the file is none or too large. ValueError: not
    a path listing() gives; FileNotFoundError: gone."""
    parts = path.split("/")
    if not path.lower().endswith(".json") or any(part.startswith(".") for part in parts):
        raise ValueError("Not a workflow of the list")
    full = resolve_within(folder, *parts)
    when = os.stat(full).st_mtime_ns
    workflow = read_workflow(full, lambda data: data if _nodes(data) else None)
    return workflow and {"workflow": workflow, "timestamp": when // 10**6, "parameter_signature": _parameter_signature(workflow),
                         "node_signature": _workflow_node_signature(workflow)["value"]}


async def api_comfy_workflow(request):
    """GET /anomalous/comfy_workflow?path=folder/name.json: page() of who is asking."""
    try:
        folder = folder_of(request)
        if not folder:
            raise FileNotFoundError
        data = await asyncio.to_thread(page, folder, request.query.get("path", ""))
    except ValueError:
        return web.json_response({"status": "error", "message": "Invalid path"}, status=400)
    except OSError:
        return web.json_response({"status": "error", "message": "Workflow not found"}, status=404)
    if not data:
        return web.json_response({"status": "error", "message": "Not a workflow, or too large"}, status=422)
    return web.json_response({"status": "success", "data": data})


async def api_comfy_workflows(request):
    """GET /anomalous/comfy_workflows: listing() of who is asking."""
    return web.json_response(await asyncio.to_thread(listing, folder_of(request)))


def register_routes(app):
    app.router.add_get("/anomalous/comfy_workflows", api_comfy_workflows)
    app.router.add_get("/anomalous/comfy_workflow", api_comfy_workflow)
