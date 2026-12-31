"""Which wires the user draws by hand on the canvas (web/modules/tab_habits.js sends them once they have stayed), so Tab
(next_nodes.py) soon offers what they do now, saved workflow or not. One row for each kind of wire: from node type, what it
carries, to node type, its input's name, whether that input is a box of the node, and how much it weighs: one more each time
it is drawn, a little less each time the same output goes elsewhere. Nothing else is kept, and a row only when both nodes are
installed and declare these sockets themselves: no title, prompt, file or workflow name can come in. In
user/anomalous/wire_habits.json, on this computer; a file that cannot be read starts anew."""

import asyncio
import json
import os
import re
import threading

from aiohttp import web

from . import sandbox
from .path_utils import atomic_write_json, resolve_within

MOST = 10            # what a wire can weigh, however often it was drawn
FADE = 0.9           # what is left of an output's other wires when one of them is drawn
GONE = 0.2           # below this a row is dropped
MAX_WIRES = 500      # rows, the longest unused dropped first
MAX_BATCH = 20       # wires taken at a time
MAX_FILE = 512 << 10
_NUMBER = re.compile(r"\d+$")
_PART = re.compile(r"\w+(\.\w{1,40})+", re.ASCII)  # an input a node makes as it is needed: images.image0
_lock = threading.Lock()


def _path():
    return resolve_within(sandbox.home(sandbox.real_user_directory()), "anomalous", "wire_habits.json")


def outputs(kind):
    """The types node type `kind` declares to give; none for one that is not installed."""
    import nodes

    try:
        return {given for given in getattr(nodes.NODE_CLASS_MAPPINGS.get(kind), "RETURN_TYPES", None) or () if isinstance(given, str)}
    except Exception:  # a pack's own code
        return set()


def _input(kind, name):
    """The type of input `name` as node type `kind` declares it, or None: by its name, its number aside for one of a row."""
    import nodes

    try:
        declared = nodes.NODE_CLASS_MAPPINGS[kind].INPUT_TYPES()
        inputs = {**(declared.get("optional") or {}), **(declared.get("required") or {})}
    except Exception:  # not installed, or a pack's own code
        return None
    names = {_NUMBER.sub("", item): item for item in inputs}
    own = name if name in inputs else names.get(_NUMBER.sub("", name)) or (name.split(".")[0] if _PART.fullmatch(name) else None)
    if own not in inputs:
        return None
    try:
        taken = inputs[own][0]
    except (IndexError, KeyError, TypeError):
        return None
    return taken if isinstance(taken, str) else "COMBO"


def _open(types):
    """Whether one of `types` stands for any: "*", or ComfyUI's own kinds that become what is wired in (COMFY_MATCHTYPE_V3)."""
    return any(item == "*" or item.startswith("COMFY_") for item in types)


def checked(wires):
    """The rows of `wires` ([{from, kind, to, input, box}]) that are wires between installed nodes, in those nodes' own words."""
    rows = []
    for wire in wires[:MAX_BATCH] if isinstance(wires, list) else ():
        start, carried, end, name = (wire.get(key) if isinstance(wire, dict) else None for key in ("from", "kind", "to", "input"))
        if not all(isinstance(item, str) and item for item in (start, carried, end, name)) or "*" in carried:
            continue
        given, taken = outputs(start), set((_input(end, name) or "").split(",")) - {""}
        if carried in given | taken and all(carried in types or _open(types) for types in (given, taken)):
            rows.append((start, carried, end, name, wire.get("box") is True))
    return rows


def read():
    """{(from type, what it carries, to type, input, box): weight}, the longest unused first."""
    try:
        with open(_path(), "rb") as source:
            data = json.loads(source.read(MAX_FILE))
    except (OSError, ValueError, RecursionError):
        return {}
    rows = data.get("wires") if isinstance(data, dict) else None
    return {tuple(row[:5]): row[5] for row in (rows if isinstance(rows, list) else [])[-MAX_WIRES:]
            if isinstance(row, list) and len(row) == 6 and all(isinstance(item, str) for item in row[:4]) and isinstance(row[4], bool)
            and isinstance(row[5], (int, float)) and 0 < row[5] <= MOST}


def drawn(kept, rows):
    """`kept` (as read() gives it) once `rows` were drawn too."""
    for row in rows:
        times = kept.pop(row, 0)
        kept = {other: weight * FADE if other[:2] == row[:2] else weight for other, weight in kept.items()}
        kept[row] = min(MOST, times + 1)
    return {row: weight for row, weight in list(kept.items())[-MAX_WIRES:] if weight >= GONE}


def remember(wires):
    """Counts `wires` the user drew; how many of them were."""
    rows = checked(wires)
    if rows:
        with sandbox.store_switch_lock, _lock:
            os.makedirs(os.path.dirname(_path()), exist_ok=True)
            atomic_write_json(_path(), {"version": 1, "wires": [[*row, round(weight, 3)] for row, weight in drawn(read(), rows).items()]})
    return len(rows)


async def api_remember(request):
    """POST /anomalous/wire_habits {"wires": [{from, kind, to, input, box}]}"""
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict) or not isinstance(body.get("wires"), list):
        return web.json_response({"error": "wires takes a list."}, status=400)
    return web.json_response({"kept": await asyncio.to_thread(remember, body["wires"])})


def register_routes(app):
    app.router.add_post("/anomalous/wire_habits", api_remember)
