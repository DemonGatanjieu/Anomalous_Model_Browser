"""Demand-driven gallery queries. One bounded work slice per poll, no idle scanner."""
import asyncio
from collections import Counter, OrderedDict
import heapq
import json
import math
import os
import secrets
import sqlite3
import threading
import time
import zlib

from aiohttp import web
import folder_paths

from . import evolution_engine, gallery_fields as fields, image_search, local_guard, media_ratings as ratings, media_veils, rating_rules, sandbox
from .gallery_routes import _format, _gallery_page_source, GALLERY_MEDIA
from .path_utils import resolve_within

_BATCH = 512
_TEXT_LIMIT = 64 * 1024 * 1024
_text = OrderedDict()
_used = 0
_pending = OrderedDict()
_gate = threading.RLock()
_tag_jobs = OrderedDict()
_LIMITS = fields.SIZE_FIELDS + ("from", "to")
_LISTS = fields.CATEGORIES + fields.TEXT + tuple(fields.FILE_FILTERS.values()) + ("tags", "ratings", "shape", "formats", "modelTags", "promptTags")
_PARAMETERS = fields.CATEGORIES + fields.TEXT + tuple(fields.FILE_FILTERS.values()) + ("modelTags", "promptTags")
_STRUCTURED = _PARAMETERS + fields.SIZE_FIELDS + ("shape",)


def validate(raw):
    if not isinstance(raw, dict):
        raise ValueError("filters")
    filters = {}
    for key, value in raw.items():
        if key in _LISTS:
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


def _basic(root, images, f, mode, custom=None, defer=False, gone=False, include_hidden=False):
    """`defer`: a later pass rates unmarked pictures by their prompts, then decides whether they show.
    The `gone` view lists what you set to 「不显示」 (including legacy gallery "cover") whatever its rating."""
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
        if not gone and (mode == "sfw" and image.get("veil") or not include_hidden and image.get("veil") in ("cover", "hide")):  # never reveal in a demo
            continue
        if not gone and not ratings.visible(mode, rating, custom) and not (defer and rating == "unknown"):
            continue
        if wanted and not any(tag.casefold() in wanted for tag in tags):
            continue
        yield uid, path, dict(image, rating=rating, manual=rating, tags=tags)


def _unpack(raw):
    if isinstance(raw, bytes):
        raw = zlib.decompressobj().decompress(raw, 2 * 1024 * 1024)
    return json.loads(raw)


def _cached(row, cache, needs_text, needs_tags=False):
    uid, _, image = row
    stamp = image["stamp"]
    saved = cache.get(uid)
    memory = _text.get(uid)
    if saved and saved[0] == stamp and (not needs_text or memory and memory[0] == stamp):
        try:
            facts = _unpack(saved[1])
        except (ValueError, zlib.error):
            facts = None
        # Old JSON rows upgrade on the first query needing normalized terms.
        if isinstance(facts, dict) and (not needs_tags or "promptTags" in facts):
            if memory:
                _text.move_to_end(uid)
            return facts, memory[1] if needs_text else {}
    return None


def _from_native(item, path, needs_text):
    facts, text = {}, {}
    width, height = item.get("width"), item.get("height")
    if isinstance(width, int) and isinstance(height, int) and width > 0 and height > 0:
        facts["width"], facts["height"] = width, height
    if path.lower().endswith(".png"):
        facts["modelHashes"] = list(item.get("model_hashes", ()))
        facts["models"] = list(item.get("models", ()))
        facts["loras"] = list(item.get("loras", ()))
        facts["sampler"] = list(item.get("sampler", ()))
        positive = list(item.get("positive", ()))
        facts["promptTags"] = rating_rules.terms(positive)
        if needs_text:
            record = item.get("search_record")
            if isinstance(record, dict):
                text = {
                    **record,
                    "hashes": set(record.get("hashes", ())),
                    "models": set(record.get("models", ())),
                    "types": set(record.get("types", ())),
                    "positive": positive,
                    "negative": list(item.get("negative", ())),
                }
    return facts, text


