import asyncio
import hashlib
import json
import logging
import os
import re
import subprocess
from itertools import count
from pathlib import Path
import threading

from aiohttp import web
from .node_context import combo_node_contexts, compatible_node_types, extract_named_values
import folder_paths
from . import card_pictures, sandbox
from .store_changes import StoreChanges
from .mcp_combo_view import ComboIndex
from .engine_combo_lookup import fixed_model_refs, model_combos
from .evolution_engine import index_db, invoke, native_or
from .recipe_output import OutputSelectionChanged, apply_combo_selections
from .recipe_schema import _normalise_source_image
from .trash import move_to_trash
from .utils import atomic_write_json, require_filename, resolve_within


MAX_NOTEBOOK_BYTES = 2 * 1024 * 1024
LEGACY_NOTEBOOKS_DIR = os.path.join(os.path.dirname(__file__), "notebooks")
_notebooks_lock = threading.RLock()
_cache_dir = None
_search_index = None
_search_watch = StoreChanges()
_fast_search = False
_cache = {}
_CACHE_BYTES = 64 * 1024 * 1024


def forget_notebooks():
    global _cache_dir, _search_index
    with _notebooks_lock:
        _search_index = None
        _search_watch.close()
        _cache.clear()
        _cache_dir = None


def _read_notebook(path):
    if os.path.getsize(path) > MAX_NOTEBOOK_BYTES:
        raise ValueError("Notebook is too large")
    with open(path, encoding="utf-8") as source:
        data = json.load(source)
    if not isinstance(data, dict):
        raise ValueError("Invalid notebook")
    return data


def _migrate_notebooks(directory):
    marker = resolve_within(directory, ".legacy_imported.json")
    if os.path.exists(marker):
        return
    skipped = []
    if os.path.isdir(LEGACY_NOTEBOOKS_DIR):
        for filename in sorted(os.listdir(LEGACY_NOTEBOOKS_DIR)):
            if not filename.endswith(".json") or filename.startswith("."):
                continue
            try:
                source = resolve_within(LEGACY_NOTEBOOKS_DIR, require_filename(filename))
                data = _read_notebook(source)
            except (OSError, ValueError):
                skipped.append(filename)
                logging.warning("Anomalous: could not migrate notebook %s; original preserved", filename)
                continue
            target = resolve_within(directory, filename)
            if os.path.exists(target):
                try:
                    if _read_notebook(target) == data:
                        continue
                except (OSError, ValueError):
                    pass
                digest = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()[:12]
                recovered = f"{os.path.splitext(filename)[0][:100]}_legacy_{digest}.json"
                target = resolve_within(directory, recovered)
                if os.path.exists(target):
                    if _read_notebook(target) != data:
                        raise ValueError("Conflicting migrated notebook")
                    continue
            atomic_write_json(target, data, MAX_NOTEBOOK_BYTES)
    forget_notebooks()
    atomic_write_json(marker, {"version": 1, "skipped": skipped})


def get_notebooks_dir():
    user_dir = sandbox.home(folder_paths.get_user_directory())
    directory = os.path.join(user_dir, "workflows", "anomalous_notebooks")
    os.makedirs(directory, exist_ok=True)
    with _notebooks_lock:
        _migrate_notebooks(directory)
    return directory


def _list_entry(path, filename):
    try:
        data = _read_notebook(path)
        image = data.get("source_image")
        if image is not None and not isinstance(image, dict):
            raise ValueError("Invalid combo source image")
    except ValueError as error:
        # Malformed JSON is stable until the file changes. OS errors are retried on the next scan.
        return str(error)
    return {"filename": filename, "name": data.get("name", filename[:-5]), "data": data}


def cached_notebooks(directory, files):
    """Reuse a complete set of checked notebook cards, in their public list order."""
    with _notebooks_lock:
        if directory != _cache_dir:
            return None
        notes = []
        for filename in sorted(files):
            cached = _cache.get(filename)
            if cached is None or cached[0] != (os.path.join(directory, filename), *files[filename]) or isinstance(cached[1], str):
                return None
            notes.append(cached[1])
        return notes


