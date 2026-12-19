"""Where a model loads, for the AI: search_models and get_model (mcp_tools.py finds the files)
say which node types list each file among their choices (ComfyUI's /object_info, kept a little
while by mcp_canvas_edit.py), and, when a file's header says it is another kind than the folder
it is in (model_placement.py, the models page's Tidy view), where it belongs and that nothing
loads it where it is. So the AI picks the right node at once, or has the model moved, instead of
searching ComfyUI itself. move_model moves one model with its covers and notes as Tidy does,
behind the "files" gate (the user says yes first unless they let it go ahead)."""

import logging
import os
from pathlib import Path
import subprocess
import threading

import folder_paths

from . import media_veils, model_history, notebooks, mcp_canvas_edit, mcp_fit, mcp_tools, model_advice, model_guide, model_placement
from .evolution_engine import invoke, native_or
from .mcp_actions import _action
from .mcp_tools import _LIMIT, _QUERY, ToolError
from .model_constants import MODEL_EXTENSIONS
from .model_import import Refused, import_types
from .path_utils import resolve_within

MAX_LOADERS = 6
SEARCH_WORDS = 4  # trigger words a found model shows; get_model has them all

_lock = threading.Lock()
_index = {"of": None, "inputs": [], "by_choice": {}}


def _plain(name):
    return str(name).replace("\\", "/")


def _choices(conf):
    if not isinstance(conf, list) or not conf:
        return None
    if isinstance(conf[0], list):
        return conf[0]
    options = conf[1] if len(conf) > 1 and isinstance(conf[1], dict) else {}
    return options.get("options") if conf[0] == "COMBO" and isinstance(options.get("options"), list) else None


def _built(info):
    """The drop-downs of model files in node definitions `info`: [(node type, choices)] and choice -> their places."""
    with _lock:
        if _index["of"] is info:
            return _index
        inputs, by_choice = [], {}
        for node_type, item in info.items():
            for section in ("required", "optional"):
                for conf in ((item.get("input") or {}).get(section) or {}).values():
                    listed = [_plain(choice) for choice in _choices(conf) or [] if isinstance(choice, str)]
                    if not any(choice.lower().endswith(MODEL_EXTENSIONS) for choice in listed):
                        continue
                    for choice in listed:
                        by_choice.setdefault(choice, []).append(len(inputs))
                    inputs.append((node_type, frozenset(listed)))
        _index.update(of=info, inputs=inputs, by_choice=by_choice)
        return _index


def _folder(folder_type):
    return frozenset(_plain(name) for name in folder_paths.get_filename_list(folder_type))


def _readers(ctx, folder_type, rel=None):
    """Node types with a drop-down of the whole folder `folder_type` (one that lists `rel`, when given)."""
    index = _built(mcp_canvas_edit.object_info(ctx))
    folder = _folder(folder_type)
    if not folder:
        return []
    places = index["by_choice"].get(_plain(rel), []) if rel else range(len(index["inputs"]))
    found = []
    for at in places:
        node_type, choices = index["inputs"][at]
        if folder <= choices and node_type not in found:
            found.append(node_type)
    return found[:MAX_LOADERS]


def _about(ctx, model, location=None):
    """`model` (from mcp_tools) with what loads it: loaded_by, or belongs_in and placement when it is misfiled."""
    folder_type, root, base_dir, path = location or mcp_tools._resolve_model(model["model_id"])
    rel = os.path.relpath(path, base_dir).replace(os.sep, "/")
    home = model_placement.belongs(model_placement.one(folder_type, root, rel, path))
    if not home or home["works"]:
        model["loaded_by"] = _readers(ctx, folder_type, rel)
        return model
    kind, to = home["kind"], home["to"]
    readers = _readers(ctx, kind)
    words = (f"Its header says it is a {kind} file, but it is in {folder_type}: the nodes listing it there cannot load it"
             + (f"; {', '.join(readers)} load {kind} files." if readers else "."))
    there = os.path.join(folder_paths.get_folder_paths(kind)[to["root"]], *to["rel"].split("/"))
    if os.path.isfile(there):
        words += (f" A file of the same name is already in {kind} (model_id {kind}:{to['root']}:{to['rel']}): use that one. "
                  "If it is the same file, this copy is extra; the user can recycle it in Anomalous's models page (Tidy).")
    else:
        words += f" move_model with to_type {kind} moves it there (the user confirms first)."
    model.update(belongs_in=kind, placement=words)
    return model


