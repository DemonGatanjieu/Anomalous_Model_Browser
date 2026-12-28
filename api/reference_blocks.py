"""Ready-made blocks of nodes, distilled from workflows that do one thing well (a repaint that
crops around the marked area and stitches it back, an upscale, a ControlNet, face and hand
detailing): a light model names one (add_nodes block=…) and Anomalous builds it on the canvas,
spliced into the workflow there. Each block is a data file in api/blocks/ (<name>.json), so a
new way of working is a new file: what the AI is told (job, short, after), what the user's
panel shows (title, about, source, in both languages, web/modules/ui_ai_blocks.js; "guide": what it
is for, what pictures it suits, what lands on the canvas, what it needs, "steps", the words under its
drawings in web/modules/ui_way_pictures.js, "say", a sentence to say to the AI, in plain words for people
only: status() hands it to the panel, nothing an AI gets carries it), the packs
and models it needs, and its nodes, a group in ComfyUI's API form (mcp_canvas_edit.add_nodes)
whose links may name roles the page finds on the canvas by their sockets
(web/modules/canvas_roles.js): "$sampler" (the KSampler), "$decode" (the node decoding its
latent), "$save" (the output node its picture reaches), "$loader" (the sampler's model loader);
["$decode", 0] is that node's output, ["$sampler.positive", "*"] what feeds that input, a path
("$sampler.positive.clip") followed upstream. A node "like" a role takes its settings of the same
name; one that "replaces" a role takes its place, links and settings; one "copy_of" a path
("$sampler.model") is a copy of the canvas's model line there, loader and LoRAs (a redraw's own model). A block may have a variant for
a model family (on an Anima model an LLLite, or the Turbo LoRA for fewer steps). Each block says what it
gives a block after it ("gives": its sampler and its output node, by key; {} for one that changes the step it
is put on) and names its own model loader when it has one ("own_model"), so blocks chain (block_chain.py); a
block going on from a step takes that step's picture from "$save.images". The directory
(directory()) is what the AI is handed when it begins a task: the blocks this ComfyUI can run
and the user has not turned off (user/anomalous/ai_blocks.json), a few words each, by job.
"""

import json
import math
import os
import re
import threading

from . import model_match, pose_wiring
from .model_advice import family

FOLDER = os.path.join(os.path.dirname(__file__), "blocks")
# The models the ways recommend: where each comes from (links), its size, SHA256 and licence, the folder it goes in.
MODELS_FILE = os.path.join(os.path.dirname(__file__), "block_models.json")
TAKES = {"inpaint": "the picture with the area as its alpha (inpaint_image from propose_repaint_area or ask_user's answer)",
         "reference": "the picture to follow: one the user handed you (its path, as their message gives it) or one in the input folder",
         "draft": "a draft: pose_id, see get_toolbox(skill='drafts')",
         "picture": "the picture to work on: one the user handed you (its path, as their message gives it) or one in the input folder"}
# A block's second picture ("scene" in add_nodes), for a block that takes two.
SCENE = "scene: the picture to put it into, given the same ways"
# The words a ControlNet file's name has for what it follows; a union model follows all of them.
CONTROLS = {"pose": ("openpose", "pose"), "depth": ("depth",), "tile": ("tile",), "lineart": ("lineart", "mangaline", "manga_line")}
ANY_CONTROL = ("union", "promax")
# On a card of 8 GB or less (they report a little under their size), an upscale's decode is tiled: a 2x picture
# decoded in one piece took 20 minutes on a 6 GB laptop once the desktop held some of its memory. The card's
# total, not what is free this moment, so it never changes from run to run.
SMALL_CARD_MB = 10 * 1024
TILED_DECODE = {"tile_size": 512, "overlap": 64, "temporal_size": 64, "temporal_overlap": 8}
# What a union ControlNet is told to follow (ComfyUI's SetUnionControlNetType).
UNION_TYPES = {"pose": "openpose", "depth": "depth", "tile": "tile", "lineart": "canny/lineart/anime_lineart/mlsd"}
# A ControlNet whose base model is not known yet (not scanned): its folder or name says it, as Anomalous sorts them.
NAMED_BASES = (("noob", "NoobAI"), ("illustrious", "Illustrious"), ("pony", "Pony"), ("sd_1.5", "SD 1.5"), ("sd15", "SD 1.5"),
               ("sdxl", "SDXL 1.0"), ("xl", "SDXL 1.0"))