def _list_notebooks(warnings=None):
    global _cache_dir
    with _notebooks_lock:
        directory = os.path.realpath(get_notebooks_dir())
        if directory != _cache_dir:
            _cache.clear()
            _cache_dir = directory
        notebooks = []
        with os.scandir(directory) as found:
            entries = sorted((entry for entry in found if entry.name.endswith(".json") and not entry.name.startswith(".")),
                             key=lambda entry: entry.name)
        fresh = {}
        retained = 0
        for entry in entries:
            filename = entry.name
            try:
                # A file listed in the folder is in it; only a link is resolved (where it points must stay inside).
                path = resolve_within(directory, filename) if entry.is_symlink() else entry.path
                stat = entry.stat()
                signature = (path, stat.st_mtime_ns, stat.st_size, stat.st_ctime_ns)
                cached = _cache.get(filename)
                if cached is None or cached[0] != signature:
                    cached = (signature, _list_entry(path, filename))
                record = cached[1]
                cost = 512 if isinstance(record, str) else max(512, stat.st_size)
                if retained + cost <= _CACHE_BYTES:
                    fresh[filename] = cached
                    retained += cost
                if isinstance(record, str):
                    raise ValueError(record)
                notebooks.append(record)
            except (OSError, ValueError) as error:
                logging.getLogger(__name__).warning("Skipping unreadable combo %s: %s", filename, error)
                if warnings is not None:
                    skipped = warnings.setdefault("skipped_combos", {"count": 0, "first_file": filename})
                    skipped["count"] += 1
        _cache.clear()
        _cache.update(fresh)
        return notebooks


def search_notebooks(query, terms, exact):
    global _search_index, _fast_search
    with _notebooks_lock:
        directory = os.path.realpath(get_notebooks_dir())
        if _search_watch.unchanged((directory,)) and _search_index is not None and _fast_search:
            return _search_index.select(query, terms, exact)
        _fast_search = False
        if _search_watch.signalled and _search_index is not None:
            # A changed directory may contain an equal-length rewrite with its mtime restored.
            _cache.clear()
        warnings = {}
        notes = _list_notebooks(warnings)
        # File validation preserves object identity for unchanged cards, including on external edits.
        if (_search_index is None or len(_search_index.notes) != len(notes)
                or any(a is not b for a, b in zip(notes, _search_index.notes))):
            index = ComboIndex(notes)
            _search_index = index if len(notes) <= len(_cache) else None
        else:
            index = _search_index
        _fast_search = (_search_index is not None and not warnings and len(notes) == len(_cache)
                        and _search_watch.regular_files(os.path.join(directory, file) for file in _cache))
        return index.select(query, terms, exact)


def combo_for_image(source):
    with _notebooks_lock:
        root = Path(get_notebooks_dir()).resolve()
        return native_or(
            lambda: invoke({"op": "recipe_source", "kind": "combo", "root": str(root),
                            "db": index_db("combo-sources-v1", root), "filename": source["filename"],
                            "subfolder": source["subfolder"]})["recipe"],
            lambda: _python_combo_for_image(source),
        )


def _python_combo_for_image(source):
    for note in _list_notebooks():
        image = note["data"].get("source_image") or {}
        if (image.get("filename"), image.get("subfolder", "")) == (source["filename"], source["subfolder"]):
            filename, name = note["filename"], note["name"]
            return {"filename": filename, "name": name if isinstance(name, str) else Path(filename).stem}
    return None


def _get_note(filename):
    data = _read_notebook(resolve_within(get_notebooks_dir(), filename))
    return {"filename": filename, "name": data.get("name", filename[:-5]), "data": data}


def _note_filename(value):
    filename = require_filename(value)
    if filename.startswith(".") or not filename.endswith(".json"):
        raise ValueError("Invalid notebook filename")
    return filename


# What a combo is a card of, as the user filed it (web/modules/combo_cards.js); one never filed says nothing.
PARTS = ("character", "style", "scene")  # those of the Characters page; `other` was taken off it again
ABOUTS = (*PARTS, "other")
NOTE_SHOWN = 160
_POSE_PICTURE = ("amb_pose_", "amb_depth_")  # what the control library rendered into the input folder (pose_render.py)