def _compact(found):
    """search_models' answer small enough to be read (mcp_fit.BUDGET): what a model_id says already
    (file, folder) left out, loaded_by once for a type when its models share it, a few trigger
    words, and as many models as fit, the rest by name (more_names), so one answer shows all there is
    and the AI need not search again to see the rest."""
    models, kinds = found["models"], {}
    for model in models:
        kinds.setdefault(model["type"], []).append(model)
    shared = {kind: group[0]["loaded_by"] for kind, group in kinds.items()
              if all("loaded_by" in model and model["loaded_by"] == group[0]["loaded_by"] for model in group)}
    for model in models:
        for key in ("file", "folder"):
            model.pop(key, None)
        if model["type"] in shared:
            model.pop("loaded_by")
        words = model.get("trigger_words") or []
        if not words:
            model.pop("trigger_words", None)
        elif len(words) > SEARCH_WORDS:
            model.update(trigger_words=words[:SEARCH_WORDS], more_trigger_words=len(words) - SEARCH_WORDS)
    answer = {"total_matches": found["total_matches"], **({"loaded_by": shared} if shared else {}), "models": models}
    if models:
        answer["evidence"] = ("Use these catalog rows to answer type, base and local-note questions directly. "
                              "Loader menus are recorded; successful loading was not tested.")
    everything = list(models)
    while mcp_fit.size(answer) > mcp_fit.BUDGET and len(models) > 1:
        models.pop()
        answer["more_names"] = [str(model.get("name") or model["model_id"])[:mcp_fit.NAME] for model in everything[len(models):]]
        answer["left_out"] = (f"{len(answer['more_names'])} more, named in more_names to keep this answer readable: "
                              "get_model or a query with the name gives one in full")
    return answer


def search_models(ctx, query="", type="", base_model="", source="", limit=20):
    found = mcp_tools.search_models(query, type, base_model, source, limit)
    for model in found["models"]:
        _about(ctx, model)
        if model["type"] == "loras":  # its author's weight and its header's words: picking one needs no get_model each
            path = mcp_tools._resolve_model(model["model_id"])[3]
            meta = mcp_tools.get_metadata(path) or {}
            weight = model_advice.author_examples(path, "loras", meta.get("hash", "")).get("lora_weight")
            if weight:
                model["author_weight"] = weight
            if not model.get("trigger_words") and meta.get("headerWords"):
                model["header_words"] = meta["headerWords"][:SEARCH_WORDS]
    return _compact(found)


def _filter_hidden_outputs(recent):
    """Drop output pictures the user hid in media_veils from get_model(recent_outputs=true)."""
    if not isinstance(recent, dict) or not isinstance(recent.get("images"), list):
        return recent
    veils = media_veils.state()
    if not veils.get("items") and not veils.get("galleryTags"):
        return recent
    output_dir = folder_paths.get_output_directory()
    kept, removed = [], 0
    for rel in recent["images"]:
        if not isinstance(rel, str):
            continue
        try:
            full = resolve_within(output_dir, rel.replace("\\", "/").strip("/"))
        except ValueError:
            removed += 1
            continue
        if os.path.isfile(full) and media_veils.hidden_output(rel, full):
            removed += 1
            continue
        kept.append(rel)
    out = {**recent, "images": kept}
    if removed and isinstance(out.get("total"), int):
        out["total"] = max(len(kept), out["total"] - removed)
    return out


def get_model(ctx, model_id, include_cover=False, recent_outputs=False, related_combos=False):
    if not isinstance(recent_outputs, bool) or not isinstance(related_combos, bool):
        raise ToolError("recent_outputs and related_combos take JSON true or false.")
    location = mcp_tools._resolve_model(model_id)
    folder_type, index, base, path = location
    meta = mcp_tools.get_metadata(path)
    detail, extra = mcp_tools._model_detail(location, meta, include_cover)
    examples = model_advice.author_examples(path, folder_type, detail.get("sha256", ""))
    if examples:
        detail["author_examples"] = examples
    # A LoRA's word pack and recommended strength, set by the user in the model editor.
    detail.update((key, meta[field]) for key, field in (("user_prompt_words", "prompt_words"), ("user_weight", "prompt_weight"))
                  if meta.get(field) not in (None, ""))
    if len(meta.get("prompt_packs") or []) > 1:  # more sets of the user's words; the first is the one above
        detail["user_word_packs"] = meta["prompt_packs"]
    guessed = model_guide.words(path, folder_type, meta)
    if guessed:
        detail["header_words"] = guessed
    use = model_guide.usage(folder_type, detail.get("base_model") or meta.get("base_guess") or "")
    if use:
        detail["usage"] = use
    if not recent_outputs and not related_combos:
        detail["also_available"] = "get_model: recent_outputs=true or related_combos=true"
    rel = os.path.relpath(path, base).replace(os.sep, "/")
    if recent_outputs and related_combos:
        def combined():
            output = Path(folder_paths.get_output_directory()).resolve()
            combos = Path(notebooks.get_notebooks_dir()).resolve()
            return invoke({"op": "model_relations",
                           "outputs": model_history.history_query(output, os.path.basename(path), 0, 3, False, ""),
                           "combos": notebooks.model_combo_query(combos, folder_type, rel, index)})
        relations = native_or(combined, lambda: None, op="model_relations")
        if relations is not None:
            detail.update(relations)
            if "recent_outputs" in detail:
                detail["recent_outputs"] = _filter_hidden_outputs(detail["recent_outputs"])
            return _about(ctx, detail, location), extra
    if recent_outputs:
        try:
            page = model_history.history_page(os.path.basename(path), 0, 3, False, "")
        except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
            logging.getLogger(__name__).warning("Model output history unavailable: %s", error)
            detail["recent_outputs"] = {"error": "Index unavailable. Use search_images with the model filename."}
        else:
            detail["recent_outputs"] = _filter_hidden_outputs({"total": page["total"], "images": [
                "/".join(filter(None, (row["subfolder"], row["filename"]))) for row in page["images"]
            ]})
            if page["skipped"]:
                detail["recent_outputs"]["unreadable_pngs"] = page["skipped"]
    if related_combos:
        try:
            page = notebooks._model_combos(folder_type, rel, index, 0, "")
        except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
            logging.getLogger(__name__).warning("Model combo index unavailable: %s", error)
            detail["related_combos"] = {"error": "Index unavailable. Use list_combos with the model filename."}
        else:
            detail["related_combos"] = {"total": page["total"], "combos": [
                {"name": row["name"], "root_recorded": row["root"] is not None, "lora_layers": row["layers"]}
                for row in page["matches"][:3]
            ]}
            if page["skipped"]:
                detail["related_combos"]["unreadable_combos"] = page["skipped"]
    return _about(ctx, detail, location), extra


