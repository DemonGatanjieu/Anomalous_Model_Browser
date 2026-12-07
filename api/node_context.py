"""Objective node context from serialized ComfyUI graphs. Kept in parity with workflow_stages.js (modelChain, samplingStages) / node_context.js."""
import math
import re
from collections import defaultdict

from .prompt_links import workflow_node_index

SAMPLERS = ("KSampler", "KSamplerAdvanced")
LORAS = ("LoraLoader", "LoraLoaderModelOnly")
FAST = re.compile(r"(?:^|[^a-z0-9])(?:lightning|turbo|lcm|dmd2|hyper|pcm|schnell|accvid|lightx2v|distill(?:ed|ation)?)(?=$|[^a-z0-9])", re.I)
FILE = re.compile(r"\.(?:safetensors|gguf|ckpt|pt|pth|bin|sft)$", re.I)
MEDIA = re.compile(r"latent|samples|image|pixels|video|audio")
UPSCALE = re.compile(r"upscale|upsampl|scaleby|imagescale", re.I)
CONTROL_NODE = re.compile(r"lllite|controlnet|t2iadapter|ipadapter", re.I)
REROUTES = ("Reroute", "Reroute (rgthree)")
PROMPT = re.compile(r"text.?encode|prompt|string|primitive", re.I)
POLAR = ("positive", "negative")
CONTROL = ("fixed", "increment", "decrement", "randomize")


def compatible_node_types(node_type):
    return next((group for group in (SAMPLERS, LORAS) if node_type in group), (node_type,))


def extract_named_values(node_type, widgets_values):
    """Only native shared fields; ambiguous layouts have no cross-type writes."""
    if node_type not in SAMPLERS + LORAS:
        return {}
    fields = ("steps", "cfg", "sampler_name", "scheduler") if node_type in SAMPLERS else ("lora_name", "strength_model")
    if isinstance(widgets_values, dict):
        values = widgets_values
    elif isinstance(widgets_values, list):
        raw = widgets_values
        if node_type in SAMPLERS:
            advanced = node_type == "KSamplerAdvanced"
            size, offset = (9, 2) if advanced else (6, 1)
            has_control = len(raw) > offset and raw[offset] in CONTROL
            if len(raw) != size + int(has_control):
                return {}
            offset += int(has_control)
            if type(raw[int(advanced)]) is not int or advanced and raw[0] not in ("enable", "disable"):
                return {}
            values = dict(zip(fields, raw[offset:offset + 4]))
        elif len(raw) == (3 if node_type == "LoraLoader" else 2):
            values = dict(zip(fields, raw))
        else:
            return {}
    else:
        return {}

    def valid(key, value):
        if key == "steps":
            return type(value) is int and value > 0
        if key in ("cfg", "strength_model"):
            return (type(value) is int and abs(value) <= 2**53 - 1) or (type(value) is float and math.isfinite(value))
        return isinstance(value, str) and bool(value.strip())

    named = {key: values[key] for key in fields if valid(key, values.get(key))}
    # With positional data, a bad field can mean that all the following values shifted.
    return {} if isinstance(widgets_values, list) and len(named) != len(fields) else named


def _dicts(items):
    return [item for item in items if isinstance(item, dict)] if isinstance(items, (list, tuple)) else []


def _active(node):
    return node.get("mode") not in (2, 4)


def _sampler(node):
    names = [str(p.get("name") or "") for p in _dicts(node.get("inputs"))]
    return (node.get("type") in SAMPLERS or str(node.get("type")).startswith(("SamplerCustom", "FaceDetailer"))
            or "model" in names and any(n in names for n in ("positive", "conditioning")) and any(n.startswith("latent") for n in names))


def _runs_sampler(node):
    if not _active(node) or node.get("type") != "KSamplerAdvanced":
        return _active(node)
    wired = {(p.get("widget") or {}).get("name") or p.get("name") for p in _dicts(node.get("inputs")) if p.get("link") is not None}
    if wired & {"steps", "start_at_step", "end_at_step"}:
        return True  # a value wired in from elsewhere is not known to make the split empty
    raw = node.get("widgets_values")
    if isinstance(raw, list) and len(raw) in (9, 10):
        offset = len(raw) - 9
        steps, start, end = (raw[i + offset] for i in (2, 6, 7))
    elif isinstance(raw, dict):
        steps, start, end = (raw.get(key) for key in ("steps", "start_at_step", "end_at_step"))
    else:
        return True
    return not all(type(v) in (int, float) for v in (steps, start, end)) or start < min(steps, end)


