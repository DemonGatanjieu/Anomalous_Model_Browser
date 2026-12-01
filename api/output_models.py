"""Locate a PNG's recorded model in registered library folders. Hash bytes only on an explicit local request."""
import asyncio
import hashlib
import hmac
import secrets
import json
import logging
import os
from pathlib import PureWindowsPath
from functools import cache
import re
import subprocess
from threading import Lock

from aiohttp import web
import folder_paths

from .engine_model_scan import model_candidates
from .evolution_engine import invoke, native_or
from .metadata import _read_metadata
from .model_catalog import _model_info_for_path
from .model_media import _preview_url_for_model
from .model_constants import MODEL_EXTENSIONS, RESOLVABLE_MODEL_TYPES, is_model_file
from .path_utils import get_folder_root, model_reference_within, resolve_within

CATEGORIES = {
    "checkpoint": ("checkpoints",), "unet": ("diffusion_models", "unet"), "lora": ("loras",),
    "vae": ("vae", "vae_approx"), "text_encoder": ("text_encoders", "clip"),
    "clip_vision": ("clip_vision",), "controlnet": ("controlnet",),
}
HASHABLE = (".safetensors", ".sft", ".gguf")
_hash_gate = Lock()
_receipt_key = secrets.token_bytes(32)
_scan_gate = asyncio.Lock()


def _candidates(refs):
    roots, library, slots = [], [], {}

    @cache
    def category_slots(category):
        ids = []
        for kind in CATEGORIES.get(category, RESOLVABLE_MODEL_TYPES):
            if kind not in folder_paths.folder_names_and_paths:
                continue
            for index, folder in enumerate(folder_paths.get_folder_paths(kind)):
                base = os.path.realpath(folder)
                if not os.path.isdir(base):
                    continue
                alias = {"unet": "diffusion_models", "clip": "text_encoders"}.get(kind, kind)
                key = (alias, os.path.normcase(base))
                if key not in slots:
                    slots[key] = len(roots)
                    roots.append(base)
                    library.append((kind, index, base))
                slot = slots[key]
                if slot not in ids:
                    ids.append(slot)
        return ids

    queries = [{"name": ref["name"], "size": ref["size"], "filter": ref.get("filter", ""),
                "roots": category_slots(ref["category"])} for ref in refs]
    payload = {"op": "model_candidates", "roots": roots, "refs": queries,
               "extensions": [ext[1:] for ext in MODEL_EXTENSIONS]}
    if len(json.dumps(payload)) > 65536:
        raise ValueError("Too many model references for one request")
    matches = native_or(lambda: invoke(payload),
                        lambda: model_candidates(roots, queries, payload["extensions"]))
    for match in matches:
        for hit in match["candidates"]:
            kind, index, base = library[hit.pop("root")]
            hit.update(type=kind, path_idx=index)
            if match["total"] == 1:
                path = model_reference_within(base, hit["rel"])
                hit.update(preview_url=_preview_url_for_model(kind, index, base, path),
                           notes=_read_metadata(path, inspect_header=False)["custom_notes"])
    return matches


async def api_candidates(request):
    try:
        data = await request.json()
        refs = data.get("refs") if isinstance(data, dict) else None
        if not isinstance(refs, list) or len(refs) > 128:
            raise ValueError("Invalid reference list")
        for ref in refs:
            if (not isinstance(ref, dict) or not isinstance(ref.get("name"), str) or
                    not 0 < len(ref["name"]) <= 1024 or not isinstance(ref.get("category"), str)):
                raise ValueError("Invalid model reference")
            hint = ref.get("filter", "")
            if not isinstance(hint, str) or len(hint) > 256:
                raise ValueError("Invalid path filter")
            size = ref.get("size")
            if size is not None and (type(size) is not int or not 0 <= size < 2**53):
                raise ValueError("Invalid model size")
            ref["size"] = size
        async with _scan_gate:
            result = await asyncio.to_thread(_candidates, refs)
        return web.json_response({"matches": result})
    except (ValueError, KeyError):
        return web.json_response({"message": "Invalid library query"}, status=400)
    except FileNotFoundError as error:
        logging.getLogger(__name__).warning("Model lookup failed: %s", error)
        return web.json_response({"message": "Model no longer available"}, status=404)
    except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
        logging.getLogger(__name__).warning("Model lookup failed: %s", error)
        return web.json_response({"message": "Library lookup failed"}, status=503)


