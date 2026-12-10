"""Heads-ups on ways and node types that go wrong on some canvases (api/fit_tips.json): FaceDetailer on an
Anima model breaks faces, and the AI is told so with the way to take instead, when it reads the ways
(begin_task, get_situation in a set without it) and when it puts that way or node on the canvas (add_nodes,
add_node, a plan). Only a tip whose conditions all hold speaks; a canvas they do not fit, or one whose model
is not known, adds nothing. A heads-up never stops the call: the user may want it anyway.

A tip's conditions ("when") are read from facts asked once and only when a tip is about what is being
done: the canvas's base model (its family, as model_advice.family reads it) and the graphics card's memory.
A new lesson (a 6 GB card, a video model, a new family) is a new tip in the data file; a new kind of
condition is a line in CONDITIONS and its fact in Facts.
"""

import json
import os

from .model_advice import family

FILE = os.path.join(os.path.dirname(__file__), "fit_tips.json")
TIP_KEYS = {"id", "ways", "nodes", "when", "say", "instead", "learned"}
MAX_SAY = 240
PAGE_SECONDS = 5  # the page reads the canvas's model at once; a page that does not answer leaves no heads-up
GOES_ON = "A heads-up only: build it if the user asks for it."


class Facts:
    """What tips' conditions read, each asked once and only when a tip needs it: `base()` the canvas's base
    model name ("" when not known), `card_gb()` the graphics card's memory (None when not known)."""

    def __init__(self, base=lambda: "", card_gb=None):
        self._ask = {"base": base, "card_gb": card_gb or _card_gb}
        self._known = {}

    def _get(self, name):
        if name not in self._known:
            self._known[name] = self._ask[name]()
        return self._known[name]

    def base(self):
        return str(self._get("base") or "")

    def card_gb(self):
        return self._get("card_gb")


def _family_label(names, facts):
    base = facts.base()
    return f"{base} canvas" if base and family(base) in {family(name) for name in names} else None


def _card_label(most, facts):
    memory = facts.card_gb()
    return f"{memory:g} GB card" if memory is not None and memory <= most else None


# A condition: (whether its value in the data file is well formed, the label saying it holds here or None).
CONDITIONS = {
    "families": (lambda value: isinstance(value, list) and value and all(isinstance(name, str) and family(name) for name in value),
                 _family_label),
    "card_gb_at_most": (lambda value: isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0, _card_label),
}


def _card_gb():
    from .ai_run_watch import vram

    memory = vram()
    return round(memory["total_mb"] / 1024, 1) if memory and memory.get("total_mb") else None


def check(tips, ways):
    """`tips` as the data file gives them, or ValueError naming the first that is not well formed (`ways`: the block names)."""
    seen = set()
    for tip in tips:
        name = tip.get("id") if isinstance(tip, dict) else None
        if not isinstance(name, str) or not name or name in seen:
            raise ValueError(f"fit tip {name!r}: each tip has its own id")
        seen.add(name)
        extra = set(tip) - TIP_KEYS
        if extra:
            raise ValueError(f"fit tip {name}: unknown keys {sorted(extra)}")
        if not tip.get("ways") and not tip.get("nodes"):
            raise ValueError(f"fit tip {name}: names ways or nodes")
        unknown = [way for way in (tip.get("ways") or []) + [item.get("way") for item in tip.get("instead") or []] if way not in ways]
        if unknown:
            raise ValueError(f"fit tip {name}: no way {unknown[0]!r}")
        if not isinstance(tip.get("nodes", []), list) or not all(isinstance(node, str) and node for node in tip.get("nodes", [])):
            raise ValueError(f"fit tip {name}: nodes are node type names")
        when = tip.get("when")
        if not isinstance(when, dict) or not when or any(key not in CONDITIONS or not CONDITIONS[key][0](value) for key, value in when.items()):
            raise ValueError(f"fit tip {name}: when takes {', '.join(CONDITIONS)}, each well formed")
        if not isinstance(tip.get("say"), str) or not 0 < len(tip["say"]) <= MAX_SAY:
            raise ValueError(f"fit tip {name}: say is one sentence of at most {MAX_SAY} characters")
        if any(not isinstance(item.get("how"), str) or not item["how"] for item in tip.get("instead") or []):
            raise ValueError(f"fit tip {name}: each instead has its how")
    return tips