# The uses an AI asks for (a block's "job"): add_nodes(use=…, want=…) and Anomalous picks the block,
# the best of that use this ComfyUI can run; a block's "want" is the word that asks for it instead.
POSE_NOTE = "no picture: pose_id wires a standard skeleton (get_toolbox(skill='poses'))"
DRAFT_NOTE = "get_toolbox(skill='drafts')"
JOBS = {"picture": "Text to picture", "repaint": "Repaint an area", "new_background": "New background, the character kept", "upscale": "Upscale",
        "refine": "Redraw with another model", "follow": "Follow a given picture", "draft": "Draw a draft, finish it", "detail": "Fix faces and hands",
        "process": "Picture work"}
_lock = threading.Lock()


def _load():
    """The blocks in api/blocks, by name, in the directory's order (job, then rank)."""
    found = {}
    for file in sorted(os.listdir(FOLDER)):
        if file.endswith(".json"):
            with open(os.path.join(FOLDER, file), encoding="utf-8") as source:
                found[file[:-5]] = json.load(source)
    jobs = list(JOBS)
    return dict(sorted(found.items(), key=lambda item: (jobs.index(item[1]["job"]) if item[1]["job"] in jobs else len(jobs),
                                                         item[1].get("rank", 99), item[0])))


BLOCKS = _load()
with open(MODELS_FILE, encoding="utf-8") as _source:
    MODELS = json.load(_source)


# Keys in block_models.json for cryptographic size + SHA-256 matching before filename fallbacks.
KNOWN_LLLITE = {"tile": ("anima_tile_repair",), "depth": ("anima_lllite_depth",), "pose": ("anima_lllite_pose",),
                "inpaint": ("anima_lllite_inpainting",), "lineart": ("anima_lllite_lineart",)}
KNOWN_LORAS = {"anima-turbo-lora": ("anima_turbo_lora",)}
KNOWN_DETECTORS = {"face_yolov8": ("face_yolov8m",), "hand_yolov8": ("hand_yolov8s",)}
KNOWN_CHECKPOINTS = {"sam3": ("sam3_1",)}
KNOWN_CONTROLNETS = {"tile": ("noob_tile", "union_promax_sdxl"), "depth": ("xinsir_depth_sdxl", "union_promax_sdxl"),
                     "pose": ("noob_openpose", "thibauld_openpose_sdxl", "union_promax_sdxl"),
                     "lineart": ("union_promax_sdxl",)}
UNION_MODELS = {"union_promax_sdxl"}


def _known_specs(keys):
    return [MODELS[key] for key in keys if key in MODELS]


def _version_key(name):
    base = os.path.basename(name.replace("\\", "/")).lower()
    match = re.search(r"v(\d+)(?:\.(\d+))?", base)
    return ((int(match.group(1)), int(match.group(2) or 0)) if match else (0, 0), base)


def _installed(model):
    """Whether recommended `model` is here: exact size + SHA-256 on disk (or mocked filename in tests)."""
    return model_match.find_installed(model)


def recommended(block):
    """Block's recommended models as the panel shows them, each with whether it is here."""
    return [{"id": key, **{field: MODELS[key][field] for field in ("title", "file", "folder", "subfolder", "size", "sha256", "license", "sources")},
             "base": MODELS[key].get("base", ""), "installed": _installed(MODELS[key])} for key in block.get("models") or [] if key in MODELS]


def tested_words(block):
    """How the block was tried, in a line for the AI ("about 77 s for SDXL at 832×1216 on a 6 GB card"), or ""."""
    tested = block.get("tested") or {}
    runs = [run for run in tested.get("runs") or [] if run.get("seconds")]
    if not runs:
        return ""
    each = "; ".join(f"about {run['seconds']} s for {run['model']} at {run['size']}" for run in runs)
    return f"Tried on a {tested.get('vram_gb')} GB card ({tested.get('gpu')}), a whole run with the picture made: {each}."


