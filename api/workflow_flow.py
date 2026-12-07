"""A saved workflow's flow for the AI, read from the serialized graph alone the way the workflow page reads it
(web/modules/recipe_flow.js), on the graph facts Current node shares (node_context.py: the stages in the
order they run, the model chain with its LoRAs, a Primitive or switch read back), subgraphs opened first
(workflow_graph.py). Each stage that runs: its job (what it starts from, what the flow puts out), the model
file and LoRAs (with strengths) it is fed, the control models patched in, its steps or the part of a split
(a split sampler's scheduler, a list of sigmas, SplitSigmas), its redraw strength and an enlargement
before it. Then the picture nodes after the samplers, what the flow puts out (picture, video, sound, 3D
model) and a video's frames and frame rate. A value wired in from somewhere that is not a plain value is
not known and left out, never guessed. Widget names come from ComfyUI's node types (`names`)."""

import math
import re

from . import node_context as nc
from .workflow_graph import flatten_workflow

SAVE = re.compile(r"^(SaveImage|PreviewImage)|save|VideoCombine", re.I)
VIDEO_SAVE = re.compile(r"SaveVideo|SaveWEBM|SaveAnimated|VideoCombine", re.I)
PLUMBING = re.compile(r"^(Reroute|Primitive|Note|MarkdownNote)|Decode|Encode|Switch|Loop|Batch|Trim|Slice|ImageSize|Compare", re.I)
OUT_3D = re.compile(r"^(MESH|VOXEL|FILE_3D|GAUSSIAN|SPLAT|POINT)")
NUMBER = r"-?(?:\d+\.?\d*|\.\d+)"
SIGMA_LIST = re.compile(rf"^\s*{NUMBER}(?:\s*,\s*{NUMBER})+\s*,?\s*$")
CONDITIONING = ("positive", "negative", "conditioning")
FRAMES = ("length", "frames", "num_frames", "video_frames", "frame_count")
RATES = ("fps", "frame_rate")
MISSING = object()  # a node without such a widget (None: wired in, not known)


def _finite(value):
    return value if type(value) in (int, float) and math.isfinite(value) else None


def _primitive(node):
    return str(node.get("type", "")).startswith("Primitive")


class _Graph:
    def __init__(self, workflow, names):
        flat = flatten_workflow(workflow if isinstance(workflow, dict) else {})
        self.nodes, self.parents, self.models = nc.graph_of(flat)
        self.names, self._named = names, {}
        origins = {}
        for link in flat.get("links") or []:
            if isinstance(link, (list, tuple)) and len(link) >= 3:
                origins[str(link[0])] = (str(link[1]), link[2])
            elif isinstance(link, dict):
                origins[str(link.get("id"))] = (str(link.get("origin_id")), link.get("origin_slot"))
        self.ports = {}  # key -> [(name, type, (source key, slot) or None, widget name)]
        for key, node in self.nodes.items():
            rows = []
            for port in nc._dicts(node.get("inputs")):
                found = origins.get(str(port.get("link"))) if port.get("link") is not None else None
                rows.append((str(port.get("name") or ""), port.get("type"), found if found and found[0] in self.nodes else None,
                             (port.get("widget") or {}).get("name")))
            self.ports[key] = rows
        self.users = {}
        for key, rows in self.ports.items():
            for _, _, found, _ in rows:
                if found:
                    self.users.setdefault(found[0], []).append(key)

    def widget_names(self, key):
        kind = self.nodes[key].get("type", "")
        if kind not in self._named:
            self._named[kind] = list(self.names(kind) or [])
        return self._named[kind]

    def source(self, key, name):
        return next((found for port, _, found, _ in self.ports.get(key, []) if port == name and found), None)

    def wired(self, key, name, depth=0):
        """(known, value) of widget `name` when it is wired in, else None."""
        found = next((found for port, _, found, widget in self.ports.get(key, []) if found and (widget == name or port == name)), None)
        if not found:
            return None
        source = found[0]
        for _ in range(8):
            node = self.nodes[source]
            if node.get("type") in nc.REROUTES and self.ports[source] and self.ports[source][0][2]:
                source = self.ports[source][0][2][0]
            elif depth < 4 and nc._switched(self.nodes, self.parents, source) is not None:
                source = nc._switched(self.nodes, self.parents, source)
            else:
                break
        if not _primitive(self.nodes[source]):
            return (False, None)
        fed = next((widget for _, _, inner, widget in self.ports[source] if inner and widget), None)
        if fed and depth < 4:
            return self.wired(source, fed, depth + 1)
        values = nc._values(self.nodes[source])
        return (True, values[0]) if values else (False, None)

    def value(self, key, name):
        """A widget's value: the one wired in when it is (None when not known), MISSING when the node has no such widget."""
        wired = self.wired(key, name)
        if wired:
            return wired[1] if wired[0] else None
        names, values = self.widget_names(key), nc._values(self.nodes[key])
        at = names.index(name) if name in names else -1
        return values[at] if 0 <= at < len(values) else MISSING


