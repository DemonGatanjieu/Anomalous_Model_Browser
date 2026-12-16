"""Demand-driven gallery queries. One bounded work slice per poll, no idle scanner."""
import asyncio
from collections import OrderedDict
import json
import math
import os
import secrets
import sqlite3
import threading
import time

from aiohttp import web
import folder_paths

from . import gallery_fields as fields, image_search, media_ratings as ratings, sandbox
from .gallery_routes import _format, _gallery_page_source, GALLERY_MEDIA
from .path_utils import resolve_within

_BATCH = 512
_TEXT_LIMIT = 64 * 1024 * 1024
_text = OrderedDict()
_used = 0
_pending = OrderedDict()
_gate = threading.Lock()
_LIMITS = fields.SIZE_FIELDS + ("from", "to")
_LISTS = fields.CATEGORIES + fields.TEXT + tuple(fields.FILE_FILTERS.values()) + ("tags", "ratings", "shape", "formats", "modelTags")
_PARAMETERS = fields.CATEGORIES + fields.TEXT + tuple(fields.FILE_FILTERS.values()) + ("modelTags", "review")
_STRUCTURED = _PARAMETERS + fields.SIZE_FIELDS + ("shape",)


def validate(raw):
    if not isinstance(raw, dict):
        raise ValueError("filters")
    filters = {}
    for key, value in raw.items():
        if key == "review" and type(value) is bool:
            if value:
                filters[key] = True
        elif key in _LISTS:
            if not isinstance(value, list) or len(value) > 32:
                raise ValueError(key)
            if not all(isinstance(v, str) and 0 < len(v.strip()) <= 512 for v in value):
                raise ValueError(key)
            if value:
                filters[key] = [v.strip().casefold() for v in value]
        elif key in _LIMITS and type(value) in (float, int) and math.isfinite(value) and value >= 0:
            filters[key] = value
        else:
            raise ValueError(key)
    for low, high in (("minWidth", "maxWidth"), ("minHeight", "maxHeight"), ("from", "to")):
        if low in filters and high in filters and filters[low] > filters[high]:
            raise ValueError("range")
    return filters


def _remember(uid, stamp, record):
    global _used
    size = 512 + sum(4 * len(str(value)) for value in record.values())
    old = _text.pop(uid, None)
    if old:
        _used -= old[2]
    if size > _TEXT_LIMIT:
        return
    _text[uid] = (stamp, record, size)
    _used += size
    while _used > _TEXT_LIMIT:
        _used -= _text.popitem(last=False)[1][2]


def _stored(keys):
    if not keys:
        return {}
    with ratings.database("gallery-fields-v1", cache=True) as db:
        db.execute("CREATE TABLE IF NOT EXISTS facts(id TEXT PRIMARY KEY, stamp TEXT, value TEXT)")
        sql = "SELECT id, stamp, value FROM facts WHERE id IN (" + ",".join("?" for _ in keys) + ")"
        return {uid: (stamp, value) for uid, stamp, value in db.execute(sql, keys)}


def _save(changed):
    if changed:
        with ratings.database("gallery-fields-v1", cache=True) as db:
            db.executemany("INSERT OR REPLACE INTO facts VALUES(?,?,?)", changed)
            if db.execute("SELECT COUNT(*) FROM facts").fetchone()[0] > 100000:
                db.execute("DELETE FROM facts WHERE rowid IN (SELECT rowid FROM facts ORDER BY rowid LIMIT 10000)")


def _basic(root, images, f, mode):
    saved = ratings.marks()
    wanted = set(f.get("tags", []))
    for image in images:
        if "formats" in f and _format(image["filename"]) not in f["formats"]:
            continue
        if image["mtime"] < f.get("from", 0) or image["mtime"] >= f.get("to", math.inf):
            continue
        path = os.path.join(root, image["subfolder"], image["filename"])
        uid = ratings.key(path)
        mark = saved.get(uid)
        version = image["stamp"]
        rating, tags = mark[1:] if mark and mark[0] == version else ("unknown", [])
        if not ratings.visible(mode, rating) or "ratings" in f and rating not in f["ratings"]:
            continue
        if f.get("review") and rating != "unknown":
            continue
        if wanted and not any(tag.casefold() in wanted for tag in tags):
            continue
        yield uid, path, dict(image, rating=rating, tags=tags)


