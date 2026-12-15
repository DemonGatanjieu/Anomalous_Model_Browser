"""Configured model-folder visibility, grouping mode, ordering, and scan-scope hub.

Single source of truth for how models are grouped across the Models page, folder settings,
AI Workbench materials picker, reusable model picker, quick index, and scanner:
- `abstract` ("by model type"): merges legacy ComfyUI aliases (`unet` -> `diffusion_models`,
  `clip` -> `text_encoders`) and multiple registered paths of a type into one logical group.
- `physical` ("by folders on disk"): groups by physical folder basename (`unet`, `clip`, …).
Editing visibility or order in either mode keeps the companion mode's config in sync.

Shown folders are also the ones scans read, so a workflow can carry each model's fingerprint
only for them. Text encoders, CLIP vision and upscalers are shown by default since
2026-10 (FOLDER_DEFAULTS_VERSION 2); an older config.json gets them turned on once.
"""

import json
import os

from aiohttp import web
import folder_paths

from .path_utils import atomic_write_json

DEFAULT_TYPES = ['checkpoints', 'loras', 'diffusion_models', 'unet', 'controlnet', 'vae',
                 'text_encoders', 'clip', 'clip_vision', 'upscale_models']
LEGACY_TYPE_ALIASES = {'unet': 'diffusion_models', 'clip': 'text_encoders'}
CANONICAL_DEFAULT_TYPES = ['checkpoints', 'loras', 'diffusion_models', 'controlnet', 'vae',
                           'text_encoders', 'clip_vision', 'upscale_models']
# Added to the defaults in version 2 (the components a workflow's fingerprints need most).
ADDED_IN_2 = {'text_encoders', 'clip', 'clip_vision', 'upscale_models'}
FOLDER_DEFAULTS_VERSION = 2

LEGACY_PHYSICAL_DEFAULTS = {
    'checkpoints', 'loras', 'unet', 'diffusion_models', 'controlnet', 'vae',
    'text_encoders', 'clip', 'clip_vision', 'upscale_models',
}


def canonical_folder_type(folder_type):
    """Maps legacy ComfyUI aliases (`unet` -> `diffusion_models`, `clip` -> `text_encoders`)."""
    return LEGACY_TYPE_ALIASES.get(folder_type, folder_type)


def config_path():
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")


def _read_config(path=None):
    try:
        with open(path or config_path(), 'r', encoding='utf-8') as f:
            cfg = json.load(f)
            return cfg if isinstance(cfg, dict) else {}
    except Exception:
        return {}


def _ordered_registered_types():
    """Registered folder_paths keys with canonical keys before legacy aliases (`unet`, `clip`)."""
    keys = list(folder_paths.folder_names_and_paths.keys())
    return [k for k in keys if k not in LEGACY_TYPE_ALIASES] + [k for k in keys if k in LEGACY_TYPE_ALIASES]


def _folder_topology():
    """Inspect ComfyUI's registered folders once: canonical types, disk basenames, and real dirs."""
    type_to_bns = {}
    bn_to_types = {}
    all_canonical = []
    all_bns = []
    roots = []
    seen_real = set()

    for raw_type in _ordered_registered_types():
        canonical = canonical_folder_type(raw_type)
        if canonical not in type_to_bns:
            type_to_bns[canonical] = []
            all_canonical.append(canonical)
        try:
            paths = folder_paths.get_folder_paths(raw_type) or []
        except Exception:
            continue
        for path_idx, base_dir in enumerate(paths):
            norm = os.path.normpath(base_dir)
            drive = os.path.splitdrive(norm)[0]
            bn = os.path.basename(norm) or drive or os.path.sep
            if bn:
                if bn not in type_to_bns[canonical]:
                    type_to_bns[canonical].append(bn)
                if bn not in bn_to_types:
                    bn_to_types[bn] = []
                    all_bns.append(bn)
                if canonical not in bn_to_types[bn]:
                    bn_to_types[bn].append(canonical)
            if not os.path.isdir(base_dir):
                continue
            real_dir = os.path.realpath(base_dir)
            real_key = os.path.normcase(real_dir)
            if real_key in seen_real:
                continue
            seen_real.add(real_key)
            parent = os.path.basename(os.path.dirname(norm)) or ''
            roots.append({
                "type": raw_type,
                "canonical_type": canonical,
                "path_idx": path_idx,
                "base_dir": real_dir,
                "basename": bn or raw_type,
                "parent": parent,
                "drive": drive if drive.endswith(":") else "",
                "root_label": f"{drive} · {bn}" if drive.endswith(":") and drive != bn else bn,
            })
    return {
        "type_to_bns": type_to_bns,
        "bn_to_types": bn_to_types,
        "all_canonical": all_canonical,
        "all_bns": all_bns,
        "roots": roots,
    }


