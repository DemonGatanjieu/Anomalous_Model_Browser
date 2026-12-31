"""Local media ratings. The visibility preference belongs to the browser."""

import asyncio
from contextlib import closing, contextmanager
from functools import lru_cache
import hashlib
import json
import logging
import os
import sqlite3

from aiohttp import web
import folder_paths

from . import media_veils, rating_rules, sandbox
from .model_constants import CIVITAI_BACKUP_SUFFIXES, MEDIA_EXTENSIONS, PREVIEW_SUFFIXES
from .path_utils import check_name, resolve_folder_subdir, resolve_within
try:
    from ..model_identity import civitai_tags
    from ..model_sidecars import COVER_HASH_KEY, backups, file_sha256, find, same_file
except ImportError:
    from model_identity import civitai_tags
    from model_sidecars import COVER_HASH_KEY, backups, file_sha256, find, same_file

RATINGS = ("unknown", "safe", "sensitive", "adult")
LEVELS = {"PG": "safe", "PG13": "sensitive", "R": "sensitive", "X": "adult", "XXX": "adult",
          "SOFT": "sensitive", "MATURE": "sensitive", "EXPLICIT": "sensitive"}
MODES = ("all", "blur", "hide", "sfw", "custom")
CUSTOM = ("sensitive", "adult", "unknown")  # what 「自定义」 decides: show, blur or hide each
MANAGER_NOTE = ".metadata.json"  # what ComfyUI-Lora-Manager keeps beside a model
MAX_RECORD = 4 * 1024 * 1024


def level(raw):
    # Civitai NsfwLevel is a bit mask. A bare boolean never proves an X rating.
    if type(raw) is str:
        key = raw.upper().replace("-", "").strip()
        if not key.isascii() or not key.isdigit() or len(key) > 2:
            return LEVELS.get(key, "unknown")
        raw = int(key)
    if type(raw) is int and 0 < raw < 32:
        return "adult" if raw & 24 else "sensitive" if raw & 6 else "safe"
    return "unknown"


def civitai(data):
    if not isinstance(data, dict):
        return "unknown"
    values = [level(data.get("nsfwLevel")), level(data.get("nsfw"))]
    if data.get("nsfw") is True:
        values.append("sensitive")
    if isinstance(data.get("model"), dict):
        model = data["model"]
        values.append(civitai({k: model.get(k) for k in ("nsfw", "nsfwLevel")}))
    return max(values, key=RATINGS.index)


def example_ratings(record, urls):
    # A link preview skips disallowed URLs. Keep ratings paired by URL, not original index.
    default = civitai(record)
    by_url = {}
    for entry in record.get("images") or []:
        if isinstance(entry, dict) and isinstance(entry.get("url"), str):
            rating = civitai(entry)
            by_url[entry["url"]] = rating if rating != "unknown" else default
    return [by_url.get(url, default) for url in urls]


def custom_choices(mode, value):
    """The custom choices sent with a list (None for the other levels); ValueError when malformed.
    Tolerates optional UI-only `manual` row choice while returning only rating keys."""
    if mode != "custom":
        return None
    if not isinstance(value, dict) or set(value) - set(CUSTOM) - {"manual"} or any(v not in ("show", "blur", "hide") for v in value.values()):
        raise ValueError("custom")
    return {rating: value.get(rating, "show") for rating in CUSTOM}


def visible(mode, rating, custom=None):
    if rating == "safe":
        return True
    if mode == "custom":
        return (custom or {}).get(rating) != "hide"
    if mode == "sfw":
        return False
    return mode != "hide" or rating != "adult"


def stamp(info):
    return f"{info.st_mtime_ns}:{info.st_size}:{info.st_ctime_ns}"


def key(path):
    return hashlib.sha256(os.fsencode(os.path.normcase(os.path.abspath(path)))).hexdigest()


