"""Bounded fallback metadata scans for output history and library candidates."""
from bisect import insort
from collections import OrderedDict, defaultdict
import json
import os
from pathlib import Path
import stat
import struct
import zlib

from .image_search import PNG_SIGNATURE, prompt_nodes

MAX_TEXT = 4 * 1024 * 1024
MAX_ENTRIES = 500_000
_HISTORY_CACHE = OrderedDict()
MODEL_FIELDS = {"ckpt_name", "lora_name", "unet_name", "vae_name", "clip_name", "model_name"}
PNG_MODELS = {"safetensors", "gguf", "ckpt", "pt", "pt2", "pth", "pkl", "sft", "bin", "onnx", "engine"}
_ASCII_LOWER = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")


def ascii_lower(value):
    return value.translate(_ASCII_LOWER)


def _linked(info):
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & 0x400)


def _entries(root, *, models=False, budget):
    stack = [(Path(root), 0)]
    while stack:
        folder, depth = stack.pop()
        with os.scandir(folder) as entries:
            for entry in entries:
                budget[0] += 1
                if budget[0] > MAX_ENTRIES or depth >= 128:
                    raise ValueError("Directory exceeds traversal limit")
                try:
                    info = entry.stat(follow_symlinks=False)
                    linked = _linked(info)
                    if stat.S_ISDIR(info.st_mode):
                        if not linked and not (models and entry.name == ".amb"):
                            stack.append((Path(entry.path), depth + 1))
                        continue
                    if linked:
                        if not models or not stat.S_ISLNK(info.st_mode):
                            continue
                        info = entry.stat()
                except FileNotFoundError:
                    continue
                if stat.S_ISREG(info.st_mode):
                    yield Path(entry.path), info


def _field(data):
    _, separator, value = data.partition(b"\0")
    if not separator:
        raise ValueError("incomplete PNG text field")
    return value


def _decode_prompt(kind, data):
    if kind == b"zTXt":
        if data[:1] != b"\0":
            raise ValueError("unknown zTXt method")
        compressed, data = True, data[1:]
    elif kind == b"iTXt":
        if data[:2] not in (b"\0\0", b"\x01\0"):
            raise ValueError("invalid iTXt flags")
        compressed, data = bool(data[0]), _field(_field(data[2:]))
    else:
        compressed = False
    if compressed:
        decoder = zlib.decompressobj()
        data = decoder.decompress(data, MAX_TEXT + 1)
        if len(data) > MAX_TEXT:
            raise ValueError("inflated prompt exceeds 4 MiB")
        if not decoder.eof:
            raise ValueError("incomplete compressed PNG text")
    prompt = json.loads(data.decode("utf-8"))
    if not isinstance(prompt, dict):
        raise ValueError("prompt must contain nodes")
    names = set()
    for _, _, inputs in prompt_nodes(prompt):
        for key, value in inputs.items():
            if isinstance(value, dict):
                value = value.get("lora")
            if not isinstance(value, str):
                continue
            name = value.replace("\\", "/").rsplit("/", 1)[-1]
            lower = name.lower()
            if ((key in MODEL_FIELDS or "." in lower and lower.rsplit(".", 1)[-1] in PNG_MODELS)
                    and 0 < len(name.encode()) <= 1024 and not any(c in name for c in "\n\r\0")):
                names.add(lower)
                if len(names) > 4096:
                    raise ValueError("too many model references")
    return frozenset(names)


def _png_refs(path):
    try:
        if path.resolve(strict=True) != path:
            raise ValueError("output moved outside its original path")
        with path.open("rb") as source:
            if source.read(8) != PNG_SIGNATURE:
                raise ValueError("invalid PNG signature")
            for _ in range(8192):
                header = source.read(8)
                if len(header) != 8:
                    raise ValueError("incomplete PNG chunk")
                length, kind = struct.unpack(">I4s", header)
                if kind == b"IEND":
                    return frozenset(), None
                if kind in (b"tEXt", b"zTXt", b"iTXt"):
                    width = min(length, 7)
                    if source.read(width) == b"prompt\0":
                        if length > MAX_TEXT:
                            raise ValueError("PNG prompt exceeds 4 MiB")
                        data = source.read(length - width)
                        if len(data) != length - width:
                            raise ValueError("incomplete PNG chunk")
                        return _decode_prompt(kind, data), None
                    length -= width
                source.seek(length + 4, os.SEEK_CUR)
            raise ValueError("PNG exceeds 8192 chunks")
    except (OSError, ValueError, RecursionError, zlib.error) as error:
        return frozenset(), str(error) if isinstance(error, ValueError) else type(error).__name__