def _dedupe_abstract_items(items, valid_canonical):
    """Normalizes legacy aliases in a saved `folder_types_config` list without dropping visibility."""
    by_canonical = {}
    order = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        raw = item.get("type")
        if not isinstance(raw, str):
            continue
        canonical = canonical_folder_type(raw)
        if canonical not in valid_canonical:
            continue
        visible = bool(item.get("visible", True))
        if canonical not in by_canonical:
            order.append(canonical)
            by_canonical[canonical] = visible
        else:
            # Prefer visible if either canonical or legacy alias was enabled.
            by_canonical[canonical] = by_canonical[canonical] or visible
    return [{"type": t, "visible": by_canonical[t]} for t in order]


def _physical_default(bn, topo, abstract=()):
    """A disk name is arbitrary. Take its default from the registered model types."""
    by_type = {item["type"]: item["visible"] for item in
               _dedupe_abstract_items(abstract, set(topo["all_canonical"]))}
    return any(by_type.get(ct, ct in CANONICAL_DEFAULT_TYPES) for ct in topo["bn_to_types"][bn])


def _derive_physical_from_abstract(abstract_items, existing_physical, topo):
    """Builds a synced `physical_folders_config` from abstract type visibility & order."""
    existing_order = {}
    existing_vis = {}
    for idx, item in enumerate(existing_physical or []):
        if isinstance(item, dict) and isinstance(item.get("type"), str):
            bn = item["type"]
            if bn not in existing_order:
                existing_order[bn] = idx
                existing_vis[bn] = bool(item.get("visible", True))

    valid_bns = set(topo["all_bns"])
    emitted = set()
    shown = []
    hidden = []

    for item in _dedupe_abstract_items(abstract_items, set(topo["all_canonical"])):
        bns = [bn for bn in topo["type_to_bns"].get(item["type"], []) if bn in valid_bns and bn not in emitted]
        bns.sort(key=lambda bn: (existing_order.get(bn, len(existing_order)), topo["all_bns"].index(bn)))
        target = shown if item["visible"] else hidden
        for bn in bns:
            emitted.add(bn)
            target.append({"type": bn, "visible": item["visible"]})

    for bn in topo["all_bns"]:
        if bn in emitted:
            continue
        vis = existing_vis.get(bn, _physical_default(bn, topo, abstract_items))
        (shown if vis else hidden).append({"type": bn, "visible": vis})
    return shown + hidden


def _derive_abstract_from_physical(physical_items, existing_abstract, topo):
    """Builds a synced `folder_types_config` from physical folder visibility & order."""
    valid_canonical = set(topo["all_canonical"])
    prev_items = _dedupe_abstract_items(existing_abstract, valid_canonical)
    prev_vis = {item["type"]: item["visible"] for item in prev_items}
    prev_pos = {item["type"]: idx for idx, item in enumerate(prev_items)}

    phys_entries = [
        {"type": item["type"], "visible": bool(item.get("visible", True))}
        for item in (physical_items or [])
        if isinstance(item, dict) and isinstance(item.get("type"), str)
    ]
    phys_index = {item["type"]: idx for idx, item in enumerate(phys_entries)}
    phys_vis = {item["type"]: item["visible"] for item in phys_entries}

    shown = []
    hidden = []
    for pos, ct in enumerate(topo["all_canonical"]):
        bns = topo["type_to_bns"].get(ct, [])
        configured_bns = [bn for bn in bns if bn in phys_vis]
        if configured_bns:
            vis = any(phys_vis[bn] for bn in configured_bns)
            vis_indices = [phys_index[bn] for bn in configured_bns if phys_vis[bn]]
            rank = min(vis_indices) if vis_indices else min(phys_index[bn] for bn in configured_bns)
        else:
            vis = prev_vis.get(ct, ct in CANONICAL_DEFAULT_TYPES)
            rank = len(phys_entries) + prev_pos.get(ct, len(prev_pos) + pos)
        (shown if vis else hidden).append((rank, pos, {"type": ct, "visible": vis}))

    shown.sort(key=lambda row: (row[0], row[1]))
    hidden.sort(key=lambda row: (row[0], row[1]))
    return [row[2] for row in shown] + [row[2] for row in hidden]


