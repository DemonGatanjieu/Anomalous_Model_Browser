"""Detached, human-selected pose controls. No sampler, graph roles or automatic wiring."""
import hashlib
import os
import re

from . import model_advice, model_match, pose_wiring, reference_blocks as blocks

ANIMA = "AnimaLLLiteApply_sdscripts"
PRESET = "control_pose_preset"


def _candidate(file, path):
    """Only a catalog match can be preselected. Filename hints merely offer a manual choice."""
    for family, keys in pose_wiring.MODELS.items():
        for key in keys:
            if model_match.matches_spec(path, blocks.MODELS.get(key)):
                kind = "anima" if family == "Anima" else "union" if key in blocks.UNION_MODELS else "control"
                return family, kind, key
    name = file.lower().replace("\\", "/")
    pose = re.search(r"open[_. -]?pose|(?:^|[/_. -])pose(?:[/_. -]|$)", name)
    union = any(word in name for word in blocks.ANY_CONTROL)
    if not pose and not union:
        return None
    base = model_advice.base_of(path)
    if "lllite" in name or "ll_lite" in name:
        if pose and ("anima" in name or pose_wiring.family(base) == "Anima") and not model_match.is_non_lllite("controlnet", file):
            return "Anima", "anima", ""
        return None
    family = pose_wiring.family(base or next((b for mark, b in blocks.NAMED_BASES if mark in name), ""))
    if family == "Anima" or "anima" in name:
        return None
    return family, "union" if union else "control", ""


def catalogue(info):
    normal = blocks._choices(info, "ControlNetLoader", "control_net_name")
    anima = blocks._choices(info, ANIMA, "lllite_name")
    rows = []
    for file in dict.fromkeys(normal + anima):
        if any(part in ("", ".", "..") or ":" in part or "\x00" in part for part in file.replace("\\", "/").split("/")):
            continue
        path = model_match.full_path("controlnet", file)
        if not path:
            continue
        try:
            candidate = _candidate(file, path)
            if not candidate:
                continue
            family, kind, spec = candidate
            if file not in (anima if kind == "anima" else normal):
                continue
            if kind == "union" and "SetUnionControlNetType" not in info:
                continue
            # Remember the exact file, not a basename, list index or an arbitrary replacement.
            stat = os.stat(path)
            signature = spec or (stat.st_size, stat.st_mtime_ns)
            token = hashlib.sha256(repr((file, family, kind, signature)).encode()).hexdigest()
            rows.append(dict(key=token, model=file, kind=kind, family=family, verified=bool(spec)))
        except OSError:
            continue  # model moved during the scan
    return rows


def detached(choice, image):
    """Use the same node defaults as the verified preset. Keep only links inside the new group."""
    block = blocks.BLOCKS[PRESET]
    if choice["kind"] == "anima":
        block = block["variants"]["anima"]
    nodes = block["nodes"]
    if choice["kind"] == "union":
        nodes = blocks._told_its_type(nodes, blocks.UNION_TYPES["pose"])
    fill = {"$image": image, "$controlnet": choice["model"], "$lllite": choice["model"]}
    result = {}
    for name, spec in nodes.items():
        inputs = {}
        for field, value in spec["inputs"].items():
            if isinstance(value, list):
                if value[0] in nodes:
                    inputs[field] = list(value)
            else:
                inputs[field] = fill.get(value, value)
        result[name] = {"class_type": spec["class_type"], "inputs": inputs}
    return result