def history_page(root, model, offset, limit, path_filter, adjacent):
    needle = ascii_lower(path_filter.replace("\\", "/"))
    name = model.lower()
    hits, skipped, files, parsed, issue = [], 0, 0, 0, None
    entries = _entries(root, budget=[0]) if root.is_dir() else ()
    for path, info in entries:
        if path.suffix.lower() != ".png":
            continue
        files += 1
        if files > 100_000:
            raise ValueError("Output directory exceeds 100000 PNGs")
        key = path.relative_to(root).as_posix()
        stamp = info.st_mtime_ns
        cache_key = (path, stamp, info.st_size, info.st_ino)
        cached = _HISTORY_CACHE.pop(cache_key, None)
        if cached is None:
            cached = _png_refs(path)
            parsed += 1
        refs, error = cached
        if sum(len(value) + 64 for value in refs) <= 4096:
            _HISTORY_CACHE[cache_key] = cached
            if len(_HISTORY_CACHE) > 4096:
                _HISTORY_CACHE.popitem(last=False)
        if error:
            skipped += 1
            detail = f"{key}: {error}"
            issue = detail if issue is None else min(issue, detail)
        if name in refs and needle in ascii_lower(key):
            hits.append((stamp, key))
    hits.sort(reverse=True)
    if adjacent:
        direction, (stamp, key) = next(iter(adjacent.items()))
        edge = (stamp, key)
        rank = sum(hit > edge if direction == "before" else hit >= edge for hit in hits)
        if direction == "before":
            offset, limit = max(0, rank - limit), min(rank, limit)
        else:
            offset = rank
    chosen = hits[offset:offset + limit]
    images = []
    for stamp, key in chosen:
        subfolder, _, filename = key.rpartition("/")
        images.append({"filename": filename, "subfolder": subfolder, "mtime": stamp / 1e9})
    result = {"images": images, "start": offset, "total": len(hits), "skipped": skipped,
              "issue": issue, "parsed": parsed}
    if chosen:
        result["bounds"] = [f"{stamp}:{key}" for stamp, key in (chosen[0], chosen[-1])]
    return result


def model_candidates(roots, refs, extensions):
    if len(roots) > 256:
        raise ValueError("Invalid library query")
    names = [ref["name"].replace("\\", "/").lower() for ref in refs]
    filters = [ref["filter"].replace("\\", "/").lower() for ref in refs]
    totals, hits = [0] * len(refs), [[] for _ in refs]
    budget = [0]
    for slot, root in enumerate(roots):
        by_name, by_size = defaultdict(set), defaultdict(set)
        for index, ref in enumerate(refs):
            if slot in ref["roots"]:
                by_name[names[index].rsplit("/", 1)[-1]].add(index)
                if ref["size"] is not None:
                    by_size[ref["size"]].add(index)
        if not by_name:
            continue
        for path, info in _entries(root, models=True, budget=budget):
            if path.suffix[1:].lower() not in extensions:
                continue
            named = by_name.get(path.name.lower(), set())
            size = info.st_size
            indexes = named | by_size.get(size, set())
            if not indexes:
                continue
            rel = path.relative_to(root).as_posix()
            normalized = rel.lower()
            for index in indexes:
                if filters[index] not in normalized:
                    continue
                totals[index] += 1
                if refs[index]["size"] not in (None, size):
                    rank = 3
                elif normalized == names[index]:
                    rank = 0
                else:
                    rank = 1 if index in named else 2
                insort(hits[index], (rank, rel, slot, size))
                if len(hits[index]) > 12:
                    hits[index].pop()
    return [{"total": total, "candidates": [{"root": slot, "rel": rel, "bytes": size}
              for _, rel, slot, size in rows]} for total, rows in zip(totals, hits)]
