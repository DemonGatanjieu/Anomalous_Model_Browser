"""Search output images by the generation info embedded in them.

Reads only the PNG text chunks before the pixel data (ComfyUI `prompt` /
`workflow`, A1111/Forge `parameters`), caches one small record per file keyed by
its mtime, and matches every query term against it. Terms that look like a
hash also match model SHA256 values recorded in the workflow and, through the
scanned model index, the local model files that carry that hash.
"""

import json
import os
import re
import struct
import threading
import time
import zlib

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_CHUNK_BYTES = 32 * 1024 * 1024
MAX_CACHED_RECORDS = 60_000
MODEL_INDEX_SECONDS = 120
HASH_TERM = re.compile(r"^[0-9a-f]{8,64}$", re.IGNORECASE)
MODEL_FILE = re.compile(r"\.(safetensors|ckpt|pt|pth|bin|sft|gguf)$", re.IGNORECASE)
NUMERIC_KEYS = {"seed", "noise_seed", "steps", "cfg", "denoise", "width", "height"}

_record_cache = {}
_cache_lock = threading.Lock()
_model_index = {"expires": 0, "entries": {}}
_model_index_lock = threading.Lock()


def _decode_text(raw):
    """tEXt is Latin-1 by spec, but ComfyUI/PIL may store UTF-8 bytes in it."""
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("latin-1", "replace")


def _inflate(data, budget):
    decoder = zlib.decompressobj()
    result = decoder.decompress(data, budget + 1)
    if len(result) > budget or not decoder.eof:
        raise ValueError("Invalid or oversized PNG text")
    return result


def read_png_text(path):
    """Text chunks that precede IDAT, as {keyword: text}. Pixel data is never read."""
    chunks = {}
    with open(path, "rb") as handle:
        if handle.read(8) != PNG_SIGNATURE:
            return chunks
        remaining = decoded = MAX_CHUNK_BYTES
        for _ in range(8192):
            header = handle.read(8)
            if len(header) < 8:
                break
            length, kind = struct.unpack(">I4s", header)
            if kind in (b"IDAT", b"IEND") or length > remaining or decoded <= 0:
                break
            remaining -= length
            if kind not in (b"tEXt", b"iTXt", b"zTXt"):
                handle.seek(length + 4, os.SEEK_CUR)
                continue
            data = handle.read(length)
            if len(data) != length:
                break
            handle.seek(4, os.SEEK_CUR)
            try:
                if kind == b"tEXt":
                    key, _, value = data.partition(b"\x00")
                    decoded -= len(value)
                    if decoded >= 0:
                        chunks[key.decode("latin-1")] = _decode_text(value)
                elif kind == b"zTXt":
                    key, _, rest = data.partition(b"\x00")
                    value = _inflate(rest[1:], decoded)
                    decoded -= len(value)
                    chunks[key.decode("latin-1")] = _decode_text(value)
                elif kind == b"iTXt":
                    key, _, rest = data.partition(b"\x00")
                    compressed, rest = rest[0], rest[2:]
                    _, _, rest = rest.partition(b"\x00")  # language tag
                    _, _, text = rest.partition(b"\x00")  # translated keyword
                    value = _inflate(text, decoded) if compressed else text
                    decoded -= len(value)
                    if decoded >= 0:
                        chunks[key.decode("latin-1")] = value.decode("utf-8", "replace")
            except ValueError:
                break
            except (zlib.error, IndexError):
                continue
    return chunks


def _normalise_model_ref(value):
    ref = str(value).replace("\\", "/").strip().lower()
    return {ref, ref.rsplit("/", 1)[-1]}


def prompt_nodes(prompt):
    """Readable nodes from a PNG's API prompt; old or foreign entries can share the same object."""
    for node_id, node in prompt.items():
        if isinstance(node, dict) and isinstance(kind := node.get("class_type"), str):
            inputs = node.get("inputs", {})
            if isinstance(inputs, dict):
                yield node_id, kind, inputs


