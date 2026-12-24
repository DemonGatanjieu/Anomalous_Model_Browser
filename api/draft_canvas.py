"""A draft of the control library put to use on the canvas, for the AI (mcp_drafts.py) and the library's button alike: as the
base the sampler paints over, or, on a MOSS-Image model, as the picture its prompt looks at, with the draft's boxes in the
words. The two ways are blocks (blocks/draft_*.json), so the user can turn them off like any other."""
from . import draft_notes, model_advice, pose_presets, pose_render, reference_blocks

BLOCK_OF = {"base": "draft_finish", "reference": "draft_reference"}


def is_moss(base, model=""):
    return "moss" in f"{model_advice.family(base)} {model}".lower()


def uses(info, model, off=None):
    """The ways this canvas can take a draft, the best one first said by default_use."""
    off = reference_blocks.turned_off() if off is None else off
    base = model_advice._main_base(model) if model else ""
    ways = ["base", *(["reference"] if is_moss(base, model or "") and "TextEncodeMOSSImageEdit" in info else [])]
    return [way for way in ways if BLOCK_OF[way] not in off]


def default_use(ways, notes):
    """A draft that knows where things are is told to MOSS; any other is painted over."""
    return "reference" if "reference" in ways and (notes["items"] or "base" not in ways) else next(iter(ways), None)


def build(draft_id, info, line, use=None, caption="", width=None, height=None):
    """The group for the canvas ({nodes, roles, after, use, image, width, height}): `line` is what the page says of the
    sampler's model, size and prompt. BlockError or ValueError when it cannot be."""
    draft = pose_presets.read(draft_id)
    notes, model = draft["draft"], line.get("model") or ""
    ways = uses(info, model)
    use = use or default_use(ways, notes)
    if use not in ways:
        raise reference_blocks.BlockError(
            "As a reference a draft needs a MOSS-Image model on the canvas and a ComfyUI with TextEncodeMOSSImageEdit; use='base' works on any."
            if use == "reference" and "reference" not in ways and BLOCK_OF[use] not in reference_blocks.turned_off()
            else "The user turned this way of using drafts off in Anomalous.")
    base = "MOSS Image" if is_moss(model_advice._main_base(model) if model else "", model) else model_advice._main_base(model) if model else ""
    built = reference_blocks.build(BLOCK_OF[use], info, "$preset", lambda: base)
    now = line.get("width"), line.get("height")
    size = (width, height) if width and height else draft_notes.picture_size(draft["ratio"], *now, own=draft["pixels"])
    pose_render.options(*size)
    nodes, roles = built["nodes"], {role: dict(values) for role, values in built["roles"].items()}
    if use == "reference":
        whole = caption or notes["summary"] or draft_notes.whole_view(line.get("words") or "")
        prompt = draft_notes.box_prompt(notes, draft["ratio"], *size, whole) or caption
        if prompt:  # else the page carries over the words that were there
            nodes["words"]["inputs"]["prompt"] = draft_notes.on_canvas(prompt) if notes["items"] else prompt
        if not all(now):  # nothing on the canvas says a size: give the sampler one of its own
            nodes["size"] = {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": size[0], "height": size[1], "batch_size": 1}, "wire_to": "$sampler"}
        elif tuple(now) != tuple(size):
            roles["size"] = {"width": size[0], "height": size[1]}
    picture = pose_render.render(draft_id, *size)
    nodes["draft"]["inputs"]["image"] = pose_render.load_image_value(picture["image"])
    return {"nodes": nodes, "roles": roles, "after": built["after"], "use": use, "block": BLOCK_OF[use],
            "image": picture["image"], "width": size[0], "height": size[1]}
