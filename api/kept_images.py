"""What each output image was kept as (GET /anomalous/kept_images), for the gallery's star:
the Workflow Recipe whose source image it is, the combo made from it (a notebook file with
`source_image`), the saved prompt taken from it (a prompt plan material whose source names
the image). Each is {filename, name}, or null when the image was not kept as that."""

import asyncio
import json
import logging
import os
import stat
import subprocess
from pathlib import Path

from aiohttp import web

from . import sandbox
from .store_changes import StoreChanges
from .evolution_engine import index_db, invoke, native_or
from .material_store import _list_materials, _summary_for_path, get_materials_dir
from .path_utils import resolve_within
from .notebooks import _list_entry, _list_notebooks, cached_notebooks, combo_for_image, get_notebooks_dir
from .recipe_store import _list_recipes, get_recipes_dir, recipe_for_image
from .recipe_schema import _normalise_source_image

KINDS = ("recipe", "combo", "prompt")


def _stores(*, full=False):
    materials = Path(get_materials_dir()).resolve()
    stores = {}
    for kind, root in (("recipe", Path(get_recipes_dir()).resolve()),
                       ("combo", Path(get_notebooks_dir()).resolve()), ("prompt", materials)):
        namespace = "combo-list-sources-v1" if full and kind == "combo" else kind + "-sources-v1"
        stores[kind] = {"root": str(root), "db": index_db(namespace, root)}
    return materials, stores


def _indexed_images(sources):
    materials, stores = _stores()
    images = [{"filename": s["filename"], "subfolder": s["subfolder"]} for s in sources]
    if len(images) == 1:
        result = invoke({"op": "kept_image", **stores, **images[0]})
        rows = [result]
    else:
        result = invoke({"op": "kept_page", **stores, "sources": images})
        rows = result["rows"]
    if skipped := result.get("skipped_combos"):
        logging.getLogger(__name__).warning("Skipped %s unreadable combos; first: %s", skipped["count"], skipped["first_file"])
    fallback = None
    kept = []
    for image, row in zip(images, rows, strict=True):
        candidates = row["prompt_files"]
        if "Err" in candidates:
            if fallback is None:
                logging.getLogger(__name__).warning("Prompt index unavailable, reading materials: %s", candidates["Err"])
                fallback = _list_materials(materials)
            records = fallback
        else:
            records = _prompt_records(materials, candidates["Ok"])
        prompt = next(({"filename": record["filename"], "name": record["name"]} for record in records
                       if record.get("kind") == "prompt_plan" and record.get("source_image") == image), None)
        item = {**image, "recipe": row["recipe"], "combo": row["combo"], "prompt": prompt}
        if any(item[k] for k in KINDS):
            kept.append(item)
    return kept


def _prompt_records(materials, filenames):
    for filename in filenames:
        try:
            yield _summary_for_path(resolve_within(materials, filename))
        except (OSError, ValueError) as error:
            logging.getLogger(__name__).info("Skipping unreadable prompt material %s: %s", filename, error)


def _indexed_all(refresh=False):
    materials, stores = _stores(full=True)
    result = invoke({"op": "kept_all", **stores, **({"refresh": True} if refresh else {})})
    kept = {}

    def mark(folder, image, kind, file, name):
        entry = kept.setdefault((folder, image), {})
        entry.setdefault(kind, {"filename": file, "name": name})

    for folder, image, file, name in result["recipes"]:
        mark(folder, image, "recipe", file, name)
    combos = result["combos"]
    if result["check_combos"]:
        for file in result["check_combos"]:
            try:
                note = _list_entry(resolve_within(stores["combo"]["root"], file), file)
            except (OSError, ValueError) as error:
                note = str(error)
            if isinstance(note, str):
                logging.getLogger(__name__).warning("Skipping unreadable combo %s: %s", file, note)
                continue
            image = note["data"].get("source_image") or {}
            if isinstance(image.get("filename"), str) and image["filename"]:
                folder = image.get("subfolder")
                combos.append((folder if isinstance(folder, str) else "", image["filename"], file, str(note["name"] or "")))
        combos.sort(key=lambda row: row[2])
    for folder, image, file, name in combos:
        mark(folder, image, "combo", file, name)
    candidates = result["prompt_files"]
    if "Err" in candidates:
        logging.getLogger(__name__).warning("Prompt index unavailable, reading materials: %s", candidates["Err"])
        records = _list_materials(materials)
    else:
        records = _prompt_records(materials, candidates["Ok"])
    for record in records:
        image = record.get("source_image")
        if record.get("kind") == "prompt_plan" and image:
            mark(image["subfolder"], image["filename"], "prompt", record["filename"], str(record["name"] or ""))
    return [{"subfolder": folder, "filename": image, **dict.fromkeys(KINDS), **kinds}
            for (folder, image), kinds in kept.items()]


_full_cache = None
_changes = StoreChanges()


def forget_full_response():
    global _full_cache
    _full_cache = None
    _changes.close()