def _off_path():
    from . import ai_tasks

    return os.path.join(os.path.dirname(ai_tasks.tasks_dir()), "ai_blocks.json")


def turned_off():
    """The blocks the user turned off in the panel: the AI is not offered them and add_nodes refuses them."""
    try:
        with open(_off_path(), encoding="utf-8") as file:
            return {name for name in json.load(file).get("off", []) if name in BLOCKS}
    except (OSError, ValueError, AttributeError):
        return set()


def set_on(name, on):
    """Turns block `name` on or off for the AI; the blocks now off."""
    from .path_utils import atomic_write_json

    if name not in BLOCKS:
        raise BlockError(f"No block {name!r}.")
    with _lock:
        off = turned_off() - {name} if on else turned_off() | {name}
        atomic_write_json(_off_path(), {"off": sorted(off)})
    return off


def _missing_models(block, info):
    """What models block needs that this ComfyUI lacks, none when one of its family variants has all it needs
    (Anima's Tile LLLite without an SDXL tile ControlNet)."""
    follows = next((kind for name, kind in pose_wiring.PRESETS.items() if block is BLOCKS.get(name)), None)
    if follows:
        for base in pose_wiring.CONTROL_MODELS[follows]:
            try:
                pose_wiring.verified_control(info, base, follows)
                return []
            except BlockError:
                continue
        return [{"kind": "controlnet", "what": follows}]
    missing = _lacks(block, info)
    for variant in (block.get("variants") or {}).values():
        merged = {**block, **variant}
        if all(kind in info for kind in merged["packs"]) and not _lacks(merged, info):
            return []
    return missing


def _lacks(block, info):
    """[{"kind": "upscaler"|"detector"|"controlnet", "what": …}] this block as it stands needs and this ComfyUI lacks."""
    missing = []
    if block.get("upscaler") and not _choices(info, "UpscaleModelLoader", "model_name"):
        missing.append({"kind": "upscaler"})
    for role, prefix in (block.get("detectors") or {}).items():
        try:
            _detector(info, prefix)
        except MissingModel:
            missing.append({"kind": "detector", "what": role})
    if block.get("control"):
        choices = _choices(info, "ControlNetLoader", "control_net_name")
        words = CONTROLS[block["control"]] + ANY_CONTROL
        if not model_match.match_in_choices(choices, "controlnet", _known_specs(KNOWN_CONTROLNETS.get(block["control"], ()))) and \
                not any(any(word in name.lower() for word in words) and "lllite" not in name.lower() for name in choices):
            missing.append({"kind": "controlnet", "what": block["control"]})
    if block.get("lllite"):
        try:
            _lllite(info, block["lllite"])
        except MissingModel:
            missing.append({"kind": "controlnet", "what": "anima " + block["lllite"]})
    return missing


def stand_in(block, info):
    """`block`, or, when this ComfyUI (node list `info`) lacks the node it reads with, the block with the first of
    its "stand_ins" that is here in that node's place (OpenPose for DWPose)."""
    if info is None or all(kind in info for kind in block["packs"]):
        return block
    other = next((item for item in block.get("stand_ins") or () if item["class_type"] in info), None)
    return block if other is None else {**block, "packs": {other["class_type"]: other["pack"]}, "nodes": {
        **block["nodes"], other["node"]: {"class_type": other["class_type"], "inputs": other["inputs"]}}}


def status(info):
    """Every block as the user's panel shows it: its words, the packs it needs (installed or not), the
    models it lacks, whether it can run here and whether the user has it on."""
    off = turned_off()
    out = []
    for name, block in BLOCKS.items():
        block = stand_in(block, info)
        packs = sorted(set(block["packs"].values()))
        lacking = {pack for kind, pack in block["packs"].items() if kind not in info}
        models = [] if lacking else _missing_models(block, info)
        extras = sorted({pack for kind, pack in (block.get("extras") or {}).items() if kind not in info})
        out.append({"name": name, "job": block["job"], "title": block["title"], "about": block["about"], "guide": block.get("guide") or {},
                    "source": block.get("source") or {}, "packs": [{"name": pack, "installed": pack not in lacking} for pack in packs],
                    "better_with": extras, "recommended": recommended(block), "tested": block.get("tested") or {},
                    "models": models, "usable": not lacking and not models, "on": name not in off,
                    **({"instead": block["instead"]} if block.get("instead") else {})})
    return out


