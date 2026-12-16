"""Typed fields from bounded headers only. No decoder, workflow execution or network."""
from collections import defaultdict
from functools import lru_cache
import re
import struct

from .image_search import _load_json, prompt_nodes, read_png_text, build_record

TEXT = ("positive", "negative")
CATEGORIES = ("models", "loras", "sampler")
FILE_FILTERS = {"models": "modelFiles", "loras": "loraFiles"}
SIZE_FIELDS = ("minWidth", "maxWidth", "minHeight", "maxHeight")
A1111 = re.compile(r"(?:^|,\s*)(Model|Sampler):\s*([^,\n]+)", re.I)
LORA = re.compile(r"<lora:([^:>\n]+)(?::[^>\n]*)?>", re.I)


def dimensions(path):
    try:
        return _size(path)
    except (OSError, ValueError, struct.error, IndexError):
        return None


def _size(path):
    """PNG IHDR, GIF logical screen, WebP canvas, JPEG SOF, AVIF primary image properties."""
    with open(path, "rb") as f:
        head = f.read(32)
        if head[:8] == b"\x89PNG\r\n\x1a\n" and head[12:16] == b"IHDR":
            return struct.unpack(">II", head[16:24])
        if head[:6] in (b"GIF87a", b"GIF89a"):
            return struct.unpack("<HH", head[6:10])
        if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
            if head[12:16] == b"VP8X":
                return tuple(1 + int.from_bytes(head[n:n+3], "little") for n in (24, 27))
            if head[12:16] == b"VP8L" and head[20] == 47:
                value, = struct.unpack("<I", head[21:25])
                return (value & 16383) + 1, ((value >> 14) & 16383) + 1
            if head[12:16] == b"VP8 " and head[23:26] == b"\x9d\x01\x2a":
                return tuple(i & 16383 for i in struct.unpack("<HH", head[26:30]))
        if head[:2] == b"\xff\xd8":
            f.seek(2)
            for _ in range(512):
                if f.tell() > 2**20 or f.read(1) != b"\xff":
                    break
                marker, size = struct.unpack(">BH", f.read(3))
                if size < 2 or marker in (0xda, 0xd9):
                    break
                if 0xc0 <= marker <= 0xcf and marker not in (0xc4, 0xc8, 0xcc):
                    return struct.unpack(">HH", f.read(5)[1:])[::-1]
                f.seek(size - 2, 1)
        if head[4:8] == b"ftyp" and head[8:12] in (b"avif", b"avis"):
            f.seek(0)
            for _ in range(64):
                size, kind = struct.unpack(">I4s", f.read(8))
                if size < 8 or size > 1024 ** 2 or kind == b"mdat":
                    break
                if kind == b"meta":
                    meta = f.read(size - 8)
                    pos = meta.find(b"\0\0\0\x14ispe\0\0\0\0")
                    if pos >= 0:
                        return struct.unpack(">II", meta[pos+12:pos+20])
                    break
                f.seek(size - 8, 1)
    return None


def _link(value):
    if isinstance(value, list) and len(value) == 2 and type(value[0]) in (str, int) and type(value[1]) is int:
        return str(value[0])
    return None


def _prompts(nodes, roots, values):
    # Follow conditioning/text edges only. A disconnected text node has no polarity.
    reached = defaultdict(set)
    for role, starts in roots.items():
        todo = list(starts)
        while todo:
            uid = todo.pop()
            if uid not in nodes or role in reached[uid]:
                continue
            reached[uid].add(role)
            _, fields = nodes[uid]
            for name, value in fields.items():
                if (name in TEXT and name != role) or not name.startswith(("text", "conditioning", role, "string", "value", "prompt")):
                    continue
                if _link(value):
                    todo.append(_link(value))
                elif isinstance(value, str) and name.startswith(("text", "string", "prompt", "value")):
                    values[role].add(value.casefold())


def _workflow_prompt(workflow):
    """Recover only conventional widget layouts when a PNG has no API prompt."""
    if not isinstance(workflow, dict) or not isinstance(workflow.get("nodes"), list):
        return {}
    links = {}
    for link in workflow.get("links") or []:
        if isinstance(link, list) and len(link) >= 3 and type(link[0]) is int:
            links[link[0]] = link[1:3]
    result = {}
    for node in workflow["nodes"]:
        if not isinstance(node, dict):
            continue
        kind = node.get("type")
        if not isinstance(kind, str):
            continue
        inputs = {}
        for slot in node.get("inputs") or []:
            if isinstance(slot, dict) and isinstance(slot.get("name"), str) and type(slot.get("link")) is int:
                inputs[slot["name"]] = links.get(slot["link"])
        widgets = node.get("widgets_values")
        if isinstance(widgets, list) and widgets:
            names = {"CheckpointLoaderSimple": "ckpt_name", "UNETLoader": "unet_name",
                     "LoraLoader": "lora_name", "LoraLoaderModelOnly": "lora_name", "CLIPTextEncode": "text"}
            if kind in names:
                inputs.setdefault(names[kind], widgets[0])
            if kind == "KSampler" and len(widgets) > 4:
                inputs.setdefault("sampler_name", widgets[4])
        result[str(node.get("id"))] = {"class_type": kind, "inputs": inputs}
    return result


