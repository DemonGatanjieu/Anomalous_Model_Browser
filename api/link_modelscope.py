"""A ModelScope model page, for "fill in from a link" (link_fetch.py), through its public API
(no login, no key): GET /api/v1/models/{owner}/{name} on the link's site (modelscope.cn or
modelscope.ai; the other one when the first does not know it).

What is read (read_record, no network): the name (ChineseName, else Name), the kind (AigcType),
the base model (the version's or the page's SubVisionFoundation, put in AMB's words when it is a
known one), the trigger words (TriggerWords, else a version's triggerWords), the description and
read-me (link_text.html_of), the line giving a weight, and per version of MuseInfo its name and
pictures (coverImages). The files and their SHA-256 come from ModelInfos; when it has none, from
/repo/files?Revision=master. A version is given the files whose names hold its name.
"""

import json
import urllib.parse

from . import link_guard
from .link_text import html_of, weight_hint

MODEL_FILES = (".safetensors", ".ckpt", ".pt", ".pth", ".bin", ".gguf", ".sft")
MAX_VERSIONS = 30
MAX_PICTURES = 12
# ModelScope's names of base models -> AMB's (Civitai's) names; others are shown as ModelScope says.
BASES = (
    ("FLUX1_SCHNELL", "Flux.1 S"), ("FLUX1_DEV", "Flux.1 D"), ("SD_XL", "SDXL 1.0"), ("SDXL", "SDXL 1.0"),
    ("SD_1_5", "SD 1.5"), ("SD_15", "SD 1.5"), ("ILLUSTRIOUS", "Illustrious"), ("PONY", "Pony"), ("NOOB", "NoobAI"),
    ("QWEN_IMAGE_2_1", "Qwen 2.1"), ("QWEN_IMAGE", "Qwen"), ("Z_IMAGE", "Z-Image"), ("KREA", "Krea 2"),
)


def _json_value(value, default):
    """ModelScope keeps some fields as JSON inside a string."""
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return default
    return value if value is not None else default


def _words(value):
    words = _json_value(value, [])
    if isinstance(words, str):
        words = [words]
    if not isinstance(words, list):
        return []
    found = []
    for word in words:
        clean = str(word or "").strip()
        if clean and clean not in found:
            found.append(clean[:200])
    return found[:20]


def base_name(code, said=""):
    """AMB's name of a ModelScope base model code ("FLUX1_DEV"), else what the page says."""
    upper = str(code or "").upper()
    for mark, name in BASES:
        if upper.startswith(mark):
            return name
    return str(said or code or "").strip()[:80]


def _files(info):
    files = []
    for group in (_json_value(info, {}) or {}).values():
        for item in (group or {}).get("files") or [] if isinstance(group, dict) else []:
            if isinstance(item, dict) and str(item.get("name", "")).lower().endswith(MODEL_FILES):
                files.append({"name": str(item["name"]), "sha256": str(item.get("sha256") or "").lower(), "size": item.get("size") or 0})
    return files


def repo_files(data):
    """The model files of a /repo/files answer."""
    listed = ((data or {}).get("Data") or {}).get("Files") or []
    return [{"name": str(item.get("Name") or item.get("Path")), "sha256": str(item.get("Sha256") or "").lower(), "size": item.get("Size") or 0}
            for item in listed if isinstance(item, dict) and item.get("Type") == "blob"
            and str(item.get("Name") or item.get("Path") or "").lower().endswith(MODEL_FILES)]


def _pictures(version):
    urls = [str((item or {}).get("url") or "") for item in version.get("coverImages") or [] if isinstance(item, dict)]
    return [url for url in urls if link_guard.allowed(url, "picture")][:MAX_PICTURES]


def read_record(record, link, files=None):
    """The page in AMB's words: {site, page, name, kind, description, hint, versions: [{key, name,
    base, trigger, images, files}]}."""
    muse = _json_value(record.get("MuseInfo"), {}) or {}
    attributes = _json_value(record.get("AigcAttributes"), {}) or {}
    files = files if files is not None else _files(record.get("ModelInfos"))
    page_code = record.get("SubVisionFoundation") or attributes.get("SubVisionFoundation") or muse.get("stableDiffusionSubVersion")
    page_base = base_name(page_code, muse.get("stableDiffusionSubVersionDesc") or _first_base(record.get("BaseModel")))
    page_words = _words(record.get("TriggerWords"))
    readme = str(record.get("ReadMeContent") or "")
    description = str(record.get("Description") or "")
    covers = [{"url": item} if isinstance(item, str) else item for item in record.get("CoverImages") or []]
    page_covers = _pictures({"coverImages": covers})
    versions = []
    for version in (muse.get("versions") or [])[:MAX_VERSIONS]:
        if not isinstance(version, dict):
            continue
        about = version.get("modelVersion") if isinstance(version.get("modelVersion"), dict) else {}
        name = str(about.get("showName") or about.get("versionName") or "").strip()[:120]
        own = [item for item in files if name and name.lower() in item["name"].lower()]
        versions.append({
            "key": str(version.get("id") or len(versions)), "name": name,
            "base": base_name(version.get("stableDiffusionSubVersion"), version.get("stableDiffusionSubVersionDesc")) or page_base,
            "trigger": page_words or _words(about.get("triggerWords")),
            "images": list(dict.fromkeys(_pictures(version) + page_covers))[:MAX_PICTURES], "files": own or files,
        })
    if not versions:
        versions.append({"key": "page", "name": "", "base": page_base, "trigger": page_words,
                         "images": page_covers, "files": files})
    return {
        "site": "modelscope", "page": link["page"],
        "name": str(record.get("ChineseName") or record.get("Name") or link["name"]).strip()[:200],
        "kind": str(record.get("AigcType") or muse.get("model", {}).get("modelType") or "").strip()[:40],
        "description": html_of("\n\n".join(text for text in (description, readme) if text.strip())),
        "hint": weight_hint(description, readme),
        "versions": versions,
    }


def _first_base(value):
    listed = value if isinstance(value, list) else [value]
    return str(listed[0]).rsplit("/", 1)[-1] if listed and listed[0] else ""


def fetch(link):
    """The page `link` (link_sources.parse_link) names. link_guard's Missing / Unreachable / Refused."""
    owner, name = urllib.parse.quote(link["owner"]), urllib.parse.quote(link["name"])
    domains = [link["domain"]] + [domain for domain in ("modelscope.cn", "modelscope.ai") if domain != link["domain"]]
    missing = None
    for domain in domains:
        try:
            answer = link_guard.get_json(f"https://www.{domain}/api/v1/models/{owner}/{name}")
        except link_guard.Missing as error:
            missing = error
            continue
        record = answer.get("Data")
        if not isinstance(record, dict) or answer.get("Code") not in (200, None):
            missing = link_guard.Missing(404)
            continue
        files = _files(record.get("ModelInfos"))
        if not files:
            try:
                files = repo_files(link_guard.get_json(f"https://www.{domain}/api/v1/models/{owner}/{name}/repo/files?Revision=master"))
            except (link_guard.Missing, link_guard.Unreachable):
                files = []
        return read_record(record, link, files)
    raise missing or link_guard.Missing(404)
