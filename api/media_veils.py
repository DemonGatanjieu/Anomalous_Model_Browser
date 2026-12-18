"""What you chose to keep out of sight yourself: single models and pictures, and every model or picture
with a tag. Three choices: "hide" (「不显示」: left out of every list, picker and AI tool; only the
「不显示」 view and the current node show it, covered), "cover" (「隐藏」: the picture is hidden as the
shield hides one, the model stays usable) and "blur". Kept beside the rating rules
(content-rules/veils.json, so the AMB backup carries it) and read on every listing; a covered or
blurred one goes out marked so the page covers it whatever the display mode. Writing is local only; reading is open, so
another device looking on (`--listen`) hides the same things.

Ids: a model is `type:path_idx:folder/file.safetensors` (the AI tools' model_id), a picture in the
output folder `output:folder/file.png`. Tags: a model's Civitai tags and your own picture tags, compared
case-folded.
"""
import asyncio
import hashlib
import json
import os
import sys
import unicodedata

from aiohttp import web

from . import local_guard, rating_rules, sandbox
from .path_utils import atomic_write_json, resolve_within

VEILS = ("hide", "cover", "blur")  # strongest first
MAX_ITEMS = 10000
MAX_TAGS = 512
MAX_BYTES = 2 * 1024 * 1024
EMPTY = {"items": {}, "tags": {}}
_cache = {"stamp": None, "state": EMPTY}


