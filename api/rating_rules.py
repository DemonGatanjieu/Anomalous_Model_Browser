"""Local UI-only rating rules. The Gallery reads prompts, models use Civitai labels."""
import asyncio
import hashlib
import json
import os
import re
import unicodedata

from aiohttp import web

from . import local_guard, sandbox
from .path_utils import atomic_write_json, resolve_within

LEVELS = ("sensitive", "adult")
BUILTIN = {
    "sensitive": ["suggestive", "lingerie", "implied exposure", "revealing clothes", "内衣", "性感"],
    "adult": ["nsfw", "r18", "r-18", "r18+", "r-18+", "rating:explicit", "rating explicit",
              "nude", "nudity", "naked", "explicit nudity", "sex", "porn", "全裸", "裸体", "成人向", "色情"],
}
BASES = {
    "gallery": BUILTIN,
    "models": {
        "sensitive": ["sexy", "lingerie", "swimsuit", "bikini", "suggestive", "cleavage"],
        "adult": ["nsfw", "nude", "nudity", "naked", "porn", "hentai", "sex", "explicit"],
    },
}
DEFAULT = {"enabled": True, "builtin": True, "blocked": [], "sensitive": [], "adult": []}
MAX_BYTES = 1024 * 1024
_WEIGHT = re.compile(r":\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*$")
_NEGATION = re.compile(r"(?<![\w-])(?:no|not|without|avoid|exclude|never|non)(?:\s+|[-:])|不要|没有|避免|禁止|排除|非(?=裸|成人)|无(?=裸|性)")
_TOKEN = re.compile(r"[\u3400-\u9fff]|[^\W_\u3400-\u9fff]+(?:[-:][^\W_\u3400-\u9fff]+)*\+?|[^\w\s]")
_SPLIT = re.compile(r"[,，;\n；]|\b(?:BREAK|AND)\b")
_ADAPTER = re.compile(r"<[^<>\n]{1,256}>")


def normalize(value):
    value = unicodedata.normalize("NFKC", value).casefold().replace("_", " ")
    value = " ".join(value.split()).strip(" ()[]{}")
    return _WEIGHT.sub("", value).strip(" ()[]{}")


def terms(positive):
    """One occurrence per image. Do not index negative conditioning, weights, or adapter names."""
    found = set()
    left = 65536
    for prompt in positive:
        if left <= 0:
            break
        chunk = prompt[:left]
        left -= len(chunk)
        for raw in _SPLIT.split(_ADAPTER.sub(" ", chunk)):
            word = normalize(raw)
            word = _NEGATION.split(word, maxsplit=1)[0].strip(" ()[]{}.!?")
            if not word or "://" in word or not word.isprintable():
                continue
            if len(word) <= 96:
                found.add(word)
            else:
                # Sentences are not tag labels. Retain bounded individual words for rule matching.
                found.update(_TOKEN.findall(word)[:128])
            if len(found) >= 512:
                return sorted(found)[:512]
    return sorted(found)


def directory():
    return resolve_within(sandbox.home(sandbox.real_user_directory()), "anomalous", "content-rules")


def _validate_scope(data):
    if not isinstance(data, dict) or set(data) != set(DEFAULT):
        raise ValueError("rules")
    config = {}
    for flag in ("enabled", "builtin"):
        if type(data[flag]) is not bool:
            raise ValueError(flag)
        config[flag] = data[flag]
    for key in (*LEVELS, "blocked"):
        words = data[key]
        if not isinstance(words, list) or len(words) > 512:
            raise ValueError(key)
        result = set()
        for raw in words:
            if not isinstance(raw, str) or not raw.isprintable() or len(raw) > 128:
                raise ValueError(key)
            word = normalize(raw)
            if not word or len(word) > 96 or "," in word or not _TOKEN.search(word):
                raise ValueError(key)
            result.add(word)
        config[key] = sorted(result)
    # Each custom term belongs to one group. An explicit override replaces its built-in level.
    config["sensitive"] = sorted(set(config["sensitive"]) - set(config["adult"]))
    return config