def _loader(node):
    """A node that loads a main model (not a reroute or Primitive passing one on)."""
    kind = str(node.get("type"))
    if kind in REROUTES or kind.startswith("Primitive"):
        return False
    return (re.search(r"(?:unet|checkpoint|diffusionmodel).*load|load.*(?:unet|checkpoint|diffusionmodel)", str(node.get("type")), re.I)
            or any(p.get("type") == "MODEL" for p in _dicts(node.get("outputs")))
            and not any(p.get("name") == "model" or p.get("type") == "MODEL" for p in _dicts(node.get("inputs"))))


def _switched(nodes, parents, key):
    """The source a ComfyUI Switch passes on, when the side it is set to is known (its own value, or a Primitive's)."""
    node = nodes[key]
    if node.get("type") != "ComfySwitchNode":
        return None
    wired = [p for name, p, _ in parents[key] if name == "switch"]
    if wired:
        source_key = wired[0]
        for _ in range(8):  # through reroutes, and a Primitive whose own value is wired in from another Primitive
            fed = [p for _, p, _ in parents.get(source_key, [])]
            kind = str(nodes[source_key].get("type", ""))
            if not (kind in REROUTES or kind.startswith("Primitive")) or not fed:
                break
            source_key = fed[0]
        source = nodes[source_key]
        on = _values(source)[0] if str(source.get("type", "")).startswith("Primitive") and _values(source) else None
    else:
        on = (_values(node) or [None])[0]
    if not isinstance(on, bool):
        return None
    return next((p for name, p, _ in parents[key] if name == ("on_true" if on else "on_false")), None)


def _is_file(value):
    return isinstance(value, str) and FILE.search(value)


def _fast(loras, model):
    return any(FAST.search(re.split(r"[\\/]", path)[-1]) for path in loras) or (False if model else None)


def _values(node):
    raw = node.get("widgets_values") or []
    return list(raw.values()) if isinstance(raw, dict) else raw if isinstance(raw, list) else []


def _loaders_above(nodes, models, start):
    found, seen, stack = set(), set(), [start]
    while stack and len(seen) < 200:
        key = stack.pop()
        if key in seen:
            continue
        seen.add(key)
        if key != start and _active(nodes[key]) and _loader(nodes[key]):
            found.add(key)
            continue
        stack.extend(models.get(key, ()))
    return found


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def lora_rows(node):
    """A LoRA node's LoRAs that are on: [(file, strength or None)] (a Power Lora Loader's rows that are on, else its first file)."""
    values = _values(node)
    if node.get("type") == "Power Lora Loader (rgthree)":
        return [(r["lora"], r.get("strength") if _number(r.get("strength")) else None)
                for r in _dicts(values) if r.get("on") is not False and _is_file(r.get("lora"))]
    at = next((i for i, v in enumerate(values) if _is_file(v)), None)
    if at is None:
        return []
    strength = values[at + 1] if at + 1 < len(values) else None
    return [(values[at], strength if _number(strength) else None)]


def loader_file(nodes, parents, key):
    """The model file a loader loads: one wired in from a Primitive (a subgraph's box value), else its own."""
    for _, p, _ in parents.get(key, []):
        held = _values(nodes[p])
        if str(nodes[p].get("type", "")).startswith("Primitive") and held and _is_file(held[0]):
            return held[0]
    return next((v for v in _values(nodes[key]) if _is_file(v)), "")


def _chain(nodes, parents, key, models=None):
    """The model chain `key` is fed, as workflow_stages.js modelChain: {model, loras, fastLora, rows (file,
    strength, node), loader (its key or None), patches (control nodes on the model wire)}."""
    seen, rows, model, loader, patches = set(), [], "", None, []
    while key is not None and key not in seen:
        seen.add(key)
        node = nodes[key]
        kind = node.get("type", "")
        if _active(node):
            if kind == "Power Lora Loader (rgthree)" or re.search("lora", kind, re.I):
                rows.extend((file, strength, key) for file, strength in lora_rows(node))
            elif CONTROL_NODE.search(kind):
                patches.append(key)
            elif _loader(node):
                model, loader = loader_file(nodes, parents, key), key
                break
        chosen = _switched(nodes, parents, key)
        if chosen is not None:
            key = chosen
            continue
        choices = [p for name, p, _ in parents[key] if name in ("model", "guider") or kind in REROUTES
                   or PROMPT.search(kind) and name == "clip"]
        if len(choices) == 1:
            key = choices[0]
            continue
        # The model wire splits in a way not known (a switch set from elsewhere): the one loader above, if just one.
        above = _loaders_above(nodes, models or {}, key)
        if len(above) == 1:
            loader = above.pop()
            model = loader_file(nodes, parents, loader)
        break
    loras = [file for file, _, _ in rows]
    return {"model": model, "loras": list(dict.fromkeys(loras)), "fastLora": _fast(loras, model),
            "rows": rows, "loader": loader, "patches": patches}


