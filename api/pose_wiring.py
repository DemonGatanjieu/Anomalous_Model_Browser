"""Evidence required for automatic pose and depth control wiring, shared by the control library and MCP."""
from . import model_advice, model_heads, model_match

FOLDERS = {"CheckpointLoaderSimple": "checkpoints", "UNETLoader": "diffusion_models"}
MODELS = {
    "SDXL": ("thibauld_openpose_sdxl", "noob_openpose", "union_promax_sdxl"),
    "SD 1.5": ("openpose_sd15_fp16",),
    "Anima": ("anima_lllite_pose",),
}
DEPTH_MODELS = {
    "SDXL": ("xinsir_depth_sdxl", "union_promax_sdxl"),
    "SD 1.5": (),  # none whose file AMB can verify yet
    "Anima": ("anima_lllite_depth",),
}
CONTROL_MODELS = {"pose": MODELS, "depth": DEPTH_MODELS}
# NoobAI grew out of Illustrious, and its pose model follows a skeleton there where the plain SDXL one lets even a raised arm go.
KIN = {"illustrious": "noobai"}
# The blocks that take a ready control picture from the library, and what each follows.
PRESETS = {"control_pose_preset": "pose", "control_depth_preset": "depth"}
BLOCK_OF = {kind: name for name, kind in PRESETS.items()}


def family(base):
    value = str(base or "").strip().lower()
    if value == "anima":
        return "Anima"
    if value == "sd 1.5":
        return "SD 1.5"
    if value in {"sdxl", "sdxl 1.0", "sdxl 1.0 base", "pony", "illustrious", "noobai"}:
        return "SDXL"
    return ""


def loader_base(model, loader):
    """Use the actual loader's folder. A matching basename in a different folder proves nothing."""
    folder = FOLDERS.get(loader) if isinstance(loader, str) else None
    if not folder or not isinstance(model, str) or len(model) > 1024 or any(
            part in ("", ".", "..") or ":" in part or "\x00" in part for part in model.replace("\\", "/").split("/")):
        return ""
    path = model_match.full_path(folder, model)
    if not path:
        return ""
    header = model_heads.inspect(path)
    if not header.get("sure") or header.get("kind") != folder or header.get("format") != "safetensors":
        return ""
    base = header.get("base")
    name = family(base)
    if not name or (loader == "UNETLoader") != (name == "Anima"):
        return ""
    scanned = model_advice.base_of(path)
    if scanned and family(scanned) != name:
        return ""
    return scanned or base


def farther(base):
    """Sorts keys of block_models.json: the control models made for `base` itself come first."""
    from . import reference_blocks as blocks

    near = KIN.get(base.lower(), base.lower())
    return lambda key: key not in blocks.MODELS or blocks.MODELS[key]["base"].lower() != near


def verified_control(info, base, kind="pose"):
    """The exact dropdown choice for a `kind` control picture, and whether it is a verified Union model that must be told its type."""
    from . import reference_blocks as blocks

    name = family(base)
    if not name:
        raise blocks.BlockError(f"{kind.capitalize()} auto-wiring requires a verified SDXL, SD 1.5 or Anima base.")
    anima = name == "Anima"
    node, field = ("AnimaLLLiteApply_sdscripts", "lllite_name") if anima else ("ControlNetLoader", "control_net_name")
    choices = blocks._choices(info, node, field)
    keys = sorted(CONTROL_MODELS[kind][name], key=farther(base))
    choice, spec = model_match.match_spec_in_choices(choices, "controlnet", blocks._known_specs(keys))
    if not choice:
        words = "OpenPose" if kind == "pose" else kind
        raise blocks.MissingModel(f"No verified {name} {words} control model. Use image placement for manual wiring.")
    union = any(spec == blocks.MODELS[key] for key in blocks.UNION_MODELS)
    if union and "SetUnionControlNetType" not in info:
        raise blocks.BlockError(f"Union {kind} control requires SetUnionControlNetType. Update ComfyUI.")
    return choice, union