class BlockError(ValueError):
    pass


class MissingPack(BlockError):
    def __init__(self, message, packs):
        super().__init__(message)
        self.packs = packs


class MissingModel(BlockError):
    """A model the block needs is not in ComfyUI's lists (perhaps just downloaded: the lists are read again once)."""


def directory(info=None):
    """{use: "what it does (want: …)"} for the AI, a line a use, short enough to stay in the chat: the
    uses this ComfyUI can do now (with its node list `info`; without it, all), each with the words that
    ask for another of its blocks, and a line for the rest by what they need, so the AI can say what to install."""
    off = turned_off()
    ready, later = {}, {}
    for name, block in BLOCKS.items():
        if name in off:
            continue
        block = stand_in(block, info)
        lacking = sorted({pack for kind, pack in block["packs"].items() if kind not in info}) if info is not None else []
        models = _missing_models(block, info) if info is not None and not lacking else []
        label = f"{block['job']} {block['want']}" if block.get("want") else block["job"]
        if lacking or models:
            later.setdefault(', '.join(lacking) or ', '.join(item['kind'] + ' model' for item in models), []).append(label)
        else:
            ready.setdefault(block["job"], []).append(block.get("want"))
    out = {}
    for use, heading in JOBS.items():
        if use in ready:
            wants = [want for want in ready[use] if want]
            out[use] = heading + (f" (want: {', '.join(wants)})" if wants else "")
    if "preset" in ready.get("follow", []):  # an exam AI took "follow pose: needs a pack" for no poses at all
        out["follow"] += f"; {POSE_NOTE}"
    if "draft" in out:
        out["draft"] += f"; {DRAFT_NOTE}"
    if later:
        out["Not here yet, needs"] = "; ".join(f"{need}: {', '.join(labels)}" for need, labels in later.items())
    return out


def _runs_here(block, info):
    """Whether this ComfyUI (its node list `info`; None: not known, so yes) has the packs and models `block` needs."""
    block = stand_in(block, info)
    return info is None or (all(kind in info for kind in block["packs"]) and not _missing_models(block, info))


def whens(uses, info=None):
    """For a skill (ai_skills.py): a line for each block of `uses` that is on, can run here and says when it
    is the one to take ("when"): add_nodes' use and want for it, then when. The ways are told from the
    blocks' own files, so a skill does not list them in its words and need not change when one is added."""
    off = turned_off()
    asked = lambda block: f"use={block['job']!r}" + (f", want={block['want']!r}" if block.get("want") else "")  # noqa: E731
    return [f"{asked(block)}: {block['when']}" for name, block in BLOCKS.items()
            if block["job"] in uses and block.get("when") and name not in off and _runs_here(block, info)]


def call(name):
    """The add_nodes call that builds block `name`, in the words the AI is told, or None when there is none."""
    block = BLOCKS.get(name)
    if not block:
        return None
    want = f", want={block['want']!r}" if block.get("want") else ""
    return f"add_nodes(use={block['job']!r}{want})"


def node_types(names=None):
    """Every node type the blocks `names` (all of them when None) build, their variants' too: the custom nodes the user may let in only by the blocks (ai_gates.node_rule)."""
    blocks = [BLOCKS[name] for name in (BLOCKS if names is None else names) if name in BLOCKS]
    groups = [block["nodes"] for block in blocks] + [variant["nodes"] for block in blocks
                                                     for variant in (block.get("variants") or {}).values() if variant.get("nodes")]
    groups += [{item["node"]: item} for block in blocks for item in block.get("stand_ins") or ()]
    return {spec["class_type"] for group in groups for spec in group.values()} | {"SetUnionControlNetType"}


