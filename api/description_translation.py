"""The model details' "Translate" (web/modules/ui_detail.js): its author's text from Civitai in the window's
language, paragraph by paragraph through the providers prompts use (translation_routes.translate_chain: DeepL
with a saved key, Google, MyMemory), a few at a time. A long paragraph goes in pieces cut at sentences; a piece
none of them takes is cut again into ones MyMemory takes. What came back is kept in user/anomalous/translations,
a file per text and language named by their hash, so the same text opens translated at once and offline, and
nothing is written beside the models; the newest MAX_KEPT stay. Also the prompts on a workflow's page
(web/modules/ui_prompt_meaning.js), by the provider the user chose. POST /anomalous/translate_description
{paragraphs: [text], target, provider ("auto"), kept_only (only what is kept: paragraphs [] when it is not, nothing
is sent), fresh (translated once more, in place of the kept one)} -> {paragraphs, engine, kept} or {error, engine, code}."""

import asyncio
import hashlib
import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor

from aiohttp import web

from . import ai_tasks, translation_routes
from .path_utils import atomic_write_json

MAX_PARAGRAPHS = 400
MAX_CHARS = 30000
MAX_KEPT = 2000  # files
PIECE = 1500  # characters a free provider takes in one go
SMALL = 450  # what MyMemory takes
WORKERS = 4
TARGETS = ("zh-CN", "en")
SENTENCE = re.compile(r"(?<=[.!?。！？])\s+")


def _folder():
    return os.path.join(os.path.dirname(ai_tasks.tasks_dir()), "translations")


def _key(paragraphs, target):
    return hashlib.sha256(("\n".join([target, *paragraphs])).encode("utf-8")).hexdigest()[:32]


def _kept(key):
    try:
        with open(os.path.join(_folder(), f"{key}.json"), encoding="utf-8") as source:
            data = json.load(source)
        return data if isinstance(data, dict) and isinstance(data.get("paragraphs"), list) else None
    except (OSError, ValueError):
        return None


def _cut(text, size):
    """Where a sentence over `size` is cut: after a comma or a space of its second half, so that no word is; else at `size`."""
    return next((at + 1 for at in (text.rfind(mark, size // 2, size) for mark in ",，、 ") if at >= 0), size)


def pieces(text, size):
    """`text` cut at sentence ends (or, past that, at a comma or a space) into pieces of at most `size` characters."""
    out, now = [], ""
    for sentence in SENTENCE.split(text):
        while len(sentence) > size:
            out += [now] if now else []
            at = _cut(sentence, size)
            out.append(sentence[:at].strip())
            sentence, now = sentence[at:].strip(), ""
        if now and len(now) + 1 + len(sentence) > size:
            out.append(now)
            now = sentence
        else:
            now = f"{now} {sentence}".strip()
    return out + ([now] if now else [])


def _join(parts, target):
    return ("" if target == "zh-CN" else " ").join(part.strip() for part in parts)


def _piece(text, target, engines, provider):
    """One piece in `target`, cut smaller for MyMemory when the providers that take long ones did not answer."""
    try:
        if provider == "auto":
            translated, engine, _why = translation_routes.translate_chain(text, target)
        else:
            translated, engine = translation_routes.translate_by(text, target, provider), provider
    except Exception:  # noqa: BLE001 - a piece too long for MyMemory: in small ones
        if len(text) <= SMALL:
            raise
        return _join([_piece(small, target, engines, provider) for small in pieces(text, SMALL)], target)
    engines.add(engine)
    return translated


def _paragraph(text, target, engines, provider):
    return _join([_piece(piece, target, engines, provider) for piece in pieces(text, PIECE)], target)


def _keep(key, answer):
    os.makedirs(_folder(), exist_ok=True)
    atomic_write_json(os.path.join(_folder(), f"{key}.json"), answer)
    with os.scandir(_folder()) as entries:
        files = sorted((entry.stat().st_mtime_ns, entry.path) for entry in entries if entry.name.endswith(".json"))
    for _when, path in files[:-MAX_KEPT]:
        os.remove(path)


def translate(paragraphs, target, provider="auto", kept_only=False, fresh=False):
    """The paragraphs in `target`, kept for next time; raises when a provider answered none."""
    if (not isinstance(paragraphs, list) or not 0 < len(paragraphs) <= MAX_PARAGRAPHS
            or any(not isinstance(item, str) for item in paragraphs)):
        raise ValueError(f"paragraphs is a list of 1 to {MAX_PARAGRAPHS} texts")
    if target not in TARGETS:
        raise ValueError(f"target is one of {', '.join(TARGETS)}")
    if provider not in translation_routes.PROVIDERS:
        raise ValueError(f"provider is one of {', '.join(translation_routes.PROVIDERS)}")
    paragraphs = [item.strip() for item in paragraphs]
    if sum(len(item) for item in paragraphs) > MAX_CHARS:
        raise ValueError(f"The text is over {MAX_CHARS} characters")
    key = _key(paragraphs, target)
    kept = None if fresh else _kept(key)
    if kept:
        return {**kept, "kept": True}
    if kept_only:
        return {"paragraphs": [], "kept": False}
    engines = set()
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        done = list(pool.map(lambda item: _paragraph(item, target, engines, provider) if item else "", paragraphs))
    answer = {"paragraphs": done, "engine": ", ".join(sorted(engines)), "target": target, "at": time.time()}
    _keep(key, answer)
    return {**answer, "kept": False}


async def api_translate_description(request):
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        return web.json_response({"error": "Expected {paragraphs, target}"}, status=400)
    try:
        return web.json_response(await asyncio.to_thread(
            translate, body.get("paragraphs"), body.get("target"), body.get("provider") or "auto",
            body.get("kept_only") is True, body.get("fresh") is True))
    except ValueError as error:
        return web.json_response({"error": str(error)}, status=400)
    except translation_routes.ProviderError as error:
        return web.json_response({"error": str(error)[:300], "engine": error.engine, "code": error.code}, status=502)
    except Exception as error:  # noqa: BLE001 - every provider failed: the page says why, the original stays
        return web.json_response({"error": str(error)[:300] or type(error).__name__}, status=502)