def _manifest(roots):
    files = []
    for i, root in enumerate(roots):
        records = {}
        with os.scandir(root) as entries:
            for entry in entries:
                if not entry.name.endswith(".json") or (i != 0 and entry.name.startswith(".")):
                    continue
                info = entry.stat(follow_symlinks=False)
                if not stat.S_ISREG(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                    return None  # The underlying store reader validates links and their targets.
                records[entry.name] = (info.st_mtime_ns, info.st_size, info.st_ctime_ns)
                if len(records) > 32768:
                    return None
        files.append(records)
    return files


def _full_response():
    global _full_cache
    with sandbox.store_switch_lock:
        roots = tuple(map(os.path.realpath, (get_recipes_dir(), get_notebooks_dir(), get_materials_dir())))
        previous = _full_cache if _full_cache is not None and _full_cache[0] == roots else None
        if _changes.unchanged(roots) and previous is not None and previous[3]:
            return previous[2]
        _full_cache = None  # A failed rebuild must retry on the next request, even with a quiet watch.
        try:
            files = _manifest(roots)
        except OSError:
            files = None  # A disappearing or unreadable file is handled by the individual readers.
        same_manifest = previous is not None and previous[1] == files
        if same_manifest and not _changes.signalled:
            _full_cache = previous
            return previous[2]
        # When a writer preserves size and mtime, the persistent indexes cannot identify the edit.
        # The notification still sees it. Re-read the affected collection before caching its bytes.
        ambiguous = previous is not None and files is not None and _changes.signalled and (
            same_manifest or any(name in old and signature[:2] == old[name][:2] and signature != old[name]
                                 for old, new in zip(previous[1], files) for name, signature in new.items()))
        notes = None
        if files is not None and not files[0] and not files[2]:
            notes = cached_notebooks(roots[1], files[1])
        if ambiguous:
            from .notebooks import forget_notebooks
            forget_notebooks()
            rows = native_or(lambda: _indexed_all(refresh=True), lambda: _python_kept_images(None, None), op="refresh_keeps")
        elif notes is not None:
            rows = _python_kept_images(None, None, notes)
        else:
            rows = native_or(_indexed_all, lambda: _python_kept_images(None, None), op="kept_all")
        body = json.dumps({"status": "success", "images": rows}).encode("utf-8")
        if files is not None and len(body) <= 8 * 1024 * 1024:
            can_watch = _changes.regular_files(os.path.join(root, name) for root, names in zip(roots, files) for name in names)
            _full_cache = (roots, files, body, can_watch)
        else:
            _full_cache = None
        return body


def _kept_images(source=None, kind=None):
    if kind is None:
        if source:
            return native_or(lambda: _indexed_images([source]), lambda: _python_kept_images(source, kind))
        return json.loads(_full_response())["images"]
    return _python_kept_images(source, kind)


def _python_kept_images(source, kind, notes=None):
    """Supply cached notes only for a verified combo-only collection."""
    kept = {}

    def mark(image, kind, filename, name):
        if not isinstance(image, dict) or not isinstance(image.get("filename"), str) or not image["filename"]:
            return
        subfolder = image.get("subfolder") if isinstance(image.get("subfolder"), str) else ""
        if source and (subfolder, image["filename"]) != (source["subfolder"], source["filename"]):
            return
        entry = kept.setdefault((subfolder, image["filename"]), dict.fromkeys(KINDS))
        if entry[kind] is None:
            entry[kind] = {"filename": filename, "name": str(name or "")}

    if source:
        if kind == "combo":
            return [{**source, "combo": combo_for_image(source)}]
        recipe = recipe_for_image(get_recipes_dir(), source)
        if recipe:
            mark(source, "recipe", recipe["filename"], recipe["name"])
        if kind == "recipe":
            return [{"subfolder": source["subfolder"], "filename": source["filename"], "recipe": recipe}]
    elif notes is None:
        for recipe in _list_recipes(get_recipes_dir()):
            mark(recipe["data"].get("source_image"), "recipe", recipe["filename"], recipe["data"].get("name"))
    if source:
        combo = combo_for_image(source)
        if combo:
            mark(source, "combo", combo["filename"], combo["name"])
    else:
        for note in _list_notebooks() if notes is None else notes:
            mark(note["data"].get("source_image"), "combo", note["filename"], note["name"])
    if notes is None:
        for material in _list_materials(get_materials_dir()):
            if material.get("kind") == "prompt_plan":
                mark(material.get("source_image"), "prompt", material["filename"], material.get("name"))
    return [{"subfolder": subfolder, "filename": filename, **entry} for (subfolder, filename), entry in kept.items()]


def kept_page(page):
    """The keeps on one MCP page. Older or unavailable workers can use the full card reader."""
    if not page:
        return []

    def fallback():
        wanted = {(s["subfolder"], s["filename"]) for s in page}
        return [row for row in _kept_images() if (row["subfolder"], row["filename"]) in wanted]

    return native_or(lambda: _indexed_images(page), fallback)


def kept_keys():
    """{(subfolder, filename)} of every output image kept as anything (the gallery's ★ view)."""
    return {(item["subfolder"], item["filename"]) for item in _kept_images()}


async def api_kept_images(request):
    try:
        source = None
        if "filename" in request.query:
            source = _normalise_source_image({"type": "output", "filename": request.query["filename"],
                                              "subfolder": request.query.get("subfolder", "")})
    except ValueError:
        return web.json_response({"message": "Invalid output image"}, status=400)
    try:
        kind = request.query.get("kind")
        if source is None and kind is None:
            return web.Response(body=await asyncio.to_thread(_full_response), content_type="application/json", charset="utf-8")
        images = await asyncio.to_thread(_kept_images, source, kind)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        logging.getLogger(__name__).warning("Kept-image lookup failed: %s", error)
        return web.json_response({"status": "error", "message": "Could not list kept images"}, status=503)
    return web.json_response({"status": "success", "images": images})