def pick(use, want=None, info=None, scene=False, picked=()):
    """The block for `use` (and `want`): one the user picked for the task (`picked`) whatever the AI wants, else the
    first by rank this ComfyUI can run, else the first, whose build then says what it needs. Given a second
    picture (`scene`), the use's block that takes one."""
    names = [name for name, block in BLOCKS.items() if block["job"] == use]
    if not names:
        raise BlockError(f"No use {use!r}; there are: {', '.join(JOBS)}.")
    own = [name for name in picked if name in names]
    if own:
        return next((name for name in own if BLOCKS[name].get("want") == want), own[0])
    if want is None and scene:
        want = next((BLOCKS[name].get("want") for name in names if BLOCKS[name].get("scene")), None)
    chosen = [name for name in names if BLOCKS[name].get("want") == want]
    if not chosen:
        wants = [BLOCKS[name]["want"] for name in names if BLOCKS[name].get("want")]
        raise BlockError(f"{use} takes want: {', '.join(wants)}" + ("" if len(wants) == len(names) else ", or none") + ".")
    off = turned_off()
    runs = [name for name in chosen if name not in off and _runs_here(BLOCKS[name], info)]
    return (runs or chosen)[0]


def _choices(info, kind, name):
    """The files node `kind`'s drop-down `name` offers, in either form ComfyUI's node list gives it
    ([[choices], {...}] or ["COMBO", {"options": [choices]}])."""
    try:
        spec = info[kind]["input"]["required"][name]
        found = spec[0] if isinstance(spec[0], list) else spec[1].get("options", []) if spec[0] == "COMBO" else []
    except (KeyError, IndexError, TypeError, AttributeError):
        found = []
    return [item for item in found if isinstance(item, str)]


def _detector(info, prefix):
    """The detector model file for `prefix` this ComfyUI has, matched by SHA-256 first, else name."""
    choices = _choices(info, "UltralyticsDetectorProvider", "model_name")
    hit = model_match.match_in_choices(choices, "ultralytics_bbox", _known_specs(KNOWN_DETECTORS.get(prefix, ())))
    if hit:
        return hit
    found = sorted((name for name in choices if prefix in name.lower()),
                   key=lambda name: ("m." not in name, "s." not in name, name))
    if not found:
        raise MissingModel(f"No {prefix.split('_')[0]} detector model in models/ultralytics/bbox ({prefix}*.pt): "
                         "ask the user to get one (ComfyUI-Manager's model list has them).")
    return found[0]


def _upscaler(info, wanted=2.0):
    """The upscale model file this ComfyUI has, the least enlarging one that reaches `wanted` (a 2× one
    for 1.25×: less work than 4× scaled back down), and how many times it enlarges."""
    files = _choices(info, "UpscaleModelLoader", "model_name")
    if not files:
        raise MissingModel("No upscale model in models/upscale_models: ask the user to get one (4x-UltraSharp, "
                         "ComfyUI-Manager's model list has it).")
    times = {name: int(found.group(1) or found.group(2)) for name in files
             if (found := re.search(r"(?<![0-9])([1-8])x|x([1-8])(?![0-9])", name.lower()))}
    enough = lambda item: times.get(item, 4) >= wanted  # noqa: E731
    name = sorted(files, key=lambda item: (not enough(item), times.get(item, 4) if enough(item) else -times.get(item, 4), item.lower()))[0]
    return name, times.get(name, 4)


def _controlnet(info, kind, main, base_of):
    """The ControlNet file for `kind` (CONTROLS) fitting `main`'s family: dedicated before union,
    known size + SHA-256 before name matching."""
    from .model_advice import family

    wanted = family(main)
    known = base_of
    base_of = lambda name: known(name) or next((base for word, base in NAMED_BASES if word in name.lower()), "")  # noqa: E731
    choices = _choices(info, "ControlNetLoader", "control_net_name")
    keys = [k for k in KNOWN_CONTROLNETS.get(kind, ())
            if k in MODELS and (not wanted or family(MODELS[k].get("base", "")) == wanted)]
    dedicated_keys = sorted((k for k in keys if k not in UNION_MODELS),
                            key=lambda k: MODELS[k].get("base", "").lower() != str(main).lower())
    hit = model_match.match_in_choices(choices, "controlnet", _known_specs(dedicated_keys))
    if hit:
        return hit
    files = [name for name in choices if "lllite" not in name.lower() and not name.lower().startswith("anima")]
    own = [name for name in files if any(word in name.lower() for word in CONTROLS[kind])
           and (not wanted or family(base_of(name)) == wanted)]
    if own:
        return min(own, key=lambda name: base_of(name).lower() != str(main).lower())
    union_hit = model_match.match_in_choices(choices, "controlnet", _known_specs(k for k in keys if k in UNION_MODELS))
    if union_hit:
        return union_hit
    union = [name for name in files if any(word in name.lower() for word in ANY_CONTROL)
             and (not wanted or family(base_of(name)) == wanted)]
    if union:
        return union[0]
    raise MissingModel(f"No {kind} ControlNet{f' for {wanted} models' if wanted else ''} in models/controlnet: ask the "
                     "user to get one (Anomalous can download one they pick on Civitai).")