def _pose_picture(structure):
    """The control library's skeleton or depth map a structure loads, or ""."""
    for node in structure.get("nodes") or []:
        if not isinstance(node, dict):
            continue
        for pair in node.get("widgets") or []:
            if (isinstance(pair, list) and len(pair) == 2 and pair[0] == "image" and isinstance(pair[1], str)
                    and pair[1].replace("\\", "/").rsplit("/", 1)[-1].startswith(_POSE_PICTURE)):
                return pair[1]
    return ""


def _card(note):
    data = note["data"]
    structure = data.get("structure")
    info = {key: data[key] for key in ("kind", "timestamp", "tags", "source_image", "cover_pic", "cover_image", "cover_data") if data.get(key)}
    info.update({kind: len(items) for kind in card_pictures.ITEMS if (items := card_pictures.items_of(data, kind))})
    info["about"] = data["about"] if data.get("about") in ABOUTS else ""
    if isinstance(data.get("note"), str) and data["note"].strip():
        info["note"] = data["note"].strip().splitlines()[0][:NOTE_SHOWN]
    def model_label(model):
        if not isinstance(model, dict):
            return str(model or "")
        return (model.get("metadata") or {}).get("custom_name") or model.get("filename") or ""

    if data.get("kind") == "nodes" and isinstance(structure, dict):
        values = data.get("values") or {}
        slots = [s for s in structure.get("slots") or [] if isinstance(s, dict)]
        chosen = [(s, values[s["id"]]) for s in slots if s.get("kind") == "model"
                  and isinstance(values.get(s.get("id")), str) and values[s["id"]].strip().lower() not in ("", "none")]
        models = [path for _, path in chosen]
        refs = [(s.get("folder") or "", path) for s, path in chosen] + fixed_model_refs(data, structure)
        main = next((path for folder, path in refs if folder in ("checkpoints", "unet", "diffusion_models")), "")
        covers = data.get("covers") or {}
        main_cover = next((covers.get(s["id"]) for s, path in chosen if path == main and covers.get(s["id"])), "")
        info.update(model_refs=refs, main_path=main, lora_count=sum(folder == "loras" for folder, _ in refs),
                    node_count=len(structure.get("nodes") or []))
        nodes = {}
        if not models:
            for node in structure.get("nodes") or []:
                if isinstance(node, dict):
                    name = node.get("title") or node.get("name") or node.get("type")
                    if isinstance(name, str):
                        nodes[name] = nodes.get(name, 0) + 1
        info["pose_image"] = _pose_picture(structure)
        info.update(models=models[:3], more_models=len(models) > 3, nodes=list(nodes.items()),
                    open_inputs=len(structure.get("open") or []),
                    cover=main_cover or next((v for v in covers.values() if v), ""),
                    prompt=next((v.strip()[:192] for s in slots if s.get("kind") == "text"
                                 and isinstance(v := values.get(s.get("id")), str) and v.strip()), ""))
    else:
        model = data.get("mainModel")
        def ref(item, folder):
            if not isinstance(item, dict):
                return (folder, str(item or ""))
            path = "/".join(part for part in (str(item.get("subfolder") or "").strip("/\\"), item.get("filename")) if part)
            return (item.get("type") or folder, path)
        main = ref(model, "")
        refs = [main, *(ref(item, "loras") for item in data.get("loras") or [])]
        metadata = (model.get("metadata") or {}) if isinstance(model, dict) else {}
        info.update(main_path=main[1], model_refs=[pair for pair in refs if pair[1]],
                    main_meta={k: metadata[k] for k in ("name", "custom_name", "version_name") if metadata.get(k)})
        info.update(model=model_label(model), cover=model.get("preview_url", "") if isinstance(model, dict) else "",
                    lora_count=len(data.get("loras") or []), prompt=str(data.get("promptEn") or ""))
    return {"filename": note["filename"], "name": note["name"], "card": info}


