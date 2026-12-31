"""What usually comes next to a node, for Tab on the canvas (web/modules/tab_complete.js): counted from the
wires of the workflows the user keeps (AMB's own and the ones ComfyUI saves) and of ComfyUI's templates and
blueprints on this computer. Only node types and socket names are counted, once a workflow; nothing is
written and nothing goes online. Counted at the first Tab and kept in memory; the user's workflows are looked
at again when their files change. For a loader (or an empty latent) it also says what the user's newest
workflow had set in it, one with the canvas's model first, so a VAE put on is the one they use with it. With
the canvas's model it gives the ready pieces (reference_blocks.py) that can run here: an upscale, a ControlNet.
And the user's own combos that are groups of nodes: those that wait for a wire the node can give, or for none.
What the user wires by hand (wire_habits.py) counts too, most of all when it is recent: twice leads what is merely usual,
once does not. For a wire being drawn from one socket (port) only that socket is asked about, a node's boxes included."""

import asyncio
import json
import os
import threading
from collections import Counter, defaultdict

from aiohttp import web

from . import official_templates, pose_wiring, reference_blocks, wire_habits
from .backup import _comfy_workflows_dir
from .notebooks import PARTS, _list_notebooks, get_notebooks_dir
from .recipe_store import get_recipes_dir

# Not a step of their own: a note, a bend in a wire, a number box, a switch.
SKIP = {"Reroute", "Note", "MarkdownNote", "PrimitiveNode", "GetNode", "SetNode", "ComfySwitchNode"}
MAX_FILE = 8 << 20
MAX_COMBOS = 24      # the newest that fit
STARTS = ("CheckpointLoaderSimple", "UNETLoader", "LoadImage")  # what a canvas begins with
MAX_OWN = 400        # the user's newest workflows
MAX_AFTER = 6        # node types given for each output type
MAX_BEFORE = 3       # and for each input
MAX_NEEDS = 40       # node types whose inputs are given with them
OWN_WEIGHT = 2       # the user's own habits count double
DRAWN_WEIGHT = 5     # what they wire by hand counts most, but only once there is some of it (DRAWN_DOUBT): drawn once it comes to
DRAWN_DOUBT = 8      # 0.56, twice 1, ten times 2.8; what all templates do comes to 1, what all the user's workflows do to 2 more
HABIT = 1.5          # what was drawn as often as this, more than once, is called a habit
DOUBT = 5            # so many workflows seen before a count weighs more than what is usual for any node
LEAST = 0.15         # of the best one's score: what is rarer is left out
RARE = 0.05          # so is what only the templates do, when all of them together do it this seldom beside the commonest thing there:
OFTEN = 0.2          # a node of another trade (finding faces, poses), unless this much of what goes there is that
PIECES = ("upscale", "control_pose", "control_depth")
CONTROL_PIECES = ("control_pose", "control_depth")
_lock = threading.Lock()
_own = {}            # path -> (stamp, wires, settings, wires into boxes), newest first
_official = None     # (Counts without the wires into boxes, with them)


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


def wires(data, boxes=False):
    """{(from type, what the wire carries, to type, its input's name)} of a saved workflow; boxes of a node left out, or
    (`boxes`) only those."""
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
            if not isinstance(into, dict) or bool(into.get("widget")) != boxes or not all(isinstance(item, str) for item in (a, b, kind, into.get("name"))) \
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
            # Not read(MAX_FILE + 1): that sets as many bytes aside for each of some 850 small files, a second in all.
            return take(json.loads(source.read())) if os.fstat(source.fileno()).st_size <= MAX_FILE else None
    except (OSError, ValueError, AttributeError, TypeError, RecursionError):
        return None  # a file that is no workflow teaches nothing


class Counts:
    """Wires of many workflows: what follows (node, type), what feeds (node, input), what gives a type."""

    def __init__(self, workflows=()):
        self.after, self.before, self.gives = defaultdict(Counter), defaultdict(Counter), defaultdict(Counter)
        for found in workflows:
            for wire in found:
                self.add(*wire)

    def add(self, a, kind, b, name, times=1):
        self.after[a, kind][b, name] += times
        self.after[None, kind][b, name] += times
        self.before[b, name][a, kind] += times
        self.gives[kind][a, kind] += times


def official(boxes=False):
    """The counts of ComfyUI's templates and blueprints here, read once; `boxes`: the wires into a node's boxes too."""
    global _official
    with _lock:
        if _official is None:
            import folder_paths

            root = official_templates.package_root()
            files = [path for path in sorted(root.glob("*.json")) if not path.name.startswith("index.")] if root else []
            blueprints = os.path.join(folder_paths.base_path, "blueprints")
            if os.path.isdir(blueprints):
                files += [os.path.join(blueprints, name) for name in sorted(os.listdir(blueprints)) if name.endswith(".json")]
            read = [found for found in (read_workflow(path, lambda data: (wires(data), wires(data, True))) for path in files) if found]
            _official = Counts(found for found, _boxes in read), Counts(found | into for found, into in read)
        return _official[boxes]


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


