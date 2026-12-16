"""Fill in a model's information from a link to its page (ModelScope, Civitai), for the scan
page's unmatched list, an unmatched model's details and the model editor's source link.

- POST /anomalous/link_fetch/preview {type, path_idx, subfolder, filename, url}: what the page
  says (link_sources → link_modelscope / link_civitai), each version's fingerprint check and what
  the model has now (link_record.local_state); nothing is saved. A link to another site answers
  {"site": "web"}: it can only be kept as the source link (the editor does that).
- GET /anomalous/link_fetch/picture?token&version&index: one of that preview's pictures, fetched
  through link_guard. Only pictures of a preview made here, never an address the page sends.
- POST /anomalous/link_fetch/apply {…the model, token, version, choices, confirmed}: keeps it
  (link_record.apply). A version whose files have another fingerprint is kept only `confirmed`.

Previews are kept a while in memory (TTL, MAX_KEPT), so applying one fetches nothing again but
the picture picked. Both POSTs and the picture call the web: this computer only (local_guard.py).
"""

import asyncio
import os
import secrets
import threading
import time
from urllib.parse import urlencode

from .model_constants import is_model_file

from aiohttp import web

from . import link_civitai, link_guard, link_modelscope, link_record
from .media_ratings import example_ratings
from .link_sources import parse_link
from .link_text import plain_of
from .utils import model_file_within, require_filename, resolve_folder_subdir

TTL = 30 * 60
MAX_KEPT = 16
MAX_SHOWN_TEXT = 1500
READERS = {"modelscope": link_modelscope.fetch, "civitai": link_civitai.fetch}
_kept = {}  # token -> (time, model path, found)
_lock = threading.Lock()


def _keep(file_path, found):
    token = secrets.token_urlsafe(12)
    now = time.time()
    with _lock:
        for old in [key for key, (at, _path, _found) in _kept.items() if now - at > TTL]:
            _kept.pop(old, None)
        while len(_kept) >= MAX_KEPT:
            _kept.pop(min(_kept, key=lambda key: _kept[key][0]), None)
        _kept[token] = (now, file_path, found)
    return token


def _kept_preview(token):
    with _lock:
        entry = _kept.get(str(token or ""))
    return entry if entry and time.time() - entry[0] <= TTL else None


def _model_path(data):
    """The model file the request names; ValueError when it names none."""
    index = data.get("path_idx", 0)
    index = int(index) if isinstance(index, str) and index.isdecimal() else index
    if type(index) is not int:
        raise ValueError("path_idx")
    _base, folder = resolve_folder_subdir(data.get("type", "checkpoints"), index, data.get("subfolder", "/"))
    path = model_file_within(folder, require_filename(data.get("filename")))
    if not is_model_file(path) or not os.path.isfile(path):
        raise ValueError("missing")
    return path


def _error(code, status=400, **extra):
    return web.json_response({"status": "error", "error": code, **extra}, status=status)


def _shown(token, found, local):
    """The preview as the page draws it: no records, pictures as this server's addresses."""
    versions = []
    for version in found["versions"]:
        pictures = ["/anomalous/link_fetch/picture?" + urlencode({"token": token, "version": version["key"], "index": i})
                    for i in range(len(version["images"]))]
        versions.append({**{key: version[key] for key in ("key", "name", "base", "trigger")}, "images": pictures,
                         "ratings": example_ratings(found.get("records", {}).get(version["key"], {}), version["images"]),
                         "check": link_record.check(local["hash"], local["size"], version["files"])})
    text = " ".join(plain_of(found["description"]).split())
    return {
        "status": "success", "token": token, "site": found["site"], "page": found["page"], "name": found["name"],
        "kind": found["kind"], "hint": found["hint"], "text": text[:MAX_SHOWN_TEXT], "more": len(text) > MAX_SHOWN_TEXT,
        "versions": versions, "chosen": link_record.chosen_key(found, local["hash"], local["size"]),
        "local": {key: value for key, value in local.items() if key != "hash"} | {"hash_known": bool(local["hash"])},
    }


async def api_preview(request):
    try:
        data = await request.json()
        file_path = await asyncio.to_thread(_model_path, data)
    except (ValueError, KeyError, TypeError, AttributeError):
        return _error("model")
    link = parse_link(data.get("url"))
    if not link:
        return _error("not_link")
    if link["site"] == "web":
        return web.json_response({"status": "success", "site": "web", "page": link["page"]})
    if link.get("error"):
        return _error(link["error"], site=link["site"])
    try:
        found = await asyncio.to_thread(READERS[link["site"]], link)
        local = await asyncio.to_thread(link_record.local_state, file_path)
    except link_guard.Missing:
        return _error("missing", 404, site=link["site"])
    except link_guard.Refused as error:
        return _error("refused", why=str(error.args[0] if error.args else ""))
    except link_guard.Unreachable as error:
        return _error("unreachable", 502, why=str(error.args[0] if error.args else "other"), site=link["site"])
    if not found["versions"]:
        return _error("missing", 404, site=link["site"])
    return web.json_response(_shown(_keep(file_path, found), found, local))


async def api_picture(request):
    entry = _kept_preview(request.query.get("token"))
    version = next((item for item in entry[2]["versions"] if item["key"] == request.query.get("version")), None) if entry else None
    index = request.query.get("index", "")
    if not version or not index.isdigit() or int(index) >= len(version["images"]):
        return web.Response(status=404)
    try:
        data, extension = await asyncio.to_thread(link_guard.get_picture, version["images"][int(index)])
    except (link_guard.Refused, link_guard.Missing, link_guard.Unreachable) as error:
        if request.query.get("preview") == "1":
            return web.json_response({"unavailable": str(error.args[0]) if error.args else "read"})
        return web.Response(status=502)
    kind = {".jpg": "jpeg"}.get(extension, extension[1:])
    return web.Response(body=data, content_type=("video/" if extension in (".mp4", ".webm") else "image/") + kind, headers={"Cache-Control": "private, max-age=600"})


async def api_apply(request):
    try:
        data = await request.json()
        file_path = await asyncio.to_thread(_model_path, data)
    except (ValueError, KeyError, TypeError, AttributeError):
        return _error("model")
    entry = _kept_preview(data.get("token"))
    if not entry:
        return _error("expired", 410)
    if os.path.normcase(entry[1]) != os.path.normcase(file_path):
        return _error("model")
    choices = data.get("choices") if isinstance(data.get("choices"), dict) else {}
    try:
        result = await asyncio.to_thread(link_record.apply, file_path, entry[2], str(data.get("version") or ""),
                                         choices, data.get("confirmed") is True)
    except link_record.LinkError as error:
        return _error(error.args[0], 409 if error.args[0] == "mismatch" else 400)
    except (OSError, ValueError) as error:
        return _error("write", 500, why=str(error))
    return web.json_response({"status": "success", **result})


async def api_clear(request):
    try:
        path = await asyncio.to_thread(_model_path, await request.json())
        await asyncio.to_thread(link_record.clear_fetched, path)
    except (ValueError, KeyError, TypeError, AttributeError):
        return _error("model")
    except OSError:
        return _error("write", 500)
    return web.json_response({"status": "success"})


def register_routes(app):
    app.router.add_post("/anomalous/link_fetch/clear", api_clear)
    app.router.add_post("/anomalous/link_fetch/preview", api_preview)
    app.router.add_get("/anomalous/link_fetch/picture", api_picture)
    app.router.add_post("/anomalous/link_fetch/apply", api_apply)