def _list_response(summary):
    warnings = {}
    notes = _list_notebooks(warnings)
    if summary:
        cards = []
        for note in notes:
            try:
                cards.append(_card(note))
            except (TypeError, AttributeError, ValueError, KeyError) as error:
                file = note["filename"]
                logging.getLogger(__name__).warning("Invalid combo card %s: %s", file, error)
                warnings.setdefault("skipped_combos", {"count": 0, "first_file": file})["count"] += 1
        notes = cards
    return web.json_response({"notebooks": notes, **warnings})


async def api_get_notebooks(request):
    try:
        if "filename" in request.query:
            filename = _note_filename(request.query["filename"])
            return web.json_response({"notebook": await asyncio.to_thread(_get_note, filename)})
        # Files that could not be read are counted for the Combos page ({count, first_file} as skipped_combos).
        return await asyncio.to_thread(_list_response, request.query.get("summary") == "1")
    except FileNotFoundError:
        return web.json_response({"message": "Notebook not found"}, status=404)
    except ValueError:
        return web.json_response({"message": "Invalid notebook"}, status=400)
    except OSError:
        return web.json_response({"status": "error", "message": "Could not load notebooks"}, status=500)


_model_combo_gate = asyncio.Lock()


def model_combo_query(root, folder, rel, index):
    return {"db": index_db("combo-models-v2", root), "root": str(root), "folder": folder, "rel": rel, "index": index}


def _model_combos(folder, rel, index, offset, search):
    root = Path(get_notebooks_dir()).resolve()
    return native_or(
        lambda: invoke({"op": "model_combos", **model_combo_query(root, folder, rel, index), "offset": offset, "filter": search}),
        lambda: model_combos(root, _read_notebook, folder, rel, index, offset, search),
    )


