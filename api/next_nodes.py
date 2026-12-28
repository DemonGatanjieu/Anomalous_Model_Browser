"""What usually comes next to a node, for Tab on the canvas (web/modules/tab_complete.js): counted from the
wires of the workflows the user keeps (AMB's own and the ones ComfyUI saves) and of ComfyUI's templates and
blueprints on this computer. Only node types and socket names are counted, once a workflow; nothing is
written and nothing goes online. Counted at the first Tab and kept in memory; the user's workflows are looked
at again when their files change. For a loader (or an empty latent) it also says what the user's newest
workflow had set in it, one with the canvas's model first, so a VAE put on is the one they use with it. With
the canvas's model it gives the ready pieces (reference_blocks.py) that can run here: an upscale, a ControlNet."""

import asyncio
import json
import os
import threading
from collections import Counter, defaultdict

from aiohttp import web

from . import official_templates, pose_wiring, reference_blocks
from .backup import _comfy_workflows_dir
from .recipe_store import get_recipes_dir

# Not a step of their own: a note, a bend in a wire, a number box, a switch.
SKIP = {"Reroute", "Note", "MarkdownNote", "PrimitiveNode", "GetNode", "SetNode", "ComfySwitchNode"}
MAX_FILE = 8 << 20
MAX_OWN = 400        # the user's newest workflows
MAX_AFTER = 6        # node types given for each output type
MAX_BEFORE = 3       # and for each input
MAX_NEEDS = 40       # node types whose inputs are given with them
OWN_WEIGHT = 2       # the user's own habits count double
DOUBT = 5            # so many workflows seen before a count weighs more than what is usual for any node
LEAST = 0.15         # of the best one's score: what is rarer is left out
PIECES = ("upscale", "control_pose", "control_depth")
CONTROL_PIECES = ("control_pose", "control_depth")
_lock = threading.Lock()
_own = {}            # path -> (stamp, wires, settings), newest first
_official = None


def _graphs(data):
    """The workflow in `data` (a saved workflow, or AMB's file around one) and its subgraphs."""
    workflow = data.get("workflow") if isinstance(data, dict) and isinstance(data.get("workflow"), dict) else data
    if not isinstance(workflow, dict):
        return
    if isinstance(workflow.get("nodes"), list):
        yield workflow
    definitions = workflow.get("definitions")
    for sub in (definitions.get("subgraphs") if isinstance(definitions, dict) else None) or []:
        if isinstance(sub, dict) and isinstance(sub.get("nodes"), list):
            yield sub


def wires(data):
    """{(from type, what the wire carries, to type, its input's name)} of a saved workflow; boxes of a node left out."""
    found = set()
    for graph in _graphs(data):
        nodes = {node.get("id"): node for node in graph["nodes"] if isinstance(node, dict)}
        for link in graph.get("links") or []:
            if isinstance(link, list) and len(link) >= 6:
                start, _slot, end, target, kind = link[1:6]
            elif isinstance(link, dict):
                start, end, target, kind = (link.get(key) for key in ("origin_id", "target_id", "target_slot", "type"))
            else:
                continue
            one, two = nodes.get(start), nodes.get(end)
            inputs = two.get("inputs") if two else None
            if not one or not isinstance(inputs, list) or not isinstance(target, int) or not 0 <= target < len(inputs):
                continue
            into, a, b = inputs[target], one.get("type"), two.get("type")
            if not isinstance(into, dict) or into.get("widget") or not all(isinstance(item, str) for item in (a, b, kind, into.get("name"))) \
                    or a in SKIP or b in SKIP or "*" in kind:
                continue
            found.add((a, kind, b, into["name"]))
    return frozenset(found)


def settings(data):
    """{node type: its boxes' values} of the nodes nothing is wired into: loaders, empty latents. No pictures, no words."""
    found = {}
    for graph in _graphs(data):
        for node in graph["nodes"]:
            kind, values = (node.get("type"), node.get("widgets_values")) if isinstance(node, dict) else (None, None)
            if isinstance(kind, str) and isinstance(values, list) and ("Loader" in kind or kind.startswith("Empty")) \
                    and not any(isinstance(item, dict) and item.get("link") is not None for item in node.get("inputs") or []) \
                    and all(value is None or isinstance(value, (str, int, float)) for value in values):
                found.setdefault(kind, values)
    return found