def _reserved_part(part):
    if hasattr(os.path, "isreserved"):
        return os.path.isreserved(part)
    return PureWindowsPath(part).is_reserved() or part.endswith((" ", "."))


def _selection(data):
    if not isinstance(data, dict):
        raise ValueError
    kind, index, rel = data.get("type"), data.get("path_idx"), data.get("rel")
    if not isinstance(kind, str) or kind not in RESOLVABLE_MODEL_TYPES or type(index) is not int:
        raise ValueError
    if (not isinstance(rel, str) or not 0 < len(rel) <= 4096 or ":" in rel or "\0" in rel
            or PureWindowsPath(rel).anchor or any(p in ("", ".", "..") for p in rel.replace("\\", "/").split("/"))
            or (os.name == "nt" and any(_reserved_part(part) for part in PureWindowsPath(rel).parts))
            or not is_model_file(rel)):
        raise ValueError
    base = get_folder_root(kind, index)
    path = model_reference_within(base, rel.replace("\\", "/"))
    if not os.path.isfile(path):
        raise FileNotFoundError
    return kind, index, base, path


def _stamp(stat):
    # Windows can report different creation times for the handle and the same path.
    return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns


def _receipt(path, digest, stamp):
    record = json.dumps([os.path.normcase(path), digest, stamp]).encode()
    return hmac.digest(_receipt_key, record, "sha256").hex()


def validate_recipe_pick(pick, category, sha256):
    kind, _, base, path = _selection(pick)
    if kind not in CATEGORIES.get(category, ()) or not path.lower().endswith(HASHABLE):
        raise ValueError("Wrong model category")
    safe = resolve_within(base, os.path.relpath(path, base))
    receipt = pick.get("receipt")
    if not isinstance(receipt, str) or not re.fullmatch(r"[a-f0-9]{64}", receipt):
        raise ValueError("Invalid verification receipt")
    if not hmac.compare_digest(receipt, _receipt(safe, sha256, _stamp(os.stat(safe)))):
        raise ValueError("Model verification expired")
    resolved = folder_paths.get_full_path(kind, pick["rel"])
    if not resolved or not os.path.samefile(resolved, safe):
        raise ValueError("A higher priority library folder contains this filename")


def _inspect(data, verify):
    kind, index, base, path = _selection(data)
    if verify:
        expected = data.get("sha256")
        if not isinstance(expected, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", expected):
            raise ValueError
        if not path.lower().endswith(HASHABLE):
            raise ValueError
        # The file itself must be inside the registered root before reading its bytes.
        safe = resolve_within(base, os.path.relpath(path, base))
        with open(safe, "rb") as stream:
            before = _stamp(os.fstat(stream.fileno()))
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if _stamp(os.stat(path)) != before:
            raise RuntimeError("Model changed while hashing")
        if digest != expected.lower():
            return {"verified": False}
    result = {"verified": verify, "model": _model_info_for_path(kind, index, base, path)}
    if verify:
        result.update(receipt=_receipt(safe, digest, before), widget_value=os.path.relpath(path, base))
    return result


class VerificationBusy(Exception):
    pass


def _verify_selected(data):
    if not _hash_gate.acquire(blocking=False):
        raise VerificationBusy
    try:
        return _inspect(data, True)
    finally:
        _hash_gate.release()


async def api_model(request):
    verify = request.path.endswith("/verify")
    try:
        data = await request.json()
        if verify:
            result = await asyncio.to_thread(_verify_selected, data)
        else:
            result = await asyncio.to_thread(_inspect, data, False)
        return web.json_response(result)
    except VerificationBusy:
        return web.json_response({"message": "Another model is being verified"}, status=429)
    except (KeyError, ValueError):
        return web.json_response({"message": "Invalid model selection"}, status=400)
    except FileNotFoundError:
        return web.json_response({"message": "Model no longer available"}, status=404)
    except (OSError, RuntimeError) as error:
        logging.getLogger(__name__).warning("Model inspection failed: %s", error)
        return web.json_response({"message": "Model could not be checked"}, status=409)