async def api_model_combos(request):
    try:
        folder = request.query["type"]
        rel = request.query["rel"].replace("\\", "/")
        index = int(request.query["path_idx"])
        offset = int(request.query.get("offset", 0))
        search = request.query.get("filter", "").strip()
        if len(search.encode()) > 512 or "\x00" in search:
            raise ValueError
        if (not folder or len(folder) > 128 or not 0 <= index <= 65535 or not 0 <= offset <= 2**31 - 1
                or len(rel.encode()) > 4096 or any(part in ("", ".", "..") for part in rel.split("/"))):
            raise ValueError
    except (KeyError, ValueError):
        return web.json_response({"message": "Invalid model location or offset"}, status=400)
    try:
        async with _model_combo_gate:
            page = await asyncio.to_thread(_model_combos, folder, rel, index, offset, search)
    except (RuntimeError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        logging.warning("Anomalous: model combo lookup failed: %s", error)
        return web.json_response({"message": "Model combo lookup failed"}, status=503)
    return web.json_response(page, headers={"Cache-Control": "no-store"})


def _combo_nodes(data, node_type, compat=False):
    """The nodes of type `node_type` in combo `data`: [{title, role, values: {box name: value}}]. A combo with a
    structure keeps every box by its name and what its slots hold now; a plain one has only its prompt."""
    types = compatible_node_types(node_type) if compat else (node_type,)
    if data.get("kind") != "nodes":
        prompt = str(data.get("promptEn") or "").strip()
        if node_type != "CLIPTextEncode" or not prompt:
            return []
        return [{"title": "", "role": "positive", "values": {"text": prompt}, "context": combo_node_contexts(data)["prompt"]}]
    structure = data.get("structure") or {}
    held = data.get("values") or {}
    matched = [n for n in structure.get("nodes") or [] if isinstance(n, dict) and n.get("type") in types]
    if not matched:
        return []
    contexts = combo_node_contexts(data)
    found = []
    for node in matched:
        values = dict(pair for pair in node.get("widgets") or [] if len(pair) == 2)
        role = ""
        for slot in structure.get("slots") or []:
            if slot.get("node") == node.get("key") and slot.get("widget") in values and slot.get("id") in held:
                values[slot["widget"]] = held[slot["id"]]
                role = slot.get("role") or role
        entry = {"title": node.get("title") or "", "role": role, "values": values,
                 "context": contexts.get(str(node.get("key")), {})}
        if node["type"] != node_type:
            entry.update(source_type=node["type"], named_values=extract_named_values(node["type"], values))
        found.append(entry)
    return found


def _combos_of_type(node_type, compat=False):
    directory = get_notebooks_dir()
    found = []
    for note in _list_notebooks():
        nodes = _combo_nodes(note["data"], node_type, compat)
        if nodes:
            found.append({"name": note["name"], "filename": note["filename"], "image": note["data"].get("cover_image") or note["data"].get("source_image"), "nodes": nodes,
                          "timestamp": os.path.getmtime(resolve_within(directory, note["filename"]))})
    return found


async def api_get_notebooks_by_node_type(request):
    """GET /anomalous/notebooks/by_node_type?type=: the combos holding that node type, for Current node's list."""
    node_type = request.query.get("type", "")
    if not node_type.strip() or len(node_type) > 200:
        return web.json_response({"status": "error", "message": "Invalid node type"}, status=400)
    return web.json_response({"combos": await asyncio.to_thread(_combos_of_type, node_type, request.query.get("compat") == "1")})


def _forget_entry(filename):
    global _search_index
    _search_index = None
    _cache.pop(filename, None)


def _before(directory, path):
    """The card in `path` as it is now, for _let_go; {} when no card here has pictures, or it is a new one or cannot be read."""
    try:
        return _read_notebook(path) if os.path.isdir(os.path.join(directory, card_pictures.FOLDER)) else {}
    except (OSError, ValueError):
        return {}


def _let_go(directory, had, has=None):
    """Of the pictures a card `had`, those neither it (`has`) nor another card has any more go to the Recycle Bin."""
    gone = card_pictures.names_in(had) - card_pictures.names_in(has or {})
    if gone:
        card_pictures.drop(directory, gone.difference(*(card_pictures.names_in(note["data"]) for note in _list_notebooks())))


def _save_notebook(filename, data):
    with _notebooks_lock:
        directory = get_notebooks_dir()
        path = resolve_within(directory, filename)
        had = _before(directory, path)
        atomic_write_json(path, data, MAX_NOTEBOOK_BYTES)
        _forget_entry(filename)
        _let_go(directory, had, data)


def _new_combo(data, name):
    """Writes `data` as a combo of its own, under a name none has yet."""
    stem = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", name).strip(" .") or "Combo"
    if re.fullmatch(r"(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\..*)?", stem, re.I):
        stem = "_" + stem
    with _notebooks_lock:
        directory = get_notebooks_dir()
        for n in count(1):
            title = stem if n == 1 else f"{stem} {n}"
            filename = title + ".json"
            try:
                atomic_write_json(os.path.join(directory, filename), {**data, "name": title},
                                  MAX_NOTEBOOK_BYTES, create_only=True)
            except FileExistsError:
                continue
            _forget_entry(filename)
            return {"name": title, "filename": filename, "existed": False}


def _keep_combo(data, name, selections=()):
    source = _normalise_source_image(data.get("source_image"))
    if not source:
        raise ValueError("Missing source image")
    with _notebooks_lock:
        existing = combo_for_image(source)
        if existing:
            return {**existing, "existed": True}
        if selections:
            apply_combo_selections(data, source, selections)
        return _new_combo({**data, "source_image": source}, name)


def _change_combo(filename, **changes):
    with _notebooks_lock:
        note = _get_note(filename)
        _save_notebook(filename, {**note["data"], **changes})


def _combo_name(payload):
    name = payload.get("name")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100:
        raise ValueError("Invalid combo name")
    return name.strip()


def _filed(payload):
    """What the pages change on a card without opening it: what it is a card of, its cover (`cover_pic`: the card's own copy of a
    picture, card_pictures.py; `cover_image`: the picture of output it was made from, when it was one)."""
    changes = {}
    if "about" in payload:
        if payload["about"] not in ABOUTS:
            raise ValueError("Invalid combo kind")
        changes["about"] = payload["about"]
    if "cover_pic" in payload:
        if not card_pictures.path_of(get_notebooks_dir(), payload["cover_pic"]):
            raise ValueError("Invalid cover")
        changes.update(cover_pic=payload["cover_pic"], cover_image=_normalise_source_image(payload.get("cover_image")), cover_data="")
    if not changes:
        raise ValueError("Nothing to change")
    return changes


async def api_save_notebook(request):
    try:
        payload = await request.json()
        action = payload.get("action")
        if action == "rename":
            name = _combo_name(payload)
            await asyncio.to_thread(_change_combo, _note_filename(payload.get("filename")), name=name)
            return web.json_response({"status": "success", "name": name})
        if action == "file":
            await asyncio.to_thread(_change_combo, _note_filename(payload.get("filename")), **_filed(payload))
            return web.json_response({"status": "success"})
        if action == "new":
            if not isinstance(payload.get("data"), dict):
                raise ValueError("Invalid notebook")
            result = await asyncio.to_thread(_new_combo, payload["data"], _combo_name(payload))
            return web.json_response({"status": "success", **result})
        if action == "keep":
            selections = payload.get("output_selections", [])
            if not isinstance(selections, list):
                raise ValueError("Invalid selections")
            result = await asyncio.to_thread(_keep_combo, payload.get("data"), _combo_name(payload), selections)
            return web.json_response({"status": "success", **result})
        if action is not None:
            raise ValueError("Unknown notebook action")
        filename = require_filename(payload.get("filename", ""))
        if filename.startswith("."):
            raise ValueError("Invalid notebook filename")
        if not filename.endswith(".json"):
            filename += ".json"
        data = payload.get("data")
        if not isinstance(data, dict):
            raise ValueError("Invalid notebook")
        await asyncio.to_thread(_save_notebook, filename, data)
        return web.json_response({"status": "success"})
    except OutputSelectionChanged:
        return web.json_response({"message": "output_selection_changed"}, status=409)
    except (AttributeError, KeyError, IndexError, TypeError, ValueError):
        return web.json_response({"status": "error", "message": "Invalid notebook"}, status=400)
    except FileNotFoundError:
        return web.json_response({"message": "Notebook not found"}, status=404)
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as error:
        logging.warning("Could not save combo: %s", error)
        return web.json_response({"status": "error", "message": "Could not save notebook"}, status=500)


def _delete_notebook(filename):
    with _notebooks_lock:
        directory = get_notebooks_dir()
        path = resolve_within(directory, filename)
        if not os.path.isfile(path):
            raise FileNotFoundError(path)
        had = _before(directory, path)
        move_to_trash(path)
        _forget_entry(filename)
        _let_go(directory, had)


async def api_delete_notebook(request):
    try:
        payload = await request.json()
        filename = require_filename(payload.get("filename", ""))
        if not filename.endswith(".json") or filename.startswith("."):
            raise ValueError("Invalid notebook filename")
        await asyncio.to_thread(_delete_notebook, filename)
        return web.json_response({"status": "success"})
    except (AttributeError, TypeError, ValueError):
        return web.json_response({"status": "error", "message": "Invalid notebook"}, status=400)
    except FileNotFoundError:
        return web.json_response({"status": "error", "message": "Notebook not found"}, status=404)
    except OSError:
        return web.json_response({"status": "error", "message": "Could not delete notebook"}, status=500)


async def api_card_picture(request):
    """GET /anomalous/card_picture?name=: a picture a card keeps as its own; its name changes with what it shows."""
    path = card_pictures.path_of(get_notebooks_dir(), request.query.get("name"))
    if not path:
        return web.json_response({"message": "Picture not found"}, status=404)
    return web.FileResponse(path, headers={"Cache-Control": "private, max-age=31536000, immutable"})


async def api_keep_card_picture(request):
    """POST /anomalous/card_picture {image: {filename, subfolder}} or {data: data URL} -> {name}."""
    try:
        wanted = await request.json()
        return web.json_response({"name": await asyncio.to_thread(card_pictures.keep, get_notebooks_dir(), wanted if isinstance(wanted, dict) else {})})
    except FileNotFoundError:
        return web.json_response({"message": "Picture not found"}, status=404)
    except ValueError as error:
        return web.json_response({"message": str(error)}, status=400)