def _is_union_controlnet(choice):
    return any(word in choice.lower() for word in ANY_CONTROL) or bool(
        model_match.match_in_choices((choice,), "controlnet", _known_specs(UNION_MODELS))
    )


def _told_its_type(nodes, kind):
    """`nodes` with a union ControlNet told what to follow: SetUnionControlNetType after its loader, its takers fed from that."""
    loader = next(key for key, spec in nodes.items() if spec["class_type"] == "ControlNetLoader")
    out = {key: {**spec, "inputs": {name: ["union_type", 0] if value == [loader, 0] else value for name, value in spec["inputs"].items()}}
           for key, spec in nodes.items()}
    out["union_type"] = {"class_type": "SetUnionControlNetType", "inputs": {"control_net": [loader, 0], "type": kind}}
    return out


def _lllite(info, kind, *, confirmed_anima=False):
    """The Anima ControlNet-LLLite file for `kind` (tile, depth, pose, inpaint, lineart) in models/controlnet."""
    choices = _choices(info, "AnimaLLLiteApply_sdscripts", "lllite_name")
    hit = model_match.match_in_choices(choices, "controlnet", _known_specs(KNOWN_LLLITE.get(kind, ())))
    if hit:
        return hit
    found = [name for name in choices
             if (base := os.path.basename(name.replace("\\", "/")).lower())
             and ("lllite" in base or "anima" in base) and kind in base
             and (not confirmed_anima or "anima" in name.lower())
             and not model_match.is_non_lllite("controlnet", name)]
    if not found:
        pattern = "animaTileRepair_v20.safetensors" if kind == "tile" else f"anima-lllite-{kind}*.safetensors"
        raise MissingModel(f"No Anima {kind} LLLite model in models/controlnet ({pattern}): ask the "
                         "user to get one.")
    return max(found, key=_version_key)  # the newest version


def _lora(info, prefix):
    """The LoRA file for `prefix` this ComfyUI has (known size + SHA-256 first, else newest by name), or None."""
    choices = _choices(info, "LoraLoaderModelOnly", "lora_name")
    hit = model_match.match_in_choices(choices, "loras", _known_specs(KNOWN_LORAS.get(prefix, ())))
    if hit:
        return hit
    found = [name for name in choices if prefix in name.lower().replace("\\", "/").split("/")[-1]]
    return sorted(found)[-1] if found else None


def _file_like(info, kind, field, marks):
    """The first file node `kind`'s `field` offers whose name has one of `marks` (case, "_" and "-" aside), or None."""
    plain = lambda text: re.sub(r"[_\-\s]", "", str(text).lower())  # noqa: E731
    return next((name for name in _choices(info, kind, field)
                 if any(plain(mark) in plain(name.replace("\\", "/").split("/")[-1]) for mark in marks)), None)


def _checkpoint(info, prefix):
    """The checkpoint file for `prefix` (known size + SHA-256 first, else newest by name), or None."""
    choices = _choices(info, "CheckpointLoaderSimple", "ckpt_name")
    hit = model_match.match_in_choices(choices, "checkpoints", _known_specs(KNOWN_CHECKPOINTS.get(prefix, ())))
    if hit:
        return hit
    found = [name for name in choices if prefix in name.lower().replace("\\", "/").split("/")[-1]]
    return sorted(found)[-1] if found else None