def _prefetch(root, misses, needs_text):
    prefetched, todo, by_uid = {}, [], {}
    for uid, path, stamp in misses:
        try:
            resolved = resolve_within(root, os.path.relpath(path, root)) if root is not None else path
            if ratings.stamp(os.stat(resolved)) != stamp:
                prefetched[uid] = ({}, {}, False)
                continue
        except (OSError, ValueError):
            prefetched[uid] = ({}, {}, False)
            continue
        todo.append((uid, resolved))
        by_uid[uid] = resolved
    for start in range(0, len(todo), _BATCH):
        chunk = todo[start:start + _BATCH]
        payload = {"op": "gallery_facts", "items": [{"uid": uid, "path": p} for uid, p in chunk], "needs_text": needs_text}
        reply = evolution_engine.native_or(
            lambda p=payload: evolution_engine.invoke(p, channel="bulk"),
            lambda: None,
            op="gallery_facts",
        )
        results = reply.get("results") if isinstance(reply, dict) else None
        if not isinstance(results, list):
            break
        for item in results:
            if not isinstance(item, dict) or item.get("ok") is not True:
                continue
            uid = item.get("uid")
            resolved = by_uid.get(uid)
            if resolved is None:
                continue
            if needs_text and resolved.lower().endswith(".png") and not isinstance(item.get("search_record"), dict):
                continue
            facts, text = _from_native(item, resolved, needs_text)
            prefetched[uid] = (facts, text, True)
    return prefetched


def _read(root, row, cache, changed, needs_text, needs_tags=False, prefetched=None):
    cached = _cached(row, cache, needs_text, needs_tags)
    if cached is not None:
        return cached
    uid, path, image = row
    stamp = image["stamp"]
    if prefetched is not None and uid in prefetched:
        facts, text, store = prefetched[uid]
        if not store:
            return {}, {}
    else:
        try:
            if root is not None:
                path = resolve_within(root, os.path.relpath(path, root))
            if ratings.stamp(os.stat(path)) != stamp:
                return {}, {}
            facts, text = fields.read(path)
        except (OSError, ValueError):
            return {}, {}
    if "text" in text:
        _remember(uid, stamp, text)
    if path.lower().endswith(".png"):
        facts.setdefault("promptTags", [])
    changed.append((uid, stamp, zlib.compress(json.dumps(facts, ensure_ascii=False).encode(), 1)))
    return facts, text


def rate_batch(rows, policy, root=None):
    """Only a page or visible viewers. Their paths were resolved by the listing or media lookup."""
    if not rows:
        return
    with _gate:
        cache = _stored([row[0] for row in rows])
        changed, pending, misses = [], [], []
        for row in rows:
            cached = _cached(row, cache, False, True)
            if cached is None:
                misses.append((row[0], row[1], row[2]["stamp"]))
            pending.append((row, cached))
        prefetched = _prefetch(root, misses, False) if misses else None
        for row, cached in pending:
            facts, _ = cached if cached is not None else _read(root, row, cache, changed, False, True, prefetched)
            policy.apply(row[2], facts.get("promptTags", ()))
        _save(changed)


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