def build_record(path, chunks=None):
    """Searchable text, recorded model hashes, referenced model files and node types for one image."""
    name = os.path.basename(path)
    texts = [name]
    hashes = set()
    models = set()
    types = set()
    if path.lower().endswith(".png"):
        try:
            if chunks is None:
                chunks = read_png_text(path)
        except OSError:
            chunks = {}
        prompt = _load_json(chunks.get("prompt"))
        if isinstance(prompt, dict):
            for _, kind, inputs in prompt_nodes(prompt):
                texts.append(kind)
                types.add(kind)
                for key, value in inputs.items():
                    if isinstance(value, dict) and isinstance(value.get("lora"), str):
                        value = value["lora"]  # a row of rgthree's Power Lora Loader
                    if isinstance(value, str):
                        texts.append(value)
                        if MODEL_FILE.search(value):
                            models |= _normalise_model_ref(value)
                    elif isinstance(value, (int, float)) and not isinstance(value, bool) and key in NUMERIC_KEYS:
                        texts.append(f"{key}:{value} {value}")
        workflow = _load_json(chunks.get("workflow"))
        extra = workflow.get("extra") if isinstance(workflow, dict) else None
        recorded = extra.get("anomalous_hashes") if isinstance(extra, dict) else None
        if isinstance(recorded, dict):
            for key, entry in recorded.items():
                sha = entry.get("hash") if isinstance(entry, dict) else entry
                if isinstance(sha, str) and sha:
                    hashes.add(sha.upper())
                model_name = str(key).split("_", 1)[-1]
                if MODEL_FILE.search(model_name):
                    models |= _normalise_model_ref(model_name)
        if chunks.get("parameters"):
            texts.append(chunks["parameters"])
    return {"text": "\n".join(texts).lower(), "hashes": hashes, "models": models, "types": types}


def _load_json(raw):
    if not raw:
        return None
    try:
        return json.loads(raw)
    except (ValueError, RecursionError):
        return None


def cached_record(path, mtime=None):
    """Record for one image; `mtime` from the gallery listing avoids a stat per file."""
    if mtime is None:
        try:
            mtime = os.stat(path).st_mtime
        except OSError:
            return None
    key = mtime
    with _cache_lock:
        cached = _record_cache.get(path)
        if cached and cached[0] == key:
            return cached[1]
    if not os.path.isfile(path):
        return None
    record = build_record(path)
    with _cache_lock:
        if len(_record_cache) >= MAX_CACHED_RECORDS:
            _record_cache.clear()
        _record_cache[path] = (key, record)
    return record


def _local_models_for_hash(term):
    """Model file refs whose scanned SHA256 starts with `term` (cached briefly)."""
    # Imported lazily: api.utils re-exports gallery_routes, which imports this module.
    from .model_resolution import collect_model_hash_index

    with _model_index_lock:
        if time.monotonic() >= _model_index["expires"]:
            _model_index["entries"] = collect_model_hash_index()
            _model_index["expires"] = time.monotonic() + MODEL_INDEX_SECONDS
        entries = _model_index["entries"]
    wanted = term.upper()
    refs = set()
    for key, value in entries.items():
        sha = str((value or {}).get("hash") or "").upper()
        if sha and sha.startswith(wanted):
            refs |= _normalise_model_ref(key)
    return refs


def parse_query(query):
    """Search terms: a list keeps each entry as one phrase; a string splits on whitespace."""
    raw = query if isinstance(query, (list, tuple)) else str(query or "").split()
    terms = []
    for term in raw:
        term = " ".join(str(term).lower().split())
        if term and term not in terms:
            terms.append(term)
    return terms


def filter_images(output_dir, images, query):
    """Keep gallery entries whose record matches every term (phrases may contain spaces)."""
    terms = parse_query(query)
    if not terms:
        return images
    hash_refs = {term: _local_models_for_hash(term) for term in terms if HASH_TERM.match(term)}
    matched = []
    for image in images:
        name = image["filename"].lower()
        if all(term in name for term in terms):
            matched.append(image)
            continue
        if not name.endswith(".png"):
            continue  # other formats contribute only their listed filename
        record = cached_record(os.path.join(output_dir, image.get("subfolder", ""), image["filename"]), image.get("mtime"))
        if record is not None and all(_term_matches(term, record, hash_refs) for term in terms):
            matched.append(image)
    return matched


def _term_matches(term, record, hash_refs):
    if term in record["text"]:
        return True
    if term in hash_refs:
        upper = term.upper()
        if any(sha.startswith(upper) for sha in record["hashes"]):
            return True
        return bool(hash_refs[term] & record["models"])
    return False