def tag_key(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def _id_ok(value):
    if not isinstance(value, str) or len(value) > 1024 or not value.isprintable() or "\\" in value:
        return False
    kind, _, rest = value.partition(":")
    if kind != "output":
        _, _, rest = rest.partition(":")  # a model: type:path_idx:folder/file
    parts = rest.split("/")
    return bool(kind and rest) and not any(part in ("", ".", "..") for part in parts)


def validate(data):
    if not isinstance(data, dict) or set(data) != set(EMPTY):
        raise ValueError("veils")
    items, tags = data["items"], data["tags"]
    if not isinstance(items, dict) or not isinstance(tags, dict) or len(items) > MAX_ITEMS or len(tags) > MAX_TAGS:
        raise ValueError("veils")
    clean = {"items": {}, "tags": {}}
    for key, value in items.items():
        if not _id_ok(key) or value not in VEILS:
            raise ValueError("item")
        clean["items"][key] = value
    for raw, value in tags.items():
        word = tag_key(raw) if isinstance(raw, str) else ""
        if not word or len(word) > 96 or not word.isprintable() or value not in VEILS:
            raise ValueError("tag")
        clean["tags"][word] = value
    return clean


def _path():
    return resolve_within(rating_rules.directory(), "veils.json")


def state():
    """The current veils, read again only when the file changed."""
    path = _path()
    try:
        info = os.stat(path)
        stamp = (path, info.st_mtime_ns, info.st_size)
    except FileNotFoundError:
        return EMPTY
    if _cache["stamp"] != stamp:
        with open(path, "rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("size")
        _cache.update(stamp=stamp, state=validate(json.loads(raw)))
    return _cache["state"]


def revision(current=None):
    body = json.dumps([_path(), current or state()], sort_keys=True).encode()
    return hashlib.sha256(body).hexdigest()


def change(patch):
    """`patch`: {items: {id: "hide" | "blur" | None}, tags: {tag: ...}}; None takes the veil off."""
    if not isinstance(patch, dict) or not set(patch) <= set(EMPTY):
        raise ValueError("patch")
    with sandbox.store_switch_lock:
        current = state()
        result = {"items": dict(current["items"]), "tags": dict(current["tags"])}
        for group in ("items", "tags"):
            entries = patch.get(group, {})
            if not isinstance(entries, dict) or len(entries) > MAX_ITEMS:
                raise ValueError(group)
            for key, value in entries.items():
                if not isinstance(key, str):
                    raise ValueError(group)
                key = tag_key(key) if group == "tags" else key
                if value is None:
                    result[group].pop(key, None)
                else:
                    result[group][key] = value
        result = validate(result)
        os.makedirs(rating_rules.directory(), exist_ok=True)
        atomic_write_json(_path(), result, MAX_BYTES)
        _cache["stamp"] = None
        return result


def veil_of(item_id, tags=(), current=None):
    """"hide", "cover", "blur" or None for one model or picture: the strongest of its own and its tags'."""
    current = current or state()
    found = {current["items"].get(item_id)}
    if current["tags"]:
        found.update(current["tags"].get(tag_key(tag)) for tag in tags if isinstance(tag, str))
    return next((veil for veil in VEILS if veil in found), None)


def model_veil(folder_type, path_idx, rel_path, tags=(), current=None):
    """The veil of one model file, `rel_path` under its folder; "" when none. For lists that offer models."""
    current = current or state()
    if not current["items"] and not current["tags"]:
        return ""
    model_id = f"{folder_type}:{path_idx}:{rel_path.replace(os.sep, '/').strip('/')}"
    return veil_of(model_id, tags if isinstance(tags, (list, tuple)) else (), current) or ""


def output_id(subfolder, filename):
    return "output:" + "/".join(part for part in ((subfolder or "").replace("\\", "/"), filename) if part)


def visible_outputs(root, images, gone=False):
    """The output listing without the pictures set to 「不显示」 (by themselves or by one of your tags);
    covered and blurred ones carry `veil`. With `gone`, only those, marked "gone" for the 「不显示」 view."""
    current = state()
    if not current["items"] and not current["tags"]:
        return [] if gone else images
    marks = {}
    real_root = ""
    if current["tags"]:
        from . import media_ratings
        marks = media_ratings.marks()
        real_root = os.path.realpath(root)
    result = []
    for image in images:
        tags = ()
        if marks:
            from .media_ratings import key
            mark = marks.get(key(os.path.join(real_root, image.get("subfolder") or "", image["filename"])))
            tags = mark[2] if mark and mark[0] == image.get("stamp") else ()
        veil = veil_of(output_id(image.get("subfolder"), image["filename"]), tags, current)
        if gone:
            if veil == "hide":
                result.append(dict(image, veil="gone"))
        elif veil != "hide":
            result.append(dict(image, veil=veil) if veil else image)
    return result


def hidden_model(folder_type, path_idx, base_dir, file_path):
    """Whether the AI tools leave this model file out."""
    current = state()
    if not current["items"] and not current["tags"]:
        return False
    model_id = f"{folder_type}:{path_idx}:{os.path.relpath(file_path, base_dir).replace(os.sep, '/')}"
    tags = ()
    if current["tags"]:
        from .metadata import get_metadata
        tags = get_metadata(file_path).get("civitai_tags") or ()
    return veil_of(model_id, tags, current) == "hide"


def hidden_output(rel, path):
    """Whether the AI tools leave out this output picture (`rel` under the output folder, at `path`)."""
    current = state()
    if not current["items"] and not current["tags"]:
        return False
    tags = ()
    if current["tags"]:
        from . import media_ratings
        uid = media_ratings.key(os.path.realpath(path))
        mark = media_ratings.marks([uid]).get(uid)
        tags = mark[2] if mark and mark[0] == media_ratings.stamp(os.stat(path)) else ()
    return veil_of(output_id(*os.path.split(rel.replace("\\", "/"))), tags, current) == "hide"


def _answer(data):
    if data:
        if data.get("revision") not in (None, revision()):
            raise FileExistsError("veils changed")
        change(data.get("change"))
    current = state()
    return {"veils": current, "revision": revision(current)}


async def api_veils(request):
    try:
        data = await request.json()
        if not isinstance(data, dict) or request.path.endswith("/read") and data:
            raise ValueError("query")
        if data and not local_guard.may_change(request):
            return local_guard.refusal()
        return web.json_response(await asyncio.to_thread(_answer, data), headers={"Cache-Control": "no-store"})
    except FileExistsError:
        return web.json_response({"error": "conflict"}, status=409)
    except (OSError, KeyError, ValueError, TypeError, RecursionError):
        return web.json_response({"error": "Invalid veils"}, status=400)


# The content-rules files a backup carries, each with its size limit and check: the rating words and these veils.
BACKUP_FILES = {"rules.json": rating_rules, "veils.json": sys.modules[__name__]}