def sync_folder_configs(cfg, changed_key=None):
    """Keeps `folder_types_config` and `physical_folders_config` aligned on config saves."""
    topo = _folder_topology()
    cfg["registered_root_defaults"] = True
    if changed_key == "folder_types_config":
        cleaned = _dedupe_abstract_items(cfg.get("folder_types_config"), set(topo["all_canonical"]))
        cfg["folder_types_config"] = cleaned
        cfg["physical_folders_config"] = _derive_physical_from_abstract(
            cleaned, cfg.get("physical_folders_config"), topo
        )
        cfg["folder_configs_synced"] = True
    elif changed_key == "physical_folders_config":
        cfg["folder_types_config"] = _derive_abstract_from_physical(
            cfg.get("physical_folders_config"), cfg.get("folder_types_config"), topo
        )
        cfg["folder_configs_synced"] = True
    elif not cfg.get("folder_configs_synced"):
        # First mode switch from an older unsynced config: seed target mode from the active config.
        if cfg.get("folder_view_mode") == "physical" and isinstance(cfg.get("folder_types_config"), list):
            cfg["physical_folders_config"] = _derive_physical_from_abstract(
                cfg.get("folder_types_config"), cfg.get("physical_folders_config"), topo
            )
            cfg["folder_configs_synced"] = True
        elif cfg.get("folder_view_mode") == "abstract" and isinstance(cfg.get("physical_folders_config"), list):
            cfg["folder_types_config"] = _derive_abstract_from_physical(
                cfg.get("physical_folders_config"), cfg.get("folder_types_config"), topo
            )
            cfg["folder_configs_synced"] = True
    return cfg


def upgrade_folder_defaults(path=None):
    """Once per config.json: the folders added to the defaults are shown (and scanned) even
    where an earlier version saved them as hidden. True when the file changed."""
    path = path or config_path()
    try:
        with open(path, encoding='utf-8') as source:
            cfg = json.load(source)
    except (OSError, ValueError):
        return False  # no config yet: the defaults apply as they are
    if not isinstance(cfg, dict):
        return False
    changed = int(cfg.get("folder_defaults_version") or 1) < FOLDER_DEFAULTS_VERSION
    if changed:
        for key in ("folder_types_config", "physical_folders_config"):
            for item in cfg.get(key) or []:
                if isinstance(item, dict) and item.get("type") in ADDED_IN_2:
                    item["visible"] = True
        cfg["folder_defaults_version"] = FOLDER_DEFAULTS_VERSION
    physical = cfg.get("physical_folders_config")
    if isinstance(physical, list) and not cfg.get("registered_root_defaults"):
        # Old settings saved even untouched, default-hidden disk rows. Restore those
        # for enabled categories once. Subsequent explicit switches always win.
        topo = _folder_topology()
        for row in physical:
            bn = row.get("type") if isinstance(row, dict) else None
            if (isinstance(bn, str) and bn in topo["bn_to_types"] and bn not in LEGACY_PHYSICAL_DEFAULTS
                    and _physical_default(bn, topo, cfg.get("folder_types_config"))):
                row["visible"] = True
        cfg["registered_root_defaults"] = True
        changed = True
    if not changed:
        return False
    atomic_write_json(path, cfg)
    return True


def get_folder_view_mode():
    mode = _read_config().get("folder_view_mode", "abstract")
    return "physical" if mode == "physical" else "abstract"


def get_all_physical_basenames():
    return list(_folder_topology()["all_bns"])


def get_active_physical_basenames():
    topo = _folder_topology()
    all_bns = topo["all_bns"]
    valid_bns = set(all_bns)
    cfg = _read_config()
    pfc = cfg.get("physical_folders_config")
    if not isinstance(pfc, list) and isinstance(cfg.get("folder_types_config"), list):
        pfc = _derive_physical_from_abstract(cfg.get("folder_types_config"), None, topo)

    if isinstance(pfc, list) and pfc:
        active = []
        configured = set()
        for item in pfc:
            if not isinstance(item, dict):
                continue
            bn = item.get("type")
            if bn in valid_bns and bn not in configured:
                configured.add(bn)
                if item.get("visible", True):
                    active.append(bn)
        for bn in all_bns:
            if bn not in configured and _physical_default(bn, topo, cfg.get("folder_types_config")):
                active.append(bn)
        return active

    return [bn for bn in all_bns if _physical_default(bn, topo, cfg.get("folder_types_config"))]


def get_active_folder_types():
    topo = _folder_topology()
    all_canonical = topo["all_canonical"]
    valid_canonical = set(all_canonical)
    cfg = _read_config()
    ftc = cfg.get("folder_types_config")
    if not isinstance(ftc, list) and isinstance(cfg.get("physical_folders_config"), list):
        ftc = _derive_abstract_from_physical(cfg.get("physical_folders_config"), None, topo)

    if isinstance(ftc, list) and ftc:
        deduped = _dedupe_abstract_items(ftc, valid_canonical)
        configured = {item["type"] for item in deduped}
        active = [item["type"] for item in deduped if item["visible"]]
        for ct in all_canonical:
            if ct not in configured and ct in CANONICAL_DEFAULT_TYPES:
                active.append(ct)
        return active

    return [ct for ct in CANONICAL_DEFAULT_TYPES if ct in valid_canonical]