def loaded_media(node):
    """What a loader brings in, as workflow_stages.js loadedMedia: 'video', 'audio', 'picture' or ''."""
    kind = str(node.get("type", ""))
    if not _active(node) or not re.search("load", kind, re.I):
        return ""
    types = [p.get("type") for p in _dicts(node.get("outputs"))]
    if "VIDEO" in types or re.search("video", kind, re.I) and "IMAGE" in types:
        return "video"
    return "audio" if "AUDIO" in types else "picture" if "IMAGE" in types else ""


def by_id(key):
    """Node keys in the order they were made, numbers by value ("9:3" before "12")."""
    return tuple(int(part) if part.isdecimal() else 0 for part in str(key).split(":"))


def _stages(nodes, parents, samplers):
    """The samplers that run, in the order they run: (key, kind, the enlarging node before it or None, input media)."""
    pending, kinds, extra = {}, {}, {}
    for key in samplers:
        before, dependencies, seen, upscale, loaded = set(), set(), {key}, None, ""
        stack = [p for _, p, media in parents[key] if media]
        while stack:
            p = stack.pop()
            if p in seen:
                continue
            seen.add(p)
            node = nodes[p]
            if p in samplers:
                dependencies.add(p)
            if p in samplers and _runs_sampler(node):
                before.add(p)
                continue
            if upscale is None and _active(node) and UPSCALE.search(node.get("type", "")):
                upscale = p
            loaded = loaded or loaded_media(node)
            stack.extend(q for _, q, media in parents[p] if media or node.get("type") in REROUTES)
        pending[key] = dependencies
        kinds[key] = ("upscale" if upscale else "continue") if before else "base"
        extra[key] = (upscale if before else None, loaded)
    done = set()
    while pending:
        ready = [key for key in pending if pending[key] <= done]
        if not ready:
            break
        for key in sorted(ready, key=by_id):
            del pending[key]
            done.add(key)
            if parents[key] and _runs_sampler(nodes[key]):
                yield (key, kinds[key], *extra[key])


def graph_of(workflow):
    """(nodes by key, parents: key -> [(input name, source key, on the picture/latent path)], models: key ->
    the keys feeding its model) of a serialized graph."""
    nodes = workflow_node_index(workflow)
    origins = {}
    for link in workflow.get("links") or []:
        if isinstance(link, list) and len(link) >= 2:
            origins[str(link[0])] = str(link[1])
        elif isinstance(link, dict):
            origins[str(link.get("id"))] = str(link.get("origin_id"))
    parents, models = defaultdict(list), defaultdict(list)
    for key, node in nodes.items():
        for port in _dicts(node.get("inputs")):
            source = origins.get(str(port.get("link")))
            if source in nodes and port.get("link") is not None:
                name = str(port.get("name") or "")
                media = port.get("type") in ("IMAGE", "LATENT", "VIDEO", "AUDIO") or bool(MEDIA.search(name))
                parents[key].append((name, source, media))
                if port.get("type") == "MODEL" or name == "model":
                    models[key].append(source)
    return nodes, parents, models