def read_workflow(path, take):
    """take() of the workflow file at `path`, or None when it is too large or none."""
    try:
        with open(path, "rb") as source:
            raw = source.read(MAX_FILE + 1)
        return take(json.loads(raw)) if len(raw) <= MAX_FILE else None
    except (OSError, ValueError, AttributeError, TypeError, RecursionError):
        return None  # a file that is no workflow teaches nothing


class Counts:
    """Wires of many workflows: what follows (node, type), what feeds (node, input)."""

    def __init__(self, workflows):
        self.after, self.before = defaultdict(Counter), defaultdict(Counter)
        for found in workflows:
            for a, kind, b, name in found:
                self.after[a, kind][b, name] += 1
                self.after[None, kind][b, name] += 1
                self.before[b, name][a, kind] += 1


def official():
    """The counts of ComfyUI's templates and blueprints here, read once."""
    global _official
    with _lock:
        if _official is None:
            import folder_paths

            root = official_templates.package_root()
            files = sorted(root.glob("*.json")) if root else []
            blueprints = os.path.join(folder_paths.base_path, "blueprints")
            if os.path.isdir(blueprints):
                files += [os.path.join(blueprints, name) for name in sorted(os.listdir(blueprints)) if name.endswith(".json")]
            _official = Counts(found for found in (read_workflow(path, wires) for path in files) if found)
        return _official


def _own_files():
    found = []
    for folder in (get_recipes_dir(), _comfy_workflows_dir()):
        for place, folders, names in os.walk(folder):
            folders[:] = [name for name in folders if not name.startswith(".")]
            for name in names:
                if name.endswith(".json"):
                    path = os.path.join(place, name)
                    try:
                        stat = os.stat(path)
                    except OSError:
                        continue
                    found.append((stat.st_mtime_ns, stat.st_size, path))
    return sorted(found, reverse=True)[:MAX_OWN]


def own():
    """The counts of the user's workflows, the same one kept twice counted once."""
    with _lock:
        files = _own_files()
        for when, size, path in files:
            if _own.get(path, (None,))[0] != (when, size):
                _own[path] = ((when, size), *(read_workflow(path, lambda data: (wires(data), settings(data))) or (frozenset(), {})))
        kept = {path: _own[path] for _when, _size, path in files}
        _own.clear()
        _own.update(kept)
        return Counts({found for _stamp, found, _settings in _own.values() if found})


def used_settings(kinds, model=None):
    """{node type: values} the user's newest workflow has for `kinds`; one with `model` in it first, and then only such ones
    for what must fit the model (a loader)."""
    with _lock:
        rows = [values for _stamp, _found, values in _own.values() if values]
    fitting = [values for values in rows if model and any(model in each for each in values.values())]
    found = {}
    for kind in kinds:
        hit = next((values[kind] for values in (fitting or ([] if model and "Loader" in kind else rows)) if kind in values), None)
        if hit is not None:
            found[kind] = hit
    return found


def _here(kind):
    """Whether node type `kind` can be put on the canvas and costs nothing to run."""
    import nodes

    cls = nodes.NODE_CLASS_MAPPINGS.get(kind)
    return cls is not None and not getattr(cls, "API_NODE", False) and not getattr(cls, "DEPRECATED", False)


def _ranked(users, usual, anywhere, limit, but=lambda kind, socket: False):
    """[(node type, its sockets, times in the user's workflows)] best first, without what is rare beside the best and `but`
    those; from counters of (node type, socket): the user's, the templates', and (weighing little) any node's."""
    score, mine = Counter(), Counter()
    for counter, weight in ((users, OWN_WEIGHT), (usual, 1)):
        total = sum(counter.values()) + DOUBT
        for key, times in counter.items():
            score[key] += weight * times / total
    doubt = DOUBT / (sum(usual.values()) + DOUBT)
    for key, times in anywhere.items():
        score[key] += doubt * times / sum(anywhere.values())
    for (kind, _socket), times in users.items():
        mine[kind] = max(mine[kind], times)
    rows = {}
    for (kind, socket), value in sorted(score.items(), key=lambda item: (-item[1], item[0])):
        if _here(kind) and not but(kind, socket):
            rows.setdefault(kind, (value, []))[1].append(socket)
    best = max((value for value, _sockets in rows.values()), default=0)
    return [(kind, sockets, mine[kind]) for kind, (value, sockets) in rows.items() if value >= best * LEAST][:limit]