def _read(root, row, cache, changed, needs_text, needs_hashes=False):
    uid, path, image = row
    stamp = image["stamp"]
    saved = cache.get(uid)
    memory = _text.get(uid)
    if saved and saved[0] == stamp and (not needs_text or memory and memory[0] == stamp):
        facts = json.loads(saved[1])
        # Upgrade pre-tag cache rows lazily, only on a tag search.
        if not needs_hashes or "modelHashes" in facts:
            if memory:
                _text.move_to_end(uid)
            return facts, memory[1] if needs_text else {}
    try:
        path = resolve_within(root, os.path.relpath(path, root))
        if ratings.stamp(os.stat(path)) != stamp:
            return {}, {}
        facts, text = fields.read(path)
    except (OSError, ValueError):
        return {}, {}
    if "text" in text:
        _remember(uid, stamp, text)
    changed.append((uid, stamp, json.dumps(facts)))
    return facts, text


def _model_tags(wanted=None):
    """One sidecar pass per explicit lookup, never a model scan for each output."""
    from . import resolution_index
    from .model_constants import RESOLVABLE_MODEL_TYPES
    seen, roots, matches, labels = set(), set(), set(), {}
    for category in RESOLVABLE_MODEL_TYPES:
        try:
            folders = folder_paths.get_folder_paths(category)
        except (KeyError, OSError):
            continue
        for folder in folders or ():
            if folder in roots:
                continue
            roots.add(folder)
            for item in resolution_index.candidates(category, folder, seen):
                digest, tags = resolution_index.tagged_hash(item)
                if not digest:
                    continue
                if wanted is not None:
                    if any(tag.casefold() in wanted for tag in tags):
                        matches.add(digest)
                else:
                    for tag in tags:
                        labels.setdefault(tag.casefold(), tag)
                    if len(labels) >= 1000:
                        return sorted(labels.values(), key=str.casefold)[:1000]
    return matches if wanted is not None else sorted(labels.values(), key=str.casefold)


def _scan(root, rows, f, terms):
    hashes = {s: image_search._local_models_for_hash(s) for s in terms if image_search.HASH_TERM.match(s)}
    for key in fields.FILE_FILTERS.values():
        if key in f:
            f[key] = fields.picker_keys(f[key])
    structured = any(k in f for k in _STRUCTURED)
    parameters = any(k in f for k in _PARAMETERS)
    prompts = any(k in f for k in fields.TEXT) or f.get("review")
    matched = _model_tags(set(f["modelTags"])) if rows and "modelTags" in f else None
    if matched is not None and not matched:
        return
    for start in range(0, len(rows), _BATCH):
        group = rows[start:start + _BATCH]
        cache = _stored([uid for uid, _, _ in group])
        changed, hits = [], []
        for row in group:
            image = row[2]
            name = image["filename"].lower()
            search = terms and not all(term in name for term in terms)
            if ((search or parameters) and not name.endswith(".png")) or (structured and image["media_type"] != "image"):
                continue
            if structured or search:
                facts, text = _read(root, row, cache, changed, search or prompts, matched is not None)
                if matched is not None and matched.isdisjoint(facts.get("modelHashes", ())):
                    continue
                if f.get("review") and not fields.prompt_hint(text.get("positive", ())):
                    continue
                if search and ("text" not in text or not all(image_search._term_matches(s, text, hashes) for s in terms)):
                    continue
                if not fields.matches(f, facts, text):
                    continue
                image.update({k: facts[k] for k in ("width", "height") if k in facts})
            hits.append(image)
        _save(changed)
        yield hits, start + len(group)