def extract(chunks):
    values = {k: set() for k in CATEGORIES + TEXT}
    prompt = _load_json(chunks.get("prompt"))
    if not isinstance(prompt, dict) or not prompt:
        prompt = _workflow_prompt(_load_json(chunks.get("workflow")))
    nodes = {uid: (kind, inputs) for uid, kind, inputs in prompt_nodes(prompt)}
    roots = defaultdict(set)
    for kind, inputs in nodes.values():
        for name, value in inputs.items():
            if name in ("ckpt_name", "unet_name", "diffusion_model") and isinstance(value, str):
                values["models"].add(value)
            if name == "lora_name" and isinstance(value, str):
                values["loras"].add(value)
            if isinstance(value, dict) and value.get("on") is not False and isinstance(value.get("lora"), str):
                values["loras"].add(value["lora"])
            if name == "sampler_name" and isinstance(value, str):
                values["sampler"].add(value)
            if name in TEXT or name == "conditioning" and "guider" in kind.lower():
                role = "positive" if name == "conditioning" else name
                if _link(value):
                    roots[role].add(_link(value))
                elif isinstance(value, str):
                    values[role].add(value.casefold())
    _prompts(nodes, roots, values)
    params = chunks.get("parameters")
    if params:
        body, sep, settings = params.rpartition("\nSteps:")
        pos, _, neg = (body if sep else params).partition("\nNegative prompt:")
        values["positive"].add(pos.strip().casefold())
        values["negative"].add(neg.strip().casefold())
        values["loras"].update(LORA.findall(pos))
        for name, value in A1111.findall(settings if sep else ""):
            values["models" if name.lower() == "model" else "sampler"].add(value.strip())
    return {k: sorted(v) for k, v in values.items()}


# A positive prompt is a hint for review, never a safe/adult verdict. Stay conservative:
# no substring hits inside words, no generic terms such as "skin", no disconnected notes.
_HINT = re.compile(r"(?<![\w-])(?:nsfw|nude|nudity|naked|r-?18\+?|rating[:_ ]explicit)(?![\w-])|全裸|裸体|成人向", re.I)
_NEGATED = re.compile(r"(?:\bno|\bnot|\bwithout|不要|避免|禁止|无)\s*$", re.I)


def prompt_hint(positive):
    for text in positive:
        for hit in _HINT.finditer(text, 0, 65536):
            if not _NEGATED.search(text[max(0, hit.start() - 16):hit.start()]):
                return True
    return False


@lru_cache(maxsize=4096)
def file_hint(path, stamp):
    # Independent viewers need only a boolean. The version belongs in the key.
    try:
        return prompt_hint(extract(read_png_text(path))["positive"])
    except (OSError, ValueError, TypeError, RecursionError, IndexError):
        return False


def read(path):
    facts, text = {}, {}
    try:
        size = dimensions(path)
        if size and all(size):
            facts["width"], facts["height"] = size
        if path.lower().endswith(".png"):
            chunks = read_png_text(path)
            text = build_record(path, chunks)
            facts["modelHashes"] = sorted(h for h in text["hashes"] if re.fullmatch("[0-9A-F]{64}", h))[:128]
            values = extract(chunks)
            for k in TEXT:
                text[k] = values.pop(k)
            for k, names in values.items():
                facts[k] = [name.replace("\\", "/") for name in names[:128] if 0 < len(name) <= 512]
    except (ValueError, TypeError, OSError, struct.error, IndexError, RecursionError):
        pass
    return facts, text


def picker_keys(paths):
    """Compare node values as data only. Some A1111 parameters record just the stem."""
    keys = set()
    for path in paths:
        path = path.replace("\\", "/").strip("/").casefold()
        keys.add(path)
        stem, _, ext = path.rpartition(".")
        if stem and ext in ("safetensors", "sft", "ckpt", "pt", "pth", "bin", "gguf"):
            keys.update((stem, stem.rsplit("/", 1)[-1]))
    return keys


def matches(filters, facts, text):
    for length in ("Width", "Height"):
        value = facts.get(length.lower())
        if "min" + length in filters and (not value or value < filters["min" + length]):
            return False
        if "max" + length in filters and (not value or value > filters["max" + length]):
            return False
    if "shape" in filters:
        w, h = facts.get("width"), facts.get("height")
        if not w or not h or ("wide" if w > h else "tall" if w < h else "square") not in filters["shape"]:
            return False
    for k in TEXT + CATEGORIES:
        files = filters.get(FILE_FILTERS.get(k))
        if k not in filters and not files:
            continue
        options = text.get(k, ()) if k in TEXT else facts.get(k, ())
        if files and any(option.casefold().strip("/") in files for option in options):
            continue
        if not any(term in option.casefold() for option in options for term in filters.get(k, ())):
            return False
    return True