def own(boxes=False):
    """The counts of the user's workflows, the same one kept twice counted once; `boxes` as in official()."""
    with _lock:
        files = _own_files()
        for when, size, path in files:
            if _own.get(path, (None,))[0] != (when, size):
                _own[path] = ((when, size), *(read_workflow(path, lambda data: (wires(data), settings(data), wires(data, True))) or (frozenset(), {}, frozenset())))
        kept = {path: _own[path] for _when, _size, path in files}
        _own.clear()
        _own.update(kept)
        return Counts({found | into if boxes else found for _stamp, found, _settings, into in _own.values()})


def drawn(fresh=(), boxes=False):
    """The counts of what the user wires by hand, with `fresh` ones that are not kept yet (wire_habits.checked)."""
    counts = Counts()
    for (a, kind, b, name, box), weight in wire_habits.drawn(wire_habits.read(), fresh).items():
        if (boxes or not box) and not {a, b} & SKIP:
            counts.add(a, kind, b, name, weight)
    return counts


def used_settings(kinds, model=None):
    """{node type: values} the user's newest workflow has for `kinds`; one with `model` in it first, and then only such ones
    for what must fit the model (a loader)."""
    with _lock:
        rows = [values for _stamp, _found, values, _boxes in _own.values() if values]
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


def _ranked(users, usual, by_hand, anywhere, limit, but=lambda kind, socket: False):
    """[(node type, its sockets, times the user did it)] best first, without what is rare beside the best and `but`
    those; from counters of (node type, socket): the user's workflows', the templates', what they wire by hand, and
    (weighing little) any node's."""
    score, mine = Counter(), Counter()
    for counter, weight, least in ((users, OWN_WEIGHT, DOUBT), (usual, 1, DOUBT), (by_hand, DRAWN_WEIGHT, DRAWN_DOUBT)):
        total = sum(counter.values()) + least
        for key, times in counter.items():
            score[key] += weight * times / total
    seen = sum(usual.values()) + DOUBT
    for key, times in anywhere.items():
        score[key] += DOUBT / seen * times / sum(anywhere.values())
    common = max((anywhere.get(key, 0) for key in usual), default=0)
    odd = {key for key, times in usual.items() if anywhere.get(key, 0) < RARE * common and times < OFTEN * seen} - {*users, *by_hand}
    for (kind, _socket), times in (*users.items(), *((key, int(times)) for key, times in by_hand.items() if times >= HABIT)):
        mine[kind] = max(mine[kind], times)
    rows = {}
    for (kind, socket), value in sorted(score.items(), key=lambda item: (-item[1], item[0])):
        if (kind, socket) not in odd and _here(kind) and not but(kind, socket):
            rows.setdefault(kind, (value, []))[1].append(socket)
    best = max((value for value, _sockets in rows.values()), default=0)
    return [(kind, sockets, mine[kind]) for kind, (value, sockets) in rows.items() if value >= best * LEAST][:limit]


def after(node, kinds, mine, theirs, by_hand=Counts()):
    """{type: [{node, inputs, own}]}: what follows `node`'s outputs of `kinds`, at which of its inputs."""
    given = {}
    for kind in kinds:
        rows = _ranked(*(table.after.get((source, kind), Counter()) for table, source in ((mine, node), (theirs, node), (by_hand, node), (theirs, None))), MAX_AFTER)
        if rows:
            given[kind] = [{"node": following, "inputs": names[:3], "own": times} for following, names, times in rows]
    return given


def before(node, name, kind, mine, theirs, by_hand):
    """[{node, type, own}]: what feeds input `name`, of type `kind`, of `node`."""
    rows = _ranked(*(table.before.get((node, name), Counter()) for table in (mine, theirs, by_hand)), theirs.gives.get(kind, Counter()), MAX_AFTER)
    return [{"node": giving, "type": carried[0], "own": times} for giving, carried, times in rows]


