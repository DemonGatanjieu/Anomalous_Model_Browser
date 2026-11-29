"""What each output image was kept as (GET /anomalous/kept_images), for the gallery's star:
the Workflow Recipe whose source image it is, the combo made from it (a notebook file with
`source_image`), the saved prompt taken from it (a prompt plan material whose source names
the image). Each is {filename, name}, or null when the image was not kept as that."""

import asyncio
import logging
import subprocess
from pathlib import Path

from aiohttp import web

from .evolution_engine import ENGINE, index_db, invoke
from .material_store import _list_materials, _summary_for_path, get_materials_dir
from .path_utils import resolve_within
from .notebooks import _list_notebooks, combo_for_image, get_notebooks_dir
from .recipe_store import _list_recipes, get_recipes_dir, recipe_for_image
from .recipe_schema import _normalise_source_image

KINDS = ("recipe", "combo", "prompt")


def _indexed_image(source, warnings=None):
    materials = Path(get_materials_dir()).resolve()
    stores = {}
    for kind, root in (("recipe", Path(get_recipes_dir()).resolve()),
                       ("combo", Path(get_notebooks_dir()).resolve()), ("prompt", materials)):
        stores[kind] = {"root": str(root), "db": index_db(kind + "-sources-v1", root)}
    result = invoke({"op": "kept_image", **stores, "filename": source["filename"], "subfolder": source["subfolder"]})
    if warnings is not None and result.get("skipped_combos"):
        warnings["skipped_combos"] = result["skipped_combos"]
    candidates = result["prompt_files"]
    image = {"filename": source["filename"], "subfolder": source["subfolder"]}
    if "Err" in candidates:
        logging.getLogger(__name__).warning("Prompt index unavailable, reading materials: %s", candidates["Err"])
        records = _list_materials(materials)
    else:
        records = _prompt_records(materials, candidates["Ok"])
    prompt = next(({"filename": record["filename"], "name": record["name"]} for record in records
                   if record.get("kind") == "prompt_plan" and record.get("source_image") == image), None)
    row = {**image, "recipe": result["recipe"], "combo": result["combo"], "prompt": prompt}
    return [row] if any(row[k] for k in KINDS) else []


def _prompt_records(materials, filenames):
    for filename in filenames:
        try:
            yield _summary_for_path(resolve_within(materials, filename))
        except (OSError, ValueError) as error:
            logging.getLogger(__name__).info("Skipping unreadable prompt material %s: %s", filename, error)


def _kept_images(source=None, kind=None, warnings=None):
    if source and kind is None and ENGINE.is_file():
        return _indexed_image(source, warnings)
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
            return [{**source, "combo": combo_for_image(source, warnings)}]
        recipe = recipe_for_image(get_recipes_dir(), source)
        if recipe:
            mark(source, "recipe", recipe["filename"], recipe["name"])
        if kind == "recipe":
            return [{"subfolder": source["subfolder"], "filename": source["filename"], "recipe": recipe}]
    else:
        for recipe in _list_recipes(get_recipes_dir()):
            mark(recipe["data"].get("source_image"), "recipe", recipe["filename"], recipe["data"].get("name"))
    if source:
        combo = combo_for_image(source, warnings)
        if combo:
            mark(source, "combo", combo["filename"], combo["name"])
    else:
        for note in _list_notebooks(warnings):
            mark(note["data"].get("source_image"), "combo", note["filename"], note["name"])
    for material in _list_materials(get_materials_dir()):
        if material.get("kind") == "prompt_plan":
            mark(material.get("source_image"), "prompt", material["filename"], material.get("name"))
    return [{"subfolder": subfolder, "filename": filename, **entry} for (subfolder, filename), entry in kept.items()]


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
        warnings = {}
        images = await asyncio.to_thread(_kept_images, source, request.query.get("kind"), warnings)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        logging.getLogger(__name__).warning("Kept-image lookup failed: %s", error)
        return web.json_response({"status": "error", "message": "Could not list kept images"}, status=503)
    return web.json_response({"status": "success", "images": images, **warnings})