def workflow_node_contexts(workflow):
    nodes, parents, models = graph_of(workflow)
    samplers = {key: n for key, n in nodes.items() if _sampler(n)}
    stages = list(_stages(nodes, parents, samplers))
    uses, roles = defaultdict(list), defaultdict(set)
    chains = {}
    for i, (sampler, kind, *_) in enumerate(stages, 1):
        chains[i] = _chain(nodes, parents, sampler, models)
        stack, seen = [(sampler, "")], set()
        while stack:
            key, role = stack.pop()
            if (key, role) in seen:
                continue
            seen.add((key, role))
            bypass_sampler = key in samplers and not _runs_sampler(nodes[key])
            if _active(nodes[key]) and not bypass_sampler:
                if not uses[key] or uses[key][-1][0] != i:
                    uses[key].append((i, kind))
                if role and PROMPT.search(nodes[key].get("type", "")):
                    roles[key].add(role)
            for name, p, media in parents[key]:
                if bypass_sampler and not media:
                    continue
                if (p in samplers and _runs_sampler(nodes[p])) or (role and name in POLAR and name != role):
                    continue
                carried = name if name in POLAR else "" if name in ("clip", "model", "vae", "control_net", "image", "pixels") else role
                stack.append((p, carried))
    result = {}
    for key, node in nodes.items():
        group = uses[key]
        facts = {field: value for field, value in _chain(nodes, parents, key, models).items() if field in ("model", "loras", "fastLora")}
        if node.get("type") in LORAS:
            raw = node.get("widgets_values") or []
            own = raw.get("lora_name") if isinstance(raw, dict) else raw[0] if isinstance(raw, list) and raw else None
            if _is_file(own):
                facts["loadedModel"] = own
        if group:
            linked = [chains[i] for i, _ in group]
            for field in ("model", "fastLora"):
                if field == "model" and _loader(node):
                    continue
                values = {c[field] for c in linked}
                facts[field] = values.pop() if len(values) == 1 else "" if field == "model" else None
            facts["loras"] = [p for p in linked[0]["loras"] if all(p in c["loras"] for c in linked)]
        facts.update(stage="shared" if len(group) > 1 else group[0][1] if group else "",
                     promptRole="both" if len(roles[key]) > 1 else next(iter(roles[key]), ""), sampler=_sampler(node))
        if len(group) > 1:
            facts["stageKinds"] = list(dict.fromkeys(stage for _, stage in group))
        if group and len(stages) > 1:
            facts["stageCount"] = len(stages)
            if len(group) == 1:
                facts["stageIndex"] = group[0][0]
        result[key] = facts
    return result


def combo_node_contexts(data):
    if data.get("kind") != "nodes":
        def path(item):
            if not isinstance(item, dict) or not item.get("filename"):
                return ""
            return "/".join(filter(None, (item.get("subfolder"), item["filename"])))
        model = path(data.get("mainModel"))
        loras = list(filter(None, (path(item) for item in _dicts(data.get("loras")) if item.get("on") is not False)))
        return {"prompt": dict(stage="", promptRole="positive", model=model, loras=loras,
                               fastLora=_fast(loras, model), sampler=False)} if data.get("promptEn") else {}
    structure, held = data.get("structure") or {}, data.get("values") or {}
    nodes, links, roles = {}, [], defaultdict(set)
    slots = defaultdict(list)
    for slot in _dicts(structure.get("slots")):
        slots[slot.get("node")].append(slot)
    for saved in _dicts(structure.get("nodes")):
        key = saved.get("key")
        values = dict(pair for pair in saved.get("widgets") or [] if isinstance(pair, list) and len(pair) == 2 and isinstance(pair[0], str))
        rows = [dict(row) for row in _dicts(saved.get("rows"))]
        for slot in slots[key]:
            widget = slot.get("widget", "")
            if slot.get("role") in POLAR:
                roles[str(key)].add(slot["role"])
            if slot.get("id") not in held:
                continue
            value = held[slot["id"]]
            if slot.get("field") == "lora" and re.fullmatch(r"lora_[1-9]\d*", widget):
                at = int(widget[5:]) - 1
                if at < len(rows):
                    rows[at]["lora"] = value
            else:
                values[widget] = value
        outputs = [{"type": "MODEL"}] if any(s.get("folder") in ("unet", "diffusion_models", "checkpoints") for s in slots[key]) else []
        nodes[key] = dict(id=key, type=saved.get("type", ""), mode=saved.get("mode"), inputs=[], outputs=outputs,
                          widgets_values=rows if rows else values)
    for link in _dicts(structure.get("links")):
        if link.get("from") in nodes and link.get("to") in nodes:
            num = len(links)
            links.append([num, link["from"]])
            nodes[link["to"]]["inputs"].append({"name": link.get("toName"), "type": link.get("type"), "link": num})
    contexts = workflow_node_contexts({"nodes": list(nodes.values()), "links": links})
    for key, assigned in roles.items():
        if not contexts[key]["promptRole"]:
            contexts[key]["promptRole"] = "both" if len(assigned) > 1 else next(iter(assigned))
    return contexts
