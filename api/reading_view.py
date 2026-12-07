"""A workflow's reading view (阅读视图): a fixed column of plain blocks a person, an AI or a program writes
into the recipe as `reading_view`, and the details page reads (web/modules/reading_view.js).

Pure data, never markup: plain text and references into the workflow (a node id and widget name, a
model value, a picture in ComfyUI's output folder). Five block types in any order, no coordinates:

    idea      {type, title, text}                                   what the workflow is for
    flow      {type, title, steps: [{title, text, stage}]}          short steps, each maybe bound to a sampler
    models    {type, title, items: [{node, value, why}]}            models it uses, each with why
    params    {type, title, items: [{node, widget, note}]}          1 to 6 key values, read live
    pictures  {type, title, items: [{filename, subfolder, caption}]} 1 or 2 pictures it made

Anything else (an unknown block or key, a value of the wrong kind or too long, markup or a control
character in text, a picture outside the output folder) is refused whole, so a writer learns at once
that it wrote wrong. `POST /anomalous/recipe_reading_view` writes it alone (from this computer only),
as `recipe_focus` does the focus values; a recipe save or update keeps one already there.
"""

import asyncio
import json
import os
import re

import folder_paths
from aiohttp import web

from .local_guard import may_change
from .recipe_constants import MAX_RECIPE_BYTES
from .recipe_store import _read_recipe, _write_recipe, get_recipes_dir
from .utils import require_filename, resolve_within

VERSION = 1
MAX_BLOCKS = 12
MAX_TITLE = 80
MAX_IDEA_TEXT = 1200
MAX_STEPS = 8
MAX_STEP_TITLE = 40
MAX_STEP_TEXT = 200
MAX_MODELS = 8
MAX_WHY = 300
MAX_PARAMS = 6
MAX_NOTE = 200
MAX_PICTURES = 2
MAX_CAPTION = 120
MAX_REF = 64
MAX_VALUE = 500
MAX_WIDGET = 200
MAX_SUBFOLDER = 500

NODE_ID = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")
# what would be markup or a script if anything ever drew it as HTML; plain "<" and ">" stay ("steps < 30")
MARKUP = re.compile(r"</?[A-Za-z!?]|&#?[A-Za-z0-9]+;|javascript\s*:|vbscript\s*:|"
                    r"\bon(?:load|error|click|mouse\w*|focus|blur|key\w*|submit|change|input|pointer\w*)\s*=", re.IGNORECASE)
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f‪-‮⁦-⁩]")

BLOCK_KEYS = {
    "idea": {"type", "title", "text"},
    "flow": {"type", "title", "steps"},
    "models": {"type", "title", "items"},
    "params": {"type", "title", "items"},
    "pictures": {"type", "title", "items"},
}


def _refuse(why):
    raise ValueError(f"Invalid reading view: {why}")


def _text(value, limit, why, *, required=False, lines=False):
    """A plain text value, trimmed: no markup, no control characters (a line break only where `lines`)."""
    if value is None:
        value = ""
    if not isinstance(value, str):
        _refuse(f"{why} is not text")
    value = value.replace("\r\n", "\n").strip()
    if len(value) > limit:
        _refuse(f"{why} is longer than {limit}")
    if CONTROL.search(value) or (not lines and ("\n" in value or "\t" in value)):
        _refuse(f"{why} has a control character")
    if MARKUP.search(value):
        _refuse(f"{why} looks like markup")
    if required and not value:
        _refuse(f"{why} is empty")
    return value


def _node(value, why, *, required=True):
    if value in (None, "") and not required:
        return ""
    if not isinstance(value, str) or not NODE_ID.match(value):
        _refuse(f"{why} is not a node id")
    return value


def _keys(item, allowed, why):
    if not isinstance(item, dict):
        _refuse(f"{why} is not an object")
    extra = set(item) - allowed
    if extra:
        _refuse(f"{why} has unknown keys {sorted(extra)}")


def _list(value, limit, why):
    if not isinstance(value, list) or not value:
        _refuse(f"{why} must be a list of at least one")
    if len(value) > limit:
        _refuse(f"{why} has more than {limit}")
    return value


def _step(item):
    _keys(item, {"title", "text", "stage"}, "a step")
    return {
        "title": _text(item.get("title"), MAX_STEP_TITLE, "a step's title", required=True),
        "text": _text(item.get("text"), MAX_STEP_TEXT, "a step's text"),
        "stage": _node(item.get("stage"), "a step's stage", required=False),
    }


def _model(item):
    _keys(item, {"node", "value", "why"}, "a model")
    value = _text(item.get("value"), MAX_VALUE, "a model's value", required=True)
    return {"node": _node(item.get("node"), "a model's node", required=False), "value": value,
            "why": _text(item.get("why"), MAX_WHY, "a model's why", lines=True)}


def _param(item):
    _keys(item, {"node", "widget", "note"}, "a key value")
    return {"node": _node(item.get("node"), "a key value's node"),
            "widget": _text(item.get("widget"), MAX_WIDGET, "a key value's widget", required=True),
            "note": _text(item.get("note"), MAX_NOTE, "a key value's note")}


