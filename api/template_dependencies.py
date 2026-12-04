"""Static requirements of an official canvas graph, including its instantiated subgraphs."""
import os
import re
import sys
from dataclasses import dataclass
from pathlib import PurePosixPath

import folder_paths

from .download_sources import host_of
from .engine_combo_lookup import _FIXED
from .model_constants import MODEL_EXTENSIONS

# Ordered model widgets; CheckpointLoader starts with a separate config filename.
LOADERS = {**_FIXED,
           "TripleCLIPLoader": dict.fromkeys(("clip_name1", "clip_name2", "clip_name3"), "text_encoders"),
           "QuadrupleCLIPLoader": dict.fromkeys(("clip_name1", "clip_name2", "clip_name3", "clip_name4"), "text_encoders"),
           "DiffControlNetLoader": {"control_net_name": "controlnet"},
           "LatentUpscaleModelLoader": {"model_name": "latent_upscale_models"},
           "LTXVAudioVAELoader": {"vae_name": "vae"}}
VIRTUAL = {"Note", "MarkdownNote", "Reroute", "PrimitiveNode", "workflow/Note"}
# Fallback for provider nodes whose implementation isn't installed to expose API_NODE.
PROVIDER = re.compile(r"^(?:OpenAI|OpenRouter|Kling|Meshy|Recraft|Tripo|ElevenLabs|Luma|Runway|Gemini|"
                      r"ByteDance|MiniMax|Moonvalley|Ideogram|Vidu|PixVerse|Sora|Pika)(?!.*Loader)", re.I)


def _model_name(value, *, declared=False):
    if not isinstance(value, str):
        return ""
    value = value.replace("\\", "/")
    if ((not declared and not value.lower().endswith(MODEL_EXTENSIONS)) or ":" in value or
            any(part in ("", ".", "..") for part in value.split("/"))):
        return ""
    return value


def _subgraph_bindings(instance, definition, inherited):
    """Map published model widgets to the internal link IDs they feed."""
    ports = definition.get("inputs") or []
    values = instance.get("widgets_values_named") or {}
    if not values:
        positional = instance.get("widgets_values") or []
        widget_ports = [p for p in ports if p.get("type") in ("COMBO", "STRING", "FLOAT", "INT", "BOOLEAN")]
        if len(widget_ports) == len(positional):
            values = {p["name"]: v for p, v in zip(widget_ports, positional)}
    values = {**values, **inherited}
    return {link: value for p in ports if (value := _model_name(values.get(p["name"])))
            for link in p.get("linkIds", [])}


def _models(node, overrides):
    props = node.get("properties") or {}
    declared = {}
    for m in props.get("models") or ():
        if not isinstance(m, dict):
            continue
        folder, value = m.get("directory"), _model_name(m.get("name"), declared=True)
        if isinstance(folder, str) and re.fullmatch(r"[\w-]+", folder) and value:
            url = str(m.get("url") or "")
            declared[(folder, value)] = url if host_of(url) else declared.get((folder, value), "")
    widgets = node.get("widgets_values_named") or node.get("widgets_values") or []
    linked = {i.get("name") for i in node.get("inputs") or [] if i.get("link") is not None}
    kind = node["type"]
    for index, (widget, folder) in enumerate(LOADERS.get(kind, {}).items(), start=int(kind == "CheckpointLoader")):
        default = widgets.get(widget) if isinstance(widgets, dict) else widgets[index] if index < len(widgets) else None
        if widget in overrides:
            value = overrides[widget]
            if (old := _model_name(default)) and old != value:
                url = declared.pop((folder, old), "")
                if PurePosixPath(old).name == PurePosixPath(value).name:
                    if url:
                        declared.setdefault((folder, value), url)
                else:
                    declared.pop((folder, PurePosixPath(old).name), None)
        elif widget in linked:
            continue
        else:
            value = _model_name(default)
        if value:
            # Metadata often names the basename of the selected subfolder/widget value.
            alias = folder, PurePosixPath(value).name
            url = declared.pop(alias, "") if alias != (folder, value) else ""
            declared.setdefault((folder, value), url)
    return declared


@dataclass
class Requirements:
    nodes: frozenset
    models: dict
    paid_hint: bool


def inspect(graph):
    if not isinstance(graph, dict) or not isinstance(graph.get("nodes"), list):
        raise ValueError("Invalid template workflow.")
    definitions = {s["id"]: s for s in (graph.get("definitions") or {}).get("subgraphs", [])}
    types, models, visited = set(), {}, set()
    paid_hint = False
    pending = [(graph, {})]
    while pending:
        current, bindings = pending.pop()
        for n in current.get("nodes", []):
            values = n.get("widgets_values") or []
            if n["type"] == "PrimitiveNode" and n.get("mode") not in (2, 4) and isinstance(values, list) and values:
                if value := _model_name(values[0]):
                    for output in n.get("outputs") or []:
                        bindings.update(dict.fromkeys(output.get("links") or [], value))
        for n in current.get("nodes", []):
            kind = n["type"]
            if n.get("mode") in (2, 4) or kind in VIRTUAL:
                continue
            overrides = {port["name"]: bindings[port["link"]] for port in n.get("inputs") or []
                         if port.get("link") in bindings}
            if kind in definitions:
                inner = _subgraph_bindings(n, definitions[kind], overrides)
                key = (kind, frozenset(inner.items()))
                if key not in visited:
                    pending.append((definitions[kind], inner))
                    visited.add(key)
                continue
            types.add(kind)
            props = n.get("properties") or {}
            paid_hint |= bool(props.get("api_node") or n.get("api_node"))
            for key, url in _models(n, overrides).items():
                models[key] = url or models.get(key, "")
    return Requirements(frozenset(types), models, paid_hint)


class Environment:
    """One request's inventory. ComfyUI owns the recursive directory-mtime cache."""
    def __init__(self):
        self.registry = getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", {})
        self.files = {}
        self.api_flags = {}

    def filenames(self, folder):
        if folder not in self.files:
            try:
                values = folder_paths.get_filename_list(folder)
            except (KeyError, OSError):
                values = ()
            self.files[folder] = {os.path.normcase(v.replace("\\", "/")) for v in values}
        return self.files[folder]

    def paid(self, kind):
        if kind not in self.api_flags:
            cls = self.registry.get(kind)
            try:
                flag = getattr(cls, "API_NODE", False)
            except Exception:  # a broken optional node cannot supply its schema
                flag = False
            self.api_flags[kind] = bool(flag or cls is None and (PROVIDER.match(kind) or kind.endswith("Api")))
        return self.api_flags[kind]

    def report(self, req, paid):
        paid = paid or req.paid_hint or any(self.paid(kind) for kind in req.nodes)
        missing_nodes = sorted(req.nodes - self.registry.keys())
        missing_models = [{"filename": value, "directory": folder, "url": url or None}
                          for (folder, value), url in req.models.items()
                          if os.path.normcase(value) not in self.filenames(folder)]
        status = "paid_api" if paid else "missing_nodes" if missing_nodes else "missing_models" if missing_models else "ready"
        return {"status": status, "missing_models": missing_models, "missing_nodes": missing_nodes}