def _scan(root, rows, f, terms, policy, mode, custom=None, gone=False):
    hashes = {s: image_search._local_models_for_hash(s) for s in terms if image_search.HASH_TERM.match(s)}
    for key in fields.FILE_FILTERS.values():
        if key in f:
            f[key] = fields.picker_keys(f[key])
    structured = any(k in f for k in _STRUCTURED)
    parameters = any(k in f for k in _PARAMETERS)
    prompts = any(k in f for k in fields.TEXT)
    wanted = set(f.get("promptTags", ()))
    matched = _model_tags(set(f["modelTags"])) if rows and "modelTags" in f else None
    if matched is not None and not matched:
        return
    for start in range(0, len(rows), _BATCH):
        group = rows[start:start + _BATCH]
        cache = _stored([uid for uid, _, _ in group])
        changed, hits, pending, misses, need_text = [], [], [], [], False
        for row in group:
            image = row[2]
            name = image["filename"].lower()
            full_name = f"{image.get('subfolder') or ''}/{name}".lower()
            search = bool(terms and not all(term in full_name for term in terms))
            if ((search or parameters) and not name.endswith(".png")) or (structured and image["media_type"] != "image"):
                continue
            auto = bool(policy.trie and image["manual"] == "unknown" and name.endswith(".png"))
            deep = auto or structured or search
            row_text = search or prompts
            row_tags = auto or bool(wanted) or matched is not None
            cached = _cached(row, cache, row_text, row_tags) if deep else None
            if deep and cached is None:
                misses.append((row[0], row[1], image["stamp"]))
                if row_text:
                    need_text = True
            pending.append((row, full_name, search, auto, deep, row_text, row_tags, cached))
        prefetched = _prefetch(root, misses, need_text) if misses else None
        for row, full_name, search, auto, deep, row_text, row_tags, cached in pending:
            image = row[2]
            if deep:
                facts, text = cached if cached is not None else _read(root, row, cache, changed, row_text, row_tags, prefetched)
                if matched is not None and matched.isdisjoint(facts.get("modelHashes", ())):
                    continue
                tags = facts.get("promptTags", ())
                if wanted and wanted.isdisjoint(tags):
                    continue
                if search and ("text" not in text or not all(s in full_name or image_search._term_matches(s, text, hashes) for s in terms)):
                    continue
                if not fields.matches(f, facts, text):
                    continue
                if auto:
                    policy.apply(image, tags)
                image.update({k: facts[k] for k in ("width", "height") if k in facts})
            if (not gone and not ratings.visible(mode, image["rating"], custom)) or ("ratings" in f and image["rating"] not in f["ratings"]):
                continue
            hits.append(image)
        _save(changed)
        yield hits, start + len(group)