def _picture(item):
    _keys(item, {"filename", "subfolder", "caption"}, "a picture")
    try:
        filename = require_filename(item.get("filename", ""))
    except (TypeError, ValueError):
        _refuse("a picture's file name")
    subfolder = item.get("subfolder", "") or ""
    if not isinstance(subfolder, str) or len(subfolder) > MAX_SUBFOLDER or CONTROL.search(subfolder):
        _refuse("a picture's folder")
    if subfolder:
        try:
            resolve_within(folder_paths.get_output_directory(), subfolder)
        except (TypeError, ValueError):
            _refuse("a picture's folder is outside the output folder")
    return {"filename": filename, "subfolder": subfolder,
            "caption": _text(item.get("caption"), MAX_CAPTION, "a picture's caption")}


def _unique(items, key):
    seen, kept = set(), []
    for item in items:
        if key(item) in seen:
            continue
        seen.add(key(item))
        kept.append(item)
    return kept


def _block(block):
    if not isinstance(block, dict) or block.get("type") not in BLOCK_KEYS:
        _refuse("a block of no known type")
    kind = block["type"]
    _keys(block, BLOCK_KEYS[kind], f"a {kind} block")
    title = _text(block.get("title"), MAX_TITLE, f"a {kind} block's title")
    if kind == "idea":
        text = _text(block.get("text"), MAX_IDEA_TEXT, "the idea's text", lines=True)
        if not title and not text:
            _refuse("an empty idea block")
        return {"type": kind, "title": title, "text": text}
    if kind == "flow":
        return {"type": kind, "title": title, "steps": [_step(item) for item in _list(block.get("steps"), MAX_STEPS, "a flow's steps")]}
    if kind == "models":
        items = [_model(item) for item in _list(block.get("items"), MAX_MODELS, "a models block's items")]
        return {"type": kind, "title": title, "items": _unique(items, lambda item: (item["node"], item["value"]))}
    if kind == "params":
        items = [_param(item) for item in _list(block.get("items"), MAX_PARAMS, "a key values block's items")]
        return {"type": kind, "title": title, "items": _unique(items, lambda item: (item["node"], item["widget"]))}
    items = [_picture(item) for item in _list(block.get("items"), MAX_PICTURES, "a pictures block's items")]
    return {"type": kind, "title": title, "items": _unique(items, lambda item: (item["subfolder"], item["filename"]))}


def normalise_reading_view(value):
    """The reading view `value` checked and tidied ({version, blocks}); None for none. ValueError for anything else."""
    if value is None:
        return None
    _keys(value, {"version", "blocks"}, "the reading view")
    if value.get("version", VERSION) != VERSION:
        _refuse("an unknown version")
    blocks = value.get("blocks")
    if not isinstance(blocks, list) or len(blocks) > MAX_BLOCKS:
        _refuse(f"blocks must be a list of at most {MAX_BLOCKS}")
    if not blocks:
        return None
    return {"version": VERSION, "blocks": [_block(block) for block in blocks]}


def set_reading_view(recipes_dir, filename, value):
    """Writes recipe `filename`'s reading view alone (None takes it away): no version kept, nothing else changed."""
    view = normalise_reading_view(value)
    path = resolve_within(recipes_dir, filename)
    if os.path.getsize(path) > MAX_RECIPE_BYTES:
        raise ValueError("Recipe is too large")
    recipe = _read_recipe(path)
    if not isinstance(recipe, dict) or not isinstance(recipe.get("workflow"), dict):
        raise ValueError("Invalid recipe")
    if view is None:
        recipe.pop("reading_view", None)
    else:
        recipe["reading_view"] = view
    encoded = json.dumps(recipe, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) > MAX_RECIPE_BYTES:
        raise ValueError("Recipe is too large")
    _write_recipe(recipes_dir, filename, recipe)
    return view


async def api_set_reading_view(request):
    """Saves or clears a workflow's reading view: {filename, reading_view}. Only from this computer (local_guard.may_change)."""
    if not may_change(request):
        return web.json_response({"status": "error", "message": "Only from this computer"}, status=403)
    try:
        payload = await request.json()
        if not isinstance(payload, dict):
            raise ValueError("Invalid request")
        filename = require_filename(payload.get("filename", ""))
        if not filename.endswith(".json"):
            raise ValueError("Invalid filename")
        view = await asyncio.to_thread(set_reading_view, get_recipes_dir(), filename, payload.get("reading_view"))
    except FileNotFoundError:
        return web.json_response({"status": "error", "message": "File not found"}, status=404)
    except (AttributeError, TypeError, ValueError, json.JSONDecodeError) as error:
        return web.json_response({"status": "error", "message": str(error) or "Invalid reading view"}, status=400)
    except OSError:
        return web.json_response({"status": "error", "message": "Could not update recipe"}, status=500)
    return web.json_response({"status": "success", "reading_view": view})