@contextmanager
def database(name, cache=False, create=True):
    # Keep the lock only across a short database operation. Never scan under this lock.
    with sandbox.store_switch_lock:
        home = sandbox.home(sandbox.real_user_directory())
        folder = resolve_within(home, "anomalous", *(["cache"] if cache else []))
        path = resolve_within(folder, name + ".sqlite")
        if not create and not os.path.isfile(path):
            yield None
            return
        os.makedirs(folder, exist_ok=True)
        with closing(sqlite3.connect(path, timeout=2)) as db, db:
            yield db


def marks(keys=None):
    with database("media-marks", create=False) as db:
        if db is None:
            return {}
        sql = "SELECT id, stamp, rating, tags FROM marks"
        if keys is None:
            rows = db.execute(sql)
        else:
            rows = db.execute(sql + " WHERE id IN (" + ",".join("?" for _ in keys) + ")", list(keys))
        return {k: (version, rating, json.loads(tags)) for k, version, rating, tags in rows}


marks_revision = 0


def write(entries, rating=None, add=(), remove=()):
    global marks_revision
    if rating is not None and rating not in RATINGS:
        raise ValueError("rating")
    for group in (add, remove):
        if not isinstance(group, (list, tuple)) or len(group) > 32 or any(
                not isinstance(tag, str) or not tag.strip() or len(tag) > 48 or not tag.isprintable() for tag in group):
            raise ValueError("tags")
    with database("media-marks") as db:
        db.execute("CREATE TABLE IF NOT EXISTS marks(id TEXT PRIMARY KEY, stamp TEXT, rating TEXT, tags TEXT)")
        db.execute("BEGIN IMMEDIATE")
        for path, version in entries:
            if stamp(os.stat(path)) != version:
                raise ValueError("file changed")
            uid = key(os.path.realpath(path))
            row = db.execute("SELECT rating,tags FROM marks WHERE id=? AND stamp=?", (uid, version)).fetchone()
            old, tags = (row[0], json.loads(row[1])) if row else ("unknown", [])
            tags = sorted((set(tags) | {v.strip() for v in add}) - {v.strip() for v in remove})
            if len(tags) > 32:
                raise ValueError("too many tags")
            value = rating or old
            if value == "unknown" and not tags:
                db.execute("DELETE FROM marks WHERE id=?", (uid,))
            else:
                db.execute("INSERT OR REPLACE INTO marks VALUES(?,?,?,?)", (uid, version, value, json.dumps(tags)))
        marks_revision += 1


def source_rating(source):
    """A Gallery picture's rating as the Gallery shows it: your mark, else what its prompt says."""
    root = os.path.realpath(folder_paths.get_output_directory())
    relative = os.path.relpath(os.path.realpath(source), root)
    if relative.startswith("..") or os.path.isabs(relative):
        return "unknown"
    folder, name = os.path.split(relative.replace(os.sep, "/"))
    return lookup([{"type": "output", "filename": name, "subfolder": folder}])[0].get("rating", "unknown")


def remember_cover(dest, value):
    """The publishing operation knows the exact source. Never guess by example position."""
    if value not in RATINGS or value == "unknown":
        return
    try:
        with database("media-covers") as db:
            db.execute("CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, stamp TEXT, rating TEXT)")
            db.execute("INSERT OR REPLACE INTO sources VALUES(?,?,?)",
                       (key(os.path.realpath(dest)), stamp(os.stat(dest)), value))
    except (OSError, ValueError, sqlite3.Error):
        logging.getLogger(__name__).warning("Could not record cover rating")


def _sources(keys):
    with database("media-covers", create=False) as db:
        if db is None:
            return {}
        sql = "SELECT id, stamp, rating FROM sources WHERE id IN (" + ",".join("?" for _ in keys) + ")"
        return {k: (version, value) for k, version, value in db.execute(sql, keys)}