def _load():
    from .reference_blocks import BLOCKS

    with open(FILE, encoding="utf-8") as source:
        return check(json.load(source)["tips"], BLOCKS)


TIPS = _load()


def _holds(tip, facts):
    """The labels saying why `tip` speaks here ("Anima canvas"), or None when one of its conditions does not hold."""
    labels = []
    for key, value in tip["when"].items():
        label = CONDITIONS[key][1](value, facts)
        if not label:
            return None
        labels.append(label)
    return labels


def _runs_on(name, base, info):
    """Whether way `name` runs here (`info`: the node list, None when not known) on a model of base model `base`: as it is
    built for that family when it has a variant for it (crop and stitch on Anima needs an LLLite and its pack too)."""
    from . import reference_blocks

    block = reference_blocks.BLOCKS[name]
    variant = (block.get("variants") or {}).get(family(base))
    if info is None or variant is None:
        return reference_blocks._runs_here(block, info)
    merged = {**block, **variant}
    return all(kind in info for kind in merged["packs"]) and not reference_blocks._lacks(merged, info)


def _instead(tip, facts, info):
    """The ways to take instead, as add_nodes calls, those this ComfyUI can run on this canvas and the user has on."""
    from . import reference_blocks

    off = reference_blocks.turned_off()
    return [f"{reference_blocks.call(item['way'])} {item['how']}" for item in tip.get("instead") or []
            if item["way"] not in off and _runs_on(item["way"], facts.base(), info)]


def _words(tip, labels, facts, info):
    instead = _instead(tip, facts, info() if callable(info) else info)
    return f"{', '.join(labels)}: {tip['say']}" + (f" Instead: {'; '.join(instead)}." if instead else "") + f" {GOES_ON}"


def about(ways=(), nodes=(), facts=None, info=None):
    """The heads-ups for putting ways `ways` and node types `nodes` on this canvas (`facts`; `info`: ComfyUI's node
    list or what reads it, asked only for a tip that speaks; None when not known), a sentence each; [] when none speaks, and then no fact was asked unless a tip is about them."""
    facts = facts or Facts()
    ways, nodes = set(ways), set(nodes)
    found = []
    for tip in TIPS:
        if ways.isdisjoint(tip.get("ways") or ()) and nodes.isdisjoint(tip.get("nodes") or ()):
            continue
        labels = _holds(tip, facts)
        if labels:
            found.append(_words(tip, labels, facts, info))
    return found


def page_base():
    """The base model of the canvas the user has open (the page's block_model: the sampler's model line), or ""."""
    from . import model_advice
    from .mcp_bridge import ask_page

    try:
        line = ask_page("block_model", {"near_node_id": None}, timeout=PAGE_SECONDS) or {}
    except Exception:  # noqa: BLE001 - no page, no answer in time, no ComfyUI: no heads-up, the directory as ever
        return ""
    return model_advice._main_base(line.get("model") or "") if isinstance(line, dict) else ""


def directory(info=None, facts=None):
    """For the ways' directory (reference_blocks.directory): {"heads_up": [...]} for the ways this ComfyUI can run and
    the user has on that a tip speaks of on this canvas, each led by its add_nodes call; {} when none speaks."""
    from . import reference_blocks

    off = reference_blocks.turned_off()
    ready = [name for name, block in reference_blocks.BLOCKS.items() if name not in off and reference_blocks._runs_here(block, info)]
    facts = facts or Facts(page_base)
    found = []
    for tip in TIPS:
        named = [way for way in tip.get("ways") or () if way in ready]
        labels = _holds(tip, facts) if named else None
        if labels:
            found.append(f"{reference_blocks.call(named[0])}: {_words(tip, labels, facts, info)}")
    return {"heads_up": found} if found else {}