def needs(start, mine, theirs, by_hand=Counts()):
    """{node type: {input: [node types that feed it]}} for the types `start` and what feeds those in turn. Where a thing
    begins, not what it passes through: a model's loader, no LoRA nobody asked for."""
    found, queue = {}, list(dict.fromkeys(start))
    inputs, passes = defaultdict(set), set()
    for table in (mine, theirs, by_hand):
        for (node, name), sources in table.before.items():
            inputs[node].add(name)
            passes.update((node, carried) for _kind, carried in sources)
    for node in queue:
        if len(found) >= MAX_NEEDS:
            break
        found[node] = {}
        for name in sorted(inputs.get(node, ())):
            rows = _ranked(*(table.before.get((node, name), Counter()) for table in (mine, theirs, by_hand)), {}, MAX_BEFORE,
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


def _waits(structure):
    return {item.get("type") for item in structure.get("open") or [] if isinstance(item, dict)}


def _gives(structure, kind):
    """Whether a node of the group gives `kind`."""
    return any(isinstance(item, dict) and isinstance(item.get("type"), str) and kind in wire_habits.outputs(item["type"]) for item in structure.get("nodes") or [])


def combos(kinds):
    """The user's combos that wait for a wire of one of `kinds`, or for none at all."""
    return _combos(lambda structure: not _waits(structure) or not _waits(structure).isdisjoint(kinds))


def _combos(fits):
    """The user's combos that are groups of nodes and whose structure `fits`, newest first: [{name, structure, values}]. The
    cards of the Characters page (PARTS) are not among them."""
    directory, found = get_notebooks_dir(), []
    for note in _list_notebooks():
        data = note["data"]
        structure = data.get("structure")
        if data.get("kind") != "nodes" or data.get("about") in PARTS or not isinstance(structure, dict):
            continue
        if not fits(structure):
            continue
        try:
            when = os.path.getmtime(os.path.join(directory, note["filename"]))
        except OSError:
            continue  # gone since the list was read
        found.append((when, {"name": note["name"], "structure": structure, "values": data.get("values") or {}}))
    return [combo for _when, combo in sorted(found, key=lambda item: -item[0])[:MAX_COMBOS]]


def start():
    """For a place on the canvas with no node picked: what a canvas begins with, what the user begins with most first, each as
    they last had it, and the combos that wait for nothing."""
    own()
    with _lock:
        used = Counter(kind for _stamp, found, *_rest in _own.values() for kind in {wire[0] for wire in found})
    kinds = sorted((kind for kind in STARTS if _here(kind)), key=lambda kind: -used[kind])
    return {"start": [{"node": kind, "own": used[kind]} for kind in kinds], "set": used_settings(kinds), "combos": combos(())}


def suggest(node, kinds, model=None, loader=None, wanted=(), takes=(), fresh=()):
    tables = own(), official(), drawn(fresh)
    following = after(node, kinds, *tables)
    feeding = needs([node, *(row["node"] for rows in following.values() for row in rows)], *tables)
    return {"after": following, "needs": feeding, "set": used_settings(feeding, model),
            "pieces": pieces(model, loader, wanted) if wanted else [], "combos": combos({*kinds, *takes})}


def port(node, kind, name=None, model=None, loader=None, wanted=(), fresh=()):
    """For a wire drawn from one socket of `node`: from its output of type `kind` what usually follows (`after`) and the combos
    that wait for such a wire, or from its input `name` what usually feeds it (`before`) and the combos that give one."""
    wide = own(True), official(True), drawn(fresh, True)
    if name is None:
        found = {"after": after(node, [kind], *wide)}
        kinds, fits = [row["node"] for row in found["after"].get(kind, [])], lambda structure: kind in _waits(structure)
    else:
        found = {"before": before(node, name, kind, *wide)}
        kinds, fits = [row["node"] for row in found["before"]], lambda structure: _gives(structure, kind)
    feeding = needs(kinds, own(), official(), drawn(fresh))
    return {**found, "needs": feeding, "set": used_settings(feeding, model),
            "pieces": pieces(model, loader, wanted) if wanted else [], "combos": _combos(fits)}


def english():
    """{node type: ComfyUI's English name} of all nodes here: the page has only the names in its own language."""
    import nodes

    return {kind: nodes.NODE_DISPLAY_NAME_MAPPINGS.get(kind) or kind for kind in nodes.NODE_CLASS_MAPPINGS}


def _fresh(query):
    """The wires the page knows the user drew a moment ago, before they are kept; what is none is left out."""
    try:
        return wire_habits.checked(json.loads(query.get("fresh", "[]")))
    except (ValueError, RecursionError):
        return []


async def api_next_nodes(request):
    """GET /anomalous/next_nodes?node=KSampler&gives=LATENT&takes=MODEL[&model=...&loader=...][&pieces=upscale]: suggest();
    ?node=KSampler&port=LATENT[&input=latent_image][&model=...]: port(); ?start=1: start(); ?names=1: english(). With `fresh` the wires just drawn."""
    query = request.query
    if query.get("names") == "1":
        return web.json_response(english())
    if query.get("start") == "1":
        return web.json_response(await asyncio.to_thread(start))
    node, kinds = query.get("node", ""), [kind for kind in query.get("gives", "").split(",") if kind][:8]
    if not node or any(len(value) > 1024 for value in query.values()):
        return web.json_response({"error": "node takes a node type."}, status=400)

    def answer():
        fresh, model, loader = _fresh(query), query.get("model"), query.get("loader")
        wanted = query["pieces"].split(",") if query.get("pieces") else ()
        if query.get("port"):
            return port(node, query["port"], query.get("input"), model, loader, wanted, fresh)
        return suggest(node, kinds, model, loader, wanted, query.get("takes", "").split(","), fresh)

    return web.json_response(await asyncio.to_thread(answer))


def register_routes(app):
    app.router.add_get("/anomalous/next_nodes", api_next_nodes)