def _record(folder, path):
    """The JSON object in file `path` of `folder`; {} for one that is too large or holds something else."""
    with open(resolve_within(folder, os.path.relpath(path, folder)), "rb") as stream:
        raw = stream.read(MAX_RECORD + 1)
    data = json.loads(raw) if len(raw) <= MAX_RECORD else None
    return data if isinstance(data, dict) else {}


def _cover_record(path):
    """The model record beside cover `path` and the model's base path, or ({}, "")."""
    folder, name = os.path.split(path)
    if os.path.basename(folder) == ".amb":
        folder = os.path.dirname(folder)
    for suffix in CIVITAI_BACKUP_SUFFIXES + PREVIEW_SUFFIXES + MEDIA_EXTENSIONS:
        if not name.lower().endswith(suffix):
            continue
        base = os.path.join(folder, name[:-len(suffix)])
        sidecar = find(base, ".info") or base + ".civitai.info"
        if not os.path.isfile(sidecar) or os.path.islink(sidecar):
            continue
        return _record(folder, sidecar), base
    return {}, ""


@lru_cache(maxsize=4096)
def _sha256(path, version):
    return file_sha256(path)  # `version` (size and time) makes a changed file hash again


def _scan_cover(cover, base, data):
    """Whether `cover` is still the picture a scan saved: the fingerprint it noted in the record,
    or a copy of Civitai's picture kept aside when you chose your own."""
    noted = data.get(COVER_HASH_KEY)
    try:
        if isinstance(noted, str) and noted and _sha256(cover, stamp(os.stat(cover))) == noted:
            return True
        return any(same_file(cover, kept) for kept in backups(base))
    except OSError:
        return False


def _red_site(data):
    """Civitai marks the model itself as adult (its red site): never a safe cover, whatever one
    example says. The version's level is not this: it sums up every example picture."""
    model = data.get("model") if isinstance(data.get("model"), dict) else {}
    return model.get("nsfw") is True or data.get("nsfw") is True or level(model.get("nsfwLevel")) in ("sensitive", "adult")


def _manager_rating(cover, data):
    """The level ComfyUI-Lora-Manager noted for this very cover, by its file name (0 is unrated).
    Its note is only read. "Safe" is not believed once the picture is newer than the note:
    someone may have put another in its place."""
    folder, name = os.path.split(cover)
    for suffix in PREVIEW_SUFFIXES + MEDIA_EXTENSIONS:
        path = os.path.join(folder, name[:-len(suffix)] + MANAGER_NOTE)
        if not name.lower().endswith(suffix) or not os.path.isfile(path) or os.path.islink(path):
            continue
        note = _record(folder, path)
        noted = str(note.get("preview_url") or "").replace("\\", "/").rsplit("/", 1)[-1]
        value = level(note.get("preview_nsfw_level"))
        if os.path.normcase(noted) != os.path.normcase(name) or value == "unknown":
            break
        if value == "safe":
            version = note.get("civitai")
            if _red_site(data) or isinstance(version, dict) and _red_site(version):
                return "sensitive", "red"
            if os.path.getmtime(cover) > os.path.getmtime(path):
                break
        return value, "manager"
    return "unknown", ""


def _cover_rating(data, cover="", base=""):
    """A cover's level from the model record. The scan saves the first example that has a link
    (scraper.py); while the cover is still that picture, its own level is the answer, and a safe
    one is safe, except on a red-site model, where it is at least sensitive. A cover that was
    replaced, or can't be told apart, has the level ComfyUI-Lora-Manager noted for it, or is
    unrated: you decide, and nothing is guessed for it."""
    images = data.get("images") if isinstance(data.get("images"), list) else []
    first = next((img for img in images if isinstance(img, dict) and img.get("url")), None)
    if first is None or not cover or not _scan_cover(cover, base, data):
        return _manager_rating(cover, data)
    value = civitai(first)
    if value == "safe" and _red_site(data):
        return "sensitive", "red"
    return value, "own"