def move_model(ctx, model_id, to_type):
    folder_type, root, base_dir, path = mcp_tools._resolve_model(model_id)
    rel = os.path.relpath(path, base_dir).replace(os.sep, "/")
    item = model_placement.one(folder_type, root, rel, path)
    home = model_placement.belongs(item)
    to_type = str(to_type or "")
    if to_type == folder_type:
        raise ToolError(f"It is in {to_type} already.")
    if to_type not in import_types():
        raise ToolError(f"to_type is one of {', '.join(import_types())}.")
    to = home["to"] if home and home["kind"] == to_type else model_placement.home_for(item, to_type)
    if not to:
        raise ToolError(f"This ComfyUI has no {to_type} folder.")
    if os.path.exists(os.path.join(folder_paths.get_folder_paths(to_type)[to["root"]], *to["rel"].split("/"))):
        raise ToolError(f"A file of the same name is already in {to_type} (model_id {to_type}:{to['root']}:{to['rel']}); "
                        "nothing was moved. Use that one; the user can recycle an extra copy in Anomalous's models page (Tidy).")
    try:
        moved = model_placement.move({"type": folder_type, "root": root, "rel": rel,
                                      "to_type": to_type, "to_root": to["root"], "to_rel": to["rel"]})
    except Refused as error:
        raise ToolError(f"Not moved ({error.code}).")
    except ValueError as error:
        raise ToolError(str(error))
    mcp_canvas_edit.forget_object_info()
    answer = {"moved": {"from": f"{folder_type}/{rel}", "to": f"{moved['type']}/{moved['rel']}"},
              "model_id": f"{moved['type']}:{moved['root']}:{moved['rel']}",
              "loaded_by": _readers(ctx, moved["type"], moved["rel"])}
    if moved["left"]:
        answer["left_behind"] = moved["left"]  # covers or notes that could not go along
    return answer


MODEL_TOOLS = dict([
    _action("search_models", "Search models",
            "Find or choose by name, type, base and note. Answer from matching rows. loaded_by means listed, load untested; "
            "belongs_in flags a misplaced file.",
            search_models, {
                "query": _QUERY,
                "type": {"type": "string", "description": "A models folder: checkpoints, loras, vae…"},
                "base_model": {"type": "string", "description": "e.g. SDXL, Pony, Flux."},
                "source": {"type": "string", "enum": ["civitai", "model_page", "inferred_from_file", "not_scanned"],
                           "description": "Where the model's information came from."},
                "limit": _LIMIT}, read_only=True),
    _action("get_model", "Model details, outputs and combos",
            "For details absent from search: version, usage, full triggers, author examples or cover. Only for history, "
            "recent_outputs=true counts and lists latest 3 PNGs by filename (copies share hits); related_combos=true finds combos by path.",
            get_model, {"model_id": {"type": "string", "description": "From search_models."},
                        "related_combos": {"type": "boolean", "default": False},
                        "recent_outputs": {"type": "boolean", "default": False},
                        "include_cover": {"type": "boolean", "default": False}}, ["model_id"], read_only=True),
    _action("move_model", "Move a model to its folder",
            "Move a misfiled model with covers and notes to belongs_in from search_models. Never overwrites. "
            "Returns the new model_id and compatible loaders (loaded_by).",
            move_model, {"model_id": {"type": "string", "description": "From search_models."},
                         "to_type": {"type": "string", "description": "Use belongs_in from search_models."}},
            ["model_id", "to_type"], destructive=True),
])
