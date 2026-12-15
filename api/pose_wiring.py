"""Evidence required for automatic BODY-18 wiring, shared by the picker and MCP."""
from . import model_advice, model_heads, model_match

FOLDERS = {"CheckpointLoaderSimple": "checkpoints", "UNETLoader": "diffusion_models"}
MODELS = {
    "SDXL": ("thibauld_openpose_sdxl", "noob_openpose", "union_promax_sdxl"),
    "SD 1.5": ("openpose_sd15_fp16",),
    "Anima": ("anima_lllite_pose",),
}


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


def verified_control(info, base):
    """Return the exact dropdown choice and whether a verified Union model needs an OpenPose selector."""
    from . import reference_blocks as blocks

    name = family(base)
    if not name:
        raise blocks.BlockError("Pose auto-wiring requires a verified SDXL, SD 1.5 or Anima base.")
    anima = name == "Anima"
    node, field = ("AnimaLLLiteApply_sdscripts", "lllite_name") if anima else ("ControlNetLoader", "control_net_name")
    choices = blocks._choices(info, node, field)
    keys = sorted(MODELS[name], key=lambda k: blocks.MODELS[k]["base"].lower() != base.lower())
    choice, spec = model_match.match_spec_in_choices(choices, "controlnet", blocks._known_specs(keys))
    if not choice:
        raise blocks.MissingModel(f"No verified {name} OpenPose control model. Use image placement for manual wiring.")
    union = any(spec == blocks.MODELS[key] for key in blocks.UNION_MODELS)
    if union and "SetUnionControlNetType" not in info:
        raise blocks.BlockError("Union pose control requires SetUnionControlNetType. Update ComfyUI.")
    return choice, union