def _suggestions():
    # No disk walk on panel open. Offer values seen in previous queries.
    choices = {name: set() for name in fields.CATEGORIES}
    with ratings.database("gallery-fields-v1", cache=True, create=False) as db:
        if db is not None:
            for (raw,) in db.execute("SELECT value FROM facts ORDER BY rowid DESC LIMIT 10000"):
                try:
                    data = _unpack(raw)
                except (ValueError, zlib.error):
                    continue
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
    custom = ratings.custom_choices(mode, data.get("custom"))
    gone = data.get("gone") is True
    include_hidden = data.get("include_hidden") is True
    if (gone or include_hidden) and mode == "sfw":
        raise ValueError("gone")  # nothing hidden may come back in a demo
    f = validate(data.get("filters", {}))
    if not isinstance(data.get("terms", []), list) or not isinstance(data.get("hide", []), list):
        raise ValueError("terms")
    terms = image_search.parse_query(data.get("terms", []))
    if len(terms) > 64 or any(len(s) > 2048 for s in terms):
        raise ValueError("terms")
    root = os.path.realpath(root)
    policy = rating_rules.Policy()
    # A short-lived result token pins the order while paging. Changing any input replaces the job.
    identity = ratings.key(root), policy.revision, ratings.marks_revision, media_veils.revision(), json.dumps([mode, custom, media, f, terms, data.get("hide"), data.get("kept"), gone, include_hidden])
    token = data.get("cursor")
    now = time.monotonic()
    for k in list(_pending):
        if now - _pending[k]["time"] > 90:
            _pending.pop(k)
    job = _pending.pop(token, None)
    if not job or identity != job["identity"]:
        images, videos = _gallery_page_source(root, bool(data.get("refresh")), "", media,
                                              set(data.get("hide", [])), data.get("kept") is True, gone, include_hidden=include_hidden)
        # Prompt rules can move an unmarked picture to a level that is hidden (or, in custom, shown).
        rated = not gone and bool(policy.trie) and (mode == "hide" or custom is not None and "hide" in custom.values())
        rows = list(_basic(root, images, f, mode, custom, defer=rated and custom is not None, gone=gone, include_hidden=include_hidden))
        deep = bool(terms or "ratings" in f or rated or any(k in f for k in _STRUCTURED))
        token = secrets.token_urlsafe(16)
        job = {"matches": [] if deep else [row[2] for row in rows], "size": len(rows), "videos": videos,
               "scan": _scan(root, rows, f, terms, policy, mode, custom, gone=gone) if deep else None, "identity": identity, "deep": deep}
    progress = _slice(job) if job["scan"] else None
    job["time"] = time.monotonic()
    _pending[token] = job
    while len(_pending) > 4:
        _pending.popitem(last=False)
    matches = job["matches"]
    total = len(matches)
    start = (page - 1) * limit
    output = matches[start:start+limit]
    if not job["deep"] and policy.trie:
        page_rows = []
        for image in output:
            if image["manual"] == "unknown" and image["filename"].lower().endswith(".png"):
                path = os.path.join(root, image["subfolder"], image["filename"])
                page_rows.append((ratings.key(path), path, image))
        rate_batch(page_rows, policy, root)
    return {"cursor": token, "progress": progress, "images": output,
            "total": total, "page": page, "pages": (total + limit - 1) // limit, "has_videos": job["videos"]}


def tag_stats(root, data):
    """One resumable aggregation over current files only. A query on the same cursor never rescans."""
    root = os.path.realpath(root)
    identity = (root, sandbox.home(sandbox.real_user_directory()), ratings.marks_revision, media_veils.revision())
    token = data.get("cursor")
    now = time.monotonic()
    for old in list(_tag_jobs):
        if now - _tag_jobs[old]["time"] > 180:
            del _tag_jobs[old]
    job = _tag_jobs.pop(token, None)
    if not job or job["identity"] != identity:
        images, _ = _gallery_page_source(root, True, "", "all", set())
        rows = list(_basic(root, images, {}, "all"))
        personal = Counter(tag for _, _, image in rows for tag in image["tags"])
        rows = [row for row in rows if row[2]["filename"].lower().endswith(".png")]
        job = dict(identity=identity, rows=rows, tags=personal, promptTags=Counter(), done=0, size=len(rows))
        token = secrets.token_urlsafe(16)
    while job["done"] < job["size"]:
        group = job["rows"][job["done"]:job["done"] + _BATCH]
        cache = _stored([row[0] for row in group])
        changed = []
        for row in group:
            facts, _ = _read(root, row, cache, changed, False, True)
            job["promptTags"].update(facts.get("promptTags", ()))
        _save(changed)
        job["done"] += len(group)
        if time.monotonic() - now > .22:
            break
    job["time"] = time.monotonic()
    _tag_jobs[token] = job
    while len(_tag_jobs) > 3:
        _tag_jobs.popitem(last=False)
    result = dict(cursor=token, progress=None, total=job["size"])
    if job["done"] < job["size"]:
        result["progress"] = {"done": job["done"], "total": job["size"]}
    else:
        job.pop("rows", None)
        needle = str(data.get("query", ""))[:96].casefold().strip()
        for key in ("tags", "promptTags"):
            candidates = ((tag, count) for tag, count in job[key].items() if needle in tag.casefold())
            top = heapq.nsmallest(80, candidates, key=lambda entry: (-entry[1], entry[0]))
            result[key] = [[tag, count] for tag, count in top]
    return result


def _serial(data, operation=search):
    with _gate:
        if not isinstance(data, dict):
            raise ValueError("query")
        return operation(folder_paths.get_output_directory(), data)


async def gallery_tags(request):
    if not local_guard.is_local(request):
        return local_guard.refusal()
    return await gallery_search(request, tag_stats)


async def gallery_search(request, operation=search):
    try:
        data = await request.json()
        filters = data.get("filters") if isinstance(data, dict) else None
        if isinstance(filters, dict) and "promptTags" in filters and not local_guard.is_local(request):
            return local_guard.refusal()
        if isinstance(data, dict) and (data.get("gone") is True or data.get("include_hidden") is True) and not local_guard.may_change(request):
            return local_guard.refusal()  # hidden items are revealed only on this computer
        result = await asyncio.to_thread(_serial, data, operation)
        return web.json_response(result, headers={"Cache-Control": "no-store"})
    except (ValueError, TypeError, OverflowError, RecursionError):
        return web.json_response({"error": "Invalid gallery filters"}, status=400)
    except (OSError, sqlite3.Error):
        return web.json_response({"error": "Gallery index unavailable"}, status=503)