def resolve(item):
    from .gallery_routes import GALLERY_IMAGE_EXTENSIONS, GALLERY_VIDEO_EXTENSIONS
    from .media_routes import _model_cover
    name = check_name(item["filename"])
    folder = item.get("subfolder") or ""
    if not isinstance(folder, str) or not isinstance(item["type"], str):
        raise ValueError("folder")
    output = item["type"] == "output"
    if output:
        if os.path.splitext(name)[1].lower() not in GALLERY_IMAGE_EXTENSIONS | GALLERY_VIDEO_EXTENSIONS:
            raise ValueError("format")
        directory = resolve_within(folder_paths.get_output_directory(), folder)
    else:
        _, directory = resolve_folder_subdir(item["type"], int(item.get("path_idx", 0)), folder, cover=True)
        if not _model_cover(directory, name):
            raise ValueError("cover")
    path = resolve_within(directory, name)
    if os.path.islink(os.path.join(directory, name)) or not os.path.isfile(path):
        raise ValueError("file")
    return path, output


def lookup(items):
    state = rating_rules.settings()
    gallery = rating_rules.Policy(state)
    models = rating_rules.Policy(state, scope="models")
    veils = media_veils.state()
    entries, outputs, ids = [], {}, {}
    for item in items:
        try:
            path, output = resolve(item)
            uid = key(os.path.realpath(path))
            if output:
                ids[len(entries)] = media_veils.output_id(item.get("subfolder"), item["filename"])
            entries.append((uid, stamp(os.stat(path)), None if output else path))
            if output and path.lower().endswith(".png"):
                outputs[uid] = path
        except (KeyError, TypeError, ValueError, OSError, RecursionError):
            entries.append(("", "", None))
    saved = marks([row[0] for row in entries])
    covers = [uid for uid, _, path in entries if path]
    sources = _sources(covers) if covers else {}
    results, pending = [], []
    for index, (uid, version, path) in enumerate(entries):
        record = saved.get(uid)
        manual, tags = record[1:] if record and record[0] == version else ("unknown", [])
        default, why = "unknown", None
        labels = ()
        if path and manual == "unknown":
            source = sources.get(uid)
            try:
                if source and source[0] == version:
                    default, why = source[1], {"by": "gallery"}
                else:
                    data, base = _cover_record(path)
                    default, reason = _cover_rating(data, path, base)
                    why = {"by": reason} if reason else None
                    if default == "unknown" and reason and models.labels:
                        labels = civitai_tags(data)  # the scan's own cover, which Civitai left unrated
            except (ValueError, OSError, RecursionError):
                pass
        policy = models if path else gallery
        result = policy.apply({"stamp": version, "manual": manual, "tags": tags}, labels, default, why)
        if index in ids and (veil := media_veils.veil_of(ids[index], tags, veils)):
            result["veil"] = veil  # you hid or blurred it yourself: the page covers it whatever the mode
        if index in ids and uid in outputs and result["rating"] == "unknown" and gallery.trie:
            pending.append((uid, outputs[uid], result))
        results.append(result)
    if pending:
        from .gallery_index import rate_batch
        rate_batch(pending, gallery)
    return results


def _apply(data):
    items = data["items"]
    if not isinstance(items, list) or not 1 <= len(items) <= 500:
        raise ValueError("items")
    entries = [(resolve(item)[0], item["stamp"]) for item in items]
    write(entries, data.get("rating"), data.get("add", []), data.get("remove", []))
    return {"ok": True}


async def media_marks(request):
    try:
        data = await request.json()
        if request.path.endswith("/read"):
            items = data["items"]
            if not isinstance(items, list) or not 1 <= len(items) <= 128:
                raise ValueError("items")
            result = await asyncio.to_thread(lookup, items)
        else:
            result = await asyncio.to_thread(_apply, data)
        return web.json_response(result, headers={"Cache-Control": "no-store"})
    except (ValueError, TypeError, KeyError, OSError, sqlite3.Error, RecursionError):
        return web.json_response({"error": "Invalid or changed media"}, status=400)