def _listed_steps(g, key):
    named = g.value(key, "sigmas")
    text = next((v for v in nc._values(g.nodes[key]) if isinstance(v, str) and SIGMA_LIST.match(v)), None) if named is MISSING else named
    return len([item for item in text.split(",") if item.strip()]) - 1 if isinstance(text, str) and SIGMA_LIST.match(text) else 0


def _sigmas(g, key):
    """steps, denoise and the split of a sampler's sigmas, followed from its scheduler through any SplitSigmas."""
    found, split = g.source(key, "sigmas"), None
    for _ in range(8):
        if not found:
            return {}
        source, slot = found
        kind = g.nodes[source].get("type", "")
        listed = _listed_steps(g, source)
        if re.search("SplitSigmas", kind, re.I):
            step = _finite(g.value(source, "step"))
            split = {"step": step, "high": slot == 0} if step is not None and slot is not None else {"unknown": True}
        elif listed:
            return {"steps": listed, "split": split}
        elif "steps" not in g.widget_names(source) and g.source(source, "sigmas"):
            split = split or {"unknown": True}
        else:
            return {"steps": g.value(source, "steps"), "denoise": g.value(source, "denoise"), "split": split}
        found = g.source(source, "sigmas")
    return {}


def _settings(g, key):
    sigmas = _sigmas(g, key) if g.source(key, "sigmas") else {}

    def pick(name, elsewhere=MISSING, none=MISSING):
        value = g.value(key, name)
        return _finite(value if value is not MISSING else elsewhere if elsewhere is not MISSING else none)

    steps = pick("steps", sigmas.get("steps", MISSING))
    window, split = None, sigmas.get("split") or {}
    start = g.value(key, "start_at_step")
    if start is not MISSING:
        end = g.value(key, "end_at_step")
        end = steps if end is MISSING else end
        if all(_finite(v) is not None for v in (start, end, steps)):
            window = [start, min(end, steps)]
    elif split.get("step") is not None and steps is not None:
        window = [0, min(split["step"], steps)] if split["high"] else [min(split["step"], steps), steps]
    return {"steps": None if split.get("unknown") else steps, "window": window,
            "denoise": pick("denoise", sigmas.get("denoise", MISSING), 1)}


def _prompt_walk(g, sampler):
    """(control node keys in the sampler's prompts, what a loaded picture is to its prompts when wired in other than through a control)."""
    seen, controls, reference = set(), [], [""]

    def walk(key, via_control):
        for name, _, found, _ in g.ports.get(key, []):
            if key == sampler and name not in CONDITIONING and name != "guider" or key != sampler and name in ("clip", "model"):
                continue
            if not found or found[0] in seen or nc._sampler(g.nodes[found[0]]):
                continue
            seen.add(found[0])
            through = via_control or bool(nc.CONTROL_NODE.search(g.nodes[key].get("type", "")))
            if not through:
                reference[0] = reference[0] or nc.loaded_media(g.nodes[found[0]])
            if nc.CONTROL_NODE.search(g.nodes[found[0]].get("type", "")) and any(f for _, _, f, _ in g.ports[found[0]]):
                controls.append(found[0])
            walk(found[0], through)

    walk(sampler, False)
    return controls, reference[0]