def _suggestions():
    # No disk walk on panel open. Offer values seen in previous queries.
    choices = {name: set() for name in fields.CATEGORIES + ("tags",)}
    for _, _, tags in ratings.marks().values():
        choices["tags"].update(tags)
    with ratings.database("gallery-fields-v1", cache=True, create=False) as db:
        if db is not None:
            for (raw,) in db.execute("SELECT value FROM facts ORDER BY rowid DESC LIMIT 10000"):
                data = json.loads(raw)
                for name in fields.CATEGORIES:
                    if len(choices[name]) < 1000:
                        choices[name].update(data.get(name, []))
    return {name: sorted(values)[:1000] for name, values in choices.items()}


def _slice(job):
    started = time.monotonic()
    for hits, done in job["scan"]:
        job["matches"].extend(hits)
        if done < job["size"] and time.monotonic() - started > .25:
            return {"done": done, "total": job["size"]}
    job["scan"] = None
    return None


def search(root, data):
    if not isinstance(data, dict):
        raise ValueError("query")
    if data.get("suggest") == "modelTags":
        return {"modelTags": _model_tags()}
    if data.get("suggest") is True:
        return _suggestions()
    page = max(1, int(data.get("page", 1)))
    limit = min(200, max(1, int(data.get("limit", 50))))
    mode, media = data.get("mode", "all"), data.get("media", "image")
    if mode not in ratings.MODES or media not in GALLERY_MEDIA:
        raise ValueError("mode")
    f = validate(data.get("filters", {}))
    if not isinstance(data.get("terms", []), list) or not isinstance(data.get("hide", []), list):
        raise ValueError("terms")
    terms = image_search.parse_query(data.get("terms", []))
    if len(terms) > 64 or any(len(s) > 2048 for s in terms):
        raise ValueError("terms")
    root = os.path.realpath(root)
    # A short-lived result token pins the order while paging. Changing any input replaces the job.
    identity = ratings.key(root), sandbox.is_on(), json.dumps([mode, media, f, terms, data.get("hide"), data.get("kept")])
    token = data.get("cursor")
    now = time.monotonic()
    for k in list(_pending):
        if now - _pending[k]["time"] > 90:
            _pending.pop(k)
    job = _pending.pop(token, None)
    if not job or identity != job["identity"]:
        images, videos = _gallery_page_source(root, bool(data.get("refresh")), "", media,
                                              set(data.get("hide", [])), data.get("kept") is True)
        rows = list(_basic(root, images, f, mode))
        deep = terms or any(k in f for k in _STRUCTURED)
        token = secrets.token_urlsafe(16)
        job = {"matches": [] if deep else [row[2] for row in rows], "size": len(rows), "videos": videos,
               "scan": _scan(root, rows, f, terms) if deep else None, "identity": identity}
    progress = _slice(job) if job["scan"] else None
    job["time"] = time.monotonic()
    _pending[token] = job
    while len(_pending) > 4:
        _pending.popitem(last=False)
    matches = job["matches"]
    total = len(matches)
    start = (page - 1) * limit
    return {"cursor": token, "progress": progress, "images": matches[start:start+limit],
            "total": total, "page": page, "pages": (total + limit - 1) // limit, "has_videos": job["videos"]}


def _serial(data):
    with _gate:
        return search(folder_paths.get_output_directory(), data)


async def gallery_search(request):
    try:
        data = await request.json()
        result = await asyncio.to_thread(_serial, data)
        return web.json_response(result, headers={"Cache-Control": "no-store"})
    except (ValueError, TypeError, OverflowError, RecursionError):
        return web.json_response({"error": "Invalid gallery filters"}, status=400)
    except (OSError, sqlite3.Error):
        return web.json_response({"error": "Gallery index unavailable"}, status=503)