def _variant(name, block, main_base, info):
    """`block` as it is built for the canvas's model: its variant for that model's family merged over it
    (on an Anima model an LLLite stands in for the ControlNet), else itself. A variant whose LoRAs
    ("loras", a speed-up) this ComfyUI lacks gives the block itself, saying what the LoRA would do."""
    variants = block.get("variants") or {}
    if not variants:
        return block
    from .model_advice import family

    kind = family(main_base())
    if kind not in variants:
        return block
    variant = variants[kind]
    if any(_lora(info, prefix) is None for prefix in (variant.get("loras") or {}).values()):
        return {**block, "after": f"{block['after']} {variant['without_loras']}"}
    return {**block, **variant}


def small_card():
    """Whether the graphics card has 8 GB or less (no card, or no ComfyUI: no)."""
    from .ai_run_watch import vram

    memory = vram()
    return bool(memory) and memory["total_mb"] < SMALL_CARD_MB


def _tiled(spec):
    """A VAEDecode as ComfyUI's VAEDecodeTiled, its links and title kept."""
    return {**spec, "class_type": "VAEDecodeTiled", "inputs": {**spec["inputs"], **TILED_DECODE}}


def nodes_of(name, info, image=None, main_base=lambda: "", base_of=lambda name: ""):
    """Block `name` as add_nodes' group, its values filled in, or BlockError saying why not."""
    return build(name, info, image, main_base, base_of)["nodes"]


def enlargement(rule, size):
    """How many times a block enlarges a picture of `size` (width, height; None: unknown) so it ends
    near rule["megapixels"]: never smaller, at most rule["most"], rule["unknown"] without a size."""
    if not size:
        return rule["unknown"]
    return round(min(rule["most"], max(1.0, math.sqrt(rule["megapixels"] * 1_000_000 / (size[0] * size[1])))), 2)