def get_active_model_groups():
    """The single authoritative model-group list for Models page, AI Workbench, pickers and scans."""
    mode = get_folder_view_mode()
    topo = _folder_topology()
    roots = topo["roots"]
    groups = []

    if mode == "physical":
        for bn in get_active_physical_basenames():
            matched = [r for r in roots if r["basename"] == bn]
            if not matched:
                continue
            groups.append({
                "group_id": bn,
                "mode": "physical",
                "order": len(groups),
                "type": matched[0]["type"],
                "canonical_type": matched[0]["canonical_type"],
                "label": bn,
                "roots": matched,
            })
    else:
        for ct in get_active_folder_types():
            matched = [r for r in roots if r["canonical_type"] == ct]
            if not matched:
                continue
            groups.append({
                "group_id": ct,
                "mode": "abstract",
                "order": len(groups),
                "type": matched[0]["type"],
                "canonical_type": ct,
                "label": ct,
                "roots": matched,
            })
    return {"mode": mode, "groups": groups}


def get_group_summary():
    """Lightweight grouping snapshot for AI Workbench catalog responses."""
    active = get_active_model_groups()
    return {
        "mode": active["mode"],
        "groups": [
            {"id": g["group_id"], "type": g["type"], "label": g["label"], "order": g["order"]}
            for g in active["groups"]
        ],
    }


def get_active_model_roots():
    """Return folder-manager-visible roots in exact configured order with stable model locators."""
    roots = []
    for group in get_active_model_groups()["groups"]:
        for root in group["roots"]:
            roots.append({
                "type": root["type"],
                "path_idx": root["path_idx"],
                "base_dir": root["base_dir"],
                "basename": root["basename"],
                "root_label": root["root_label"],
                "group": group["group_id"],
                "group_order": group["order"],
            })
    return roots


def get_active_scan_paths():
    return [root["base_dir"] for root in get_active_model_roots()]


def list_all_folder_types():
    """Returns `{folder_types, folder_view_mode}` for Settings -> Model folders."""
    mode = get_folder_view_mode()
    topo = _folder_topology()
    cfg = _read_config()
    result = []

    if mode == "physical":
        all_bns = topo["all_bns"]
        valid_bns = set(all_bns)
        pfc = cfg.get("physical_folders_config")
        if not isinstance(pfc, list) and isinstance(cfg.get("folder_types_config"), list):
            pfc = _derive_physical_from_abstract(cfg.get("folder_types_config"), None, topo)
        configured = set()
        for item in pfc or []:
            if not isinstance(item, dict):
                continue
            bn = item.get("type")
            if bn in valid_bns and bn not in configured:
                configured.add(bn)
                types_for_bn = topo["bn_to_types"].get(bn, [])
                result.append({
                    "type": bn,
                    "visible": bool(item.get("visible", True)),
                    "canonical_type": types_for_bn[0] if types_for_bn else bn,
                })
        for bn in all_bns:
            if bn not in configured:
                types_for_bn = topo["bn_to_types"].get(bn, [])
                result.append({
                    "type": bn,
                    "visible": _physical_default(bn, topo, cfg.get("folder_types_config")),
                    "canonical_type": types_for_bn[0] if types_for_bn else bn,
                })
    else:
        all_canonical = topo["all_canonical"]
        valid_canonical = set(all_canonical)
        ftc = cfg.get("folder_types_config")
        if not isinstance(ftc, list) and isinstance(cfg.get("physical_folders_config"), list):
            ftc = _derive_abstract_from_physical(cfg.get("physical_folders_config"), None, topo)
        deduped = _dedupe_abstract_items(ftc, valid_canonical)
        configured = set()
        for item in deduped:
            ct = item["type"]
            configured.add(ct)
            result.append({
                "type": ct,
                "visible": item["visible"],
                "folders": topo["type_to_bns"].get(ct, []),
            })
        for ct in all_canonical:
            if ct not in configured:
                result.append({
                    "type": ct,
                    "visible": ct in CANONICAL_DEFAULT_TYPES,
                    "folders": topo["type_to_bns"].get(ct, []),
                })

    return {"folder_types": result, "folder_view_mode": mode}


async def api_get_all_folder_types(request):
    return web.json_response(list_all_folder_types())