def after(node, kinds, mine, theirs):
    """{type: [{node, inputs, own}]}: what follows `node`'s outputs of `kinds`, at which of its inputs."""
    given = {}
    for kind in kinds:
        rows = _ranked(*(table.after.get((source, kind), Counter()) for table, source in ((mine, node), (theirs, node), (theirs, None))), MAX_AFTER)
        if rows:
            given[kind] = [{"node": following, "inputs": names[:3], "own": times} for following, names, times in rows]
    return given


def needs(start, mine, theirs):
    """{node type: {input: [node types that feed it]}} for the types `start` and what feeds those in turn. Where a thing
    begins, not what it passes through: a model's loader, no LoRA nobody asked for."""
    found, queue = {}, list(dict.fromkeys(start))
    inputs, passes = defaultdict(set), set()
    for table in (mine, theirs):
        for (node, name), sources in table.before.items():
            inputs[node].add(name)
            passes.update((node, carried) for _kind, carried in sources)
    for node in queue:
        if len(found) >= MAX_NEEDS:
            break
        found[node] = {}
        for name in sorted(inputs.get(node, ())):
            rows = _ranked(*(table.before.get((node, name), Counter()) for table in (mine, theirs)), {}, MAX_BEFORE,
                           lambda kind, carried: (kind, carried) in passes)
            found[node][name] = [{"node": kind, "type": carried[0]} for kind, carried, _times in rows]
            queue += [kind for kind, _carried, _times in rows[:1] if kind not in queue]
    return found


def pieces(model, loader, wanted=PIECES):
    """The ready pieces of `wanted` for the canvas's `model` (its loader's file): [{name, title, nodes, roles}], or for one that
    cannot run here yet `lacks`: "model" or the packs' names. A ControlNet only on a model whose family is certain: the
    wrong one draws noise."""
    import nodes

    kinds = reference_blocks.node_types(PIECES)
    info = {kind: {"input": nodes.NODE_CLASS_MAPPINGS[kind].INPUT_TYPES()} for kind in kinds | {"VAEDecodeTiled"} if kind in nodes.NODE_CLASS_MAPPINGS}
    base = pose_wiring.loader_base(model, loader)
    from . import model_advice

    found = []
    for name in (name for name in PIECES if name in wanted):
        if name in CONTROL_PIECES and not pose_wiring.family(base):
            continue
        title = reference_blocks.BLOCKS[name]["title"]
        try:
            built = reference_blocks.build(name, info, "$picture", lambda: base, model_advice._main_base)
        except (reference_blocks.MissingModel, reference_blocks.MissingPack) as error:
            found.append({"name": name, "title": title, "lacks": getattr(error, "packs", "model")})
            continue
        except reference_blocks.BlockError:
            continue  # turned off, or not for this model
        for spec in built["nodes"].values():
            if spec["inputs"].get("image") == "$picture":
                del spec["inputs"]["image"]  # the user's to pick: ComfyUI's own first picture stands there till then
        found.append({"name": name, "title": title, "nodes": built["nodes"], "roles": built["roles"]})
    return found


def suggest(node, kinds, model=None, loader=None, wanted=()):
    mine, theirs = own(), official()
    following = after(node, kinds, mine, theirs)
    feeding = needs([node, *(row["node"] for rows in following.values() for row in rows)], mine, theirs)
    return {"after": following, "needs": feeding, "set": used_settings(feeding, model), "pieces": pieces(model, loader, wanted) if wanted else []}


async def api_next_nodes(request):
    """GET /anomalous/next_nodes?node=KSampler&gives=LATENT[&model=...&loader=...][&pieces=upscale,control_pose]: suggest()."""
    query = request.query
    node, kinds = query.get("node", ""), [kind for kind in query.get("gives", "").split(",") if kind][:8]
    if not node or any(len(value) > 1024 for value in query.values()):
        return web.json_response({"error": "node takes a node type."}, status=400)
    return web.json_response(await asyncio.to_thread(suggest, node, kinds, query.get("model"), query.get("loader"),
                                                   query.get("pieces", "").split(",") if query.get("pieces") else ()))


def register_routes(app):
    app.router.add_get("/anomalous/next_nodes", api_next_nodes)