def build(name, info, image=None, main_base=lambda: "", base_of=lambda name: "", scene=None, size_of=lambda image: None, model=None,
          control=None):
    """Block `name` built for this canvas: {nodes (add_nodes' group, its values filled in), roles, after},
    or BlockError saying why not. A block with variants or a ControlNet asks `main_base()` (once) for
    the canvas's model's base model (a standalone one's: `model`'s, the loader value it is built on),
    and `base_of` for each ControlNet's; one that enlarges the picture by its size ("enlarge") asks `size_of(image)`."""
    block = BLOCKS.get(name)
    if not block:
        raise BlockError(f"No block {name!r}; there are: {', '.join(BLOCKS)}.")
    block = stand_in(block, info)
    asked = []
    def main():
        if not asked:
            asked.append(main_base())
        return asked[0]
    if name in turned_off():
        raise BlockError(f"The user turned block {name} off in Anomalous (its 做法 panel): use another way, or ask them.")
    def packs_here(block):
        missing = sorted({pack for kind, pack in block["packs"].items() if kind not in info})
        if missing:
            instead = f" Use block {block['instead']} instead, or ask the user to install it with ComfyUI-Manager." if block.get("instead") else \
                " Ask the user to install it with ComfyUI-Manager."
            raise MissingPack(f"Block {name} needs {', '.join(missing)}, not installed here.{instead}", missing)
    follows = pose_wiring.PRESETS.get(name)  # a ready control picture from the library: "pose" or "depth"
    if follows and not pose_wiring.family(main()):
        raise BlockError(f"{follows.capitalize()} control needs a confirmed base model family. Select a known checkpoint first.")
    packs_here(block)  # before the page is asked which model the canvas has
    block = _variant(name, block, main, info)
    packs_here(block)
    if block.get("requires_family"):
        if family(main()) != block["requires_family"]:
            raise BlockError(f"Block {name} requires a confirmed {block['requires_family']} model; check the canvas model first.")
    if block.get("takes") and not (isinstance(image, str) and image.strip()) or block.get("takes") == "draft" and image != "$preset":
        raise BlockError(f"Block {name} needs image: {TAKES[block['takes']]}.")
    if block.get("scene") and not (isinstance(scene, str) and scene.strip()):
        raise BlockError(f"Block {name} needs {SCENE}.")
    if block.get("standalone") and not model:
        raise BlockError(f"Block {name} needs the model to draw with: model (a model_id from search_models), or one the user picked for the task.")
    fills = {"$image": (image or "").strip(), "$scene": (scene or "").strip(), "$model": model or ""}
    for role, (kind, field, marks) in (block.get("files") or {}).items():  # files a family needs beside its model (Anima's text encoder, VAE)
        fills[role] = _file_like(info, kind, field, marks)
        if fills[role] is None:
            raise BlockError(f"Block {name} needs a {kind} file named like {marks[0]} on this model; there is none here. "
                             "Ask the user to download it (search_models finds what is installed).")
    for role, prefix in (block.get("detectors") or {}).items():
        fills[f"${role}"] = _detector(info, prefix)
    for role, prefix in (block.get("loras") or {}).items():
        fills[f"${role}"] = _lora(info, prefix)
    for role, prefix in (block.get("checkpoints") or {}).items():  # only optional nodes take one (SAM3 before the hand detector)
        fills[f"${role}"] = _checkpoint(info, prefix)
    for role, kind in (block.get("optional_lllite") or {}).items():  # likewise (a Tile holding the lines of a redraw)
        try:
            fills[f"${role}"] = _lllite(info, kind)
        except MissingModel:
            fills[f"${role}"] = None
    if block.get("enlarge"):
        fills["$enlarge"] = enlargement(block["enlarge"], size_of(fills["$image"]))
    if block.get("upscaler"):
        fills["$upscaler"], times = _upscaler(info, block.get("upscale_by", 2.0))
        fills["$fit"] = round(block.get("upscale_by", 1) / times, 4)  # the model's 4× brought back to the block's size
    nodes = dict(block["nodes"])
    if follows:
        # The person's own pick from the control library (model, is it a Union), checked by the caller; else a verified one.
        choice, union = control or pose_wiring.verified_control(info, main(), follows)
        fills["$lllite" if block.get("lllite") else "$controlnet"] = choice
        if union:
            nodes = _told_its_type(nodes, UNION_TYPES[follows])
    elif block.get("control"):
        fills["$controlnet"] = _controlnet(info, block["control"], main(), base_of)
        if _is_union_controlnet(fills["$controlnet"]):
            if "SetUnionControlNetType" in info:
                nodes = _told_its_type(nodes, UNION_TYPES[block["control"]])
    if block.get("lllite") and not follows:
        fills["$lllite"] = _lllite(info, block["lllite"])
    # A node that only makes the block better (ColorMatch after an upscale, SAM3 finding hands before the
    # detector) goes when its pack or its model is missing, or a node it takes from went, or nothing
    # takes from it any more; a link "match|decode" takes the first of those nodes still there, or the role.
    def kept(key, spec):
        return not spec.get("optional") or spec["class_type"] in info and all(
            fills.get(value, "") is not None if isinstance(value, str) else
            "|" in value[0] or value[0].startswith("$") or value[0] in nodes
            for value in spec["inputs"].values() if isinstance(value, (str, list))) and (
            "wire_to" in spec or any(key in value[0].split("|") for other in nodes.values()
                                     for value in other["inputs"].values() if isinstance(value, list)))
    while any(not kept(key, spec) for key, spec in nodes.items()):
        nodes = {key: spec for key, spec in nodes.items() if kept(key, spec)}
    link = lambda value: [next(key for key in value[0].split("|") if key in nodes or key.startswith("$")), value[1]] if "|" in str(value[0]) else value  # noqa: E731
    built = {key: {**{field: value for field, value in spec.items() if field != "optional"},
                   "inputs": {input: fills.get(value, value) if isinstance(value, str) else link(value) if isinstance(value, list) else value
                              for input, value in spec["inputs"].items()}} for key, spec in nodes.items()}
    if BLOCKS[name].get("job") == "upscale" and "VAEDecodeTiled" in info and small_card():
        built = {key: _tiled(spec) if spec["class_type"] == "VAEDecode" else spec for key, spec in built.items()}
    return {"nodes": built, "roles": block.get("roles") or {}, "after": block["after"], "tested": tested_words(BLOCKS[name])}