def _feeders(g, sampler):
    """Node keys a sampler rests on, not through its (or its guider's) prompts, stopping at earlier samplers."""
    seen = set()
    guider = (g.source(sampler, "guider") or (None,))[0]
    stack = [sampler]
    while stack:
        key = stack.pop()
        for name, kind, found, _ in g.ports.get(key, []):
            if key in (sampler, guider) and (name in CONDITIONING or kind == "CONDITIONING"):
                continue
            if found and found[0] not in seen and not nc._sampler(g.nodes[found[0]]):
                seen.add(found[0])
                stack.append(found[0])
    return seen


def _above(g, start, names, via, hops=6):
    seen, level = set(), [start]
    for _ in range(hops + 1):
        following = []
        for key in level:
            if key in seen:
                continue
            seen.add(key)
            for name in names:
                if _finite(g.value(key, name)) is not None:
                    return g.value(key, name)
            following.extend(found[0] for port, kind, found, _ in g.ports.get(key, []) if found and via(port, kind))
        level = following
    return None


def _control(g, key):
    file = next((v for v in nc._values(g.nodes[key]) if nc._is_file(v)), "")
    if not file:
        loader = next((f[0] for _, _, f, _ in g.ports.get(key, []) if f and nc.CONTROL_NODE.search(g.nodes[f[0]].get("type", ""))), None)
        file = next((v for v in nc._values(g.nodes[loader]) if nc._is_file(v)), "") if loader else ""
    strength = g.value(key, "strength")
    return {"file": file, "name": g.nodes[key].get("title") or g.nodes[key].get("type", ""), "strength": _finite(strength) if strength is not MISSING else None}


def read_flow(workflow, names):
    """{stages, after, media, video, saves}: stages [{kind, state, input, reference, model (file), loras [(file, strength)],
    controls [{file, name, strength}], steps, window, denoise, upscale}] for the samplers that run, in order."""
    g = _Graph(workflow, names)
    samplers = {key: node for key, node in g.nodes.items() if nc._sampler(node)}
    stages, staged = [], set()
    for key, kind, upscale, loaded in nc._stages(g.nodes, g.parents, samplers):
        chain = nc._chain(g.nodes, g.parents, key, g.models)
        controls, reference = _prompt_walk(g, key)
        settings = _settings(g, key)
        window = settings["window"]
        staged |= _feeders(g, key) | set(controls) | {key}
        scale = _finite(g.value(upscale, "scale_by")) if upscale else None
        stages.append({**settings, "sampler": key, "kind": kind, "input": loaded, "reference": reference, "model": chain["model"],
                       "state": "skipped" if window and window[0] >= window[1] else "run",
                       "loras": list(dict.fromkeys((file, strength) for file, strength, _ in chain["rows"])),
                       "controls": [_control(g, item) for item in dict.fromkeys([*chain["patches"], *controls])],
                       "upscale": (scale or True) if upscale else None})
    after, seen, stack = [], set(), list(samplers)
    while stack:
        for user in g.users.get(stack.pop(), []):
            node = g.nodes[user]
            if user in seen or user in staged or nc._sampler(node):
                continue
            seen.add(user)
            outputs = node.get("outputs")
            if (not PLUMBING.search(node.get("type", "")) and not SAVE.search(node.get("type", "")) and not node.get("held")
                    and nc._active(node) and (not isinstance(outputs, list) or any(p.get("type") == "IMAGE" for p in nc._dicts(outputs)))):
                after.append(node.get("title") or node.get("type", ""))
            stack.append(user)
    saves = [key for key, node in g.nodes.items() if SAVE.search(node.get("type", "")) and nc._active(node)]
    first = stages[0]["sampler"] if stages else None
    frames = _above(g, first, FRAMES, lambda port, kind: bool(re.search("latent|samples|image", port, re.I)) or kind == "LATENT") if first else None
    videos = [key for key in saves if VIDEO_SAVE.search(g.nodes[key].get("type", ""))]
    video = None
    if videos or frames is not None:
        fps = next((rate for rate in (_above(g, key, RATES, lambda *_: True, 4) for key in videos) if rate), None)
        video = {"frames": frames, "fps": fps}
    types = [str(kind) for key in saves for _, kind, found, _ in g.ports[key] if found]
    media = "video" if video else "3d" if any(OUT_3D.match(kind) for kind in types) else "audio" if "AUDIO" in types else "picture"
    return {"stages": stages, "after": list(dict.fromkeys(after)), "media": media, "video": video, "saves": len(saves)}