def validate(data):
    """Also validates restored backups. Upgrade the single prompt list in memory only."""
    if isinstance(data, dict) and set(data) == set(DEFAULT):
        data = {"gallery": data, "models": DEFAULT}
    if not isinstance(data, dict) or set(data) != set(BASES):
        raise ValueError("rule scopes")
    return {name: _validate_scope(data[name]) for name in BASES}


def _load():
    path = resolve_within(directory(), "rules.json")
    try:
        with open(path, "rb") as stream:
            content = stream.read(MAX_BYTES + 1)
        if len(content) > MAX_BYTES:
            raise ValueError("size")
        return validate(json.loads(content))
    except FileNotFoundError:
        return validate(DEFAULT)


def _revision(config):
    body = json.dumps([directory(), config], sort_keys=True).encode()
    return hashlib.sha256(body).hexdigest()


def settings(data=None):
    with sandbox.store_switch_lock:
        config = _load()
        if data is not None:
            if data.get("revision") != _revision(config):
                raise FileExistsError("rules changed")
            scope = data["scope"]
            if scope not in BASES:
                raise ValueError("rule scope")
            config[scope] = _validate_scope(data["config"])
            folder = directory()
            os.makedirs(folder, exist_ok=True)
            atomic_write_json(resolve_within(folder, "rules.json"), config, MAX_BYTES)
        return {"config": config, "base": BASES, "defaults": DEFAULT, "revision": _revision(config)}


class Policy:
    """A per-request snapshot. Re-evaluate cached terms whenever its revision changes."""
    def __init__(self, state=None, scope="gallery"):
        state = state or settings()
        self.revision = state["revision"]
        config = state["config"][scope]
        self.trie = {}
        self.labels = {}
        if not config["enabled"]:
            return
        words = {}
        if config["builtin"]:
            for level in LEVELS:
                words.update((word, level) for word in state["base"][scope][level] if word not in config["blocked"])
        for level in LEVELS:
            words.update((word, level) for word in config[level])
        if scope == "models":
            self.labels = words
            return
        for word, level in words.items():
            branch = self.trie
            for token in _TOKEN.findall(word):
                branch = branch.setdefault(token, {})
            branch[None] = (level, word)

    def match(self, tags):
        """(level, the word that gave it), R18+ first; ("unknown", "") when nothing matches."""
        found = ("unknown", "")
        if self.labels:
            # Match a whole tag: "nsfw" must not match "no nsfw" or part of a style name.
            for tag in tags:
                level = self.labels.get(normalize(tag))
                if level == "adult":
                    return level, normalize(tag)
                if level and found[0] == "unknown":
                    found = (level, normalize(tag))
            return found
        for tag in tags if self.trie else ():
            tokens = _TOKEN.findall(tag)
            for start in range(len(tokens)):
                node = self.trie
                for index in range(start, len(tokens)):
                    node = node.get(tokens[index])
                    if node is None:
                        break
                    if None in node:
                        found = node[None]
                        if found[0] == "adult":
                            return found
        return found

    def classify(self, tags):
        return self.match(tags)[0]

    def apply(self, item, tags=(), source="unknown", why=None):
        """Sets the rating and `why` it is so (your mark, the source's reason, or the word that matched).
        `why` stays on screen only: it never goes into an AI task's context."""
        item.pop("automatic", None)
        item.pop("why", None)
        manual = item.get("manual", "unknown")
        if manual != "unknown":
            item["rating"], item["why"] = manual, {"by": "manual"}
        elif source != "unknown":
            item["rating"] = source
            if why:
                item["why"] = why
        else:
            item["rating"], word = self.match(tags)
            if item["rating"] != "unknown":
                item["automatic"] = True
                item["why"] = {"by": "tag" if self.labels else "prompt", "word": word}
        return item


async def api_rules(request):
    if not local_guard.is_local(request):
        return local_guard.refusal()
    try:
        payload = await request.json()
        if not isinstance(payload, dict):
            raise ValueError()
        result = await asyncio.to_thread(settings, payload or None)
        return web.json_response(result, headers={"Cache-Control": "no-store"})
    except FileExistsError:
        return web.json_response({"error": "conflict"}, status=409)
    except (OSError, KeyError, ValueError, TypeError, RecursionError):
        return web.json_response({"error": "Invalid rules"}, status=400)
