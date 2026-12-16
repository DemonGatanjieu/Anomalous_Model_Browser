"""A Civitai model or version page, for "fill in from a link" (link_fetch.py), through Civitai's
API on whichever of its addresses answers (civitai_client.api_hosts), with the API key when one
is saved (download_sources.civitai_headers), and only through link_guard.

A model link (/models/{id}) reads the model and every version on it; a version link
(?modelVersionId=, a download link) reads that version and then its model, so the other versions
can be picked too. Each version keeps the record a scan would have written for it (`records`,
by version id): link_record.py writes that one, so the model reads as if Civitai had matched it.
"""

try:
    from ..civitai_client import answered, api_hosts
    from ..model_identity import civitai_tags
except ImportError:  # loaded outside the package (tests)
    from civitai_client import answered, api_hosts
    from model_identity import civitai_tags
from . import link_guard
from .download_sources import civitai_headers
from .link_text import plain_of, weight_hint

MAX_VERSIONS = 30
MAX_PICTURES = 12


def ask(path):
    """Civitai's answer at `path` (/api/v1/…). Missing on 404; Unreachable when no address answered."""
    unreachable = None
    for host in api_hosts():
        try:
            data = link_guard.get_json(f"https://{host}{path}", civitai_headers())
        except link_guard.Missing:
            answered(host)
            raise
        except link_guard.Unreachable as error:
            if str(error.args[0] if error.args else "").startswith("http:"):
                raise  # Civitai answered with an error: its other address is the same Civitai
            unreachable = error
            continue
        answered(host)
        return data
    raise unreachable or link_guard.Unreachable("other")


def _pictures(version):
    urls = []
    for image in version.get("images") or []:
        if not isinstance(image, dict) or str(image.get("type") or "image").lower() not in ("image", "video"):
            continue
        url = str(image.get("url") or "")
        if link_guard.allowed(url, "picture"):
            urls.append(url)
    return urls[:MAX_PICTURES]


def _files(version):
    files = []
    for item in version.get("files") or []:
        if isinstance(item, dict) and str(item.get("type") or "Model") == "Model":
            sha = str((item.get("hashes") or {}).get("SHA256") or "").lower()
            files.append({"name": str(item.get("name") or ""), "sha256": sha, "size": int(float(item.get("sizeKB") or 0) * 1024)})
    return files


def _record(version, model):
    """The version as a scan keeps it: the model's name, kind, nsfw flag and description with it."""
    about = dict(version.get("model") or {})
    for key in ("name", "type", "nsfw", "nsfwLevel"):
        if key in model:
            about[key] = model[key]
    description = model.get("description") or about.get("description") or ""
    about["description"] = description
    if isinstance(model.get("tags"), list):
        about["tags"] = civitai_tags(model)
    return {**version, "modelId": version.get("modelId") or model.get("id"), "model": about, "description": description}


def read_model(model, versions=None):
    """The page in AMB's words, as link_modelscope.read_record, plus `records` by version key."""
    versions = [item for item in (versions if versions is not None else model.get("modelVersions") or []) if isinstance(item, dict)]
    records, shown = {}, []
    for version in versions[:MAX_VERSIONS]:
        key = str(version.get("id") or "")
        if not key.isdigit():
            continue
        records[key] = _record(version, model)
        shown.append({"key": key, "name": str(version.get("name") or "")[:120], "base": str(version.get("baseModel") or "")[:80],
                      "trigger": [str(word).strip()[:200] for word in version.get("trainedWords") or [] if str(word).strip()][:20],
                      "images": _pictures(version), "files": _files(version)})
    description = str(model.get("description") or "")
    model_id = model.get("id") or next((record.get("modelId") for record in records.values()), "")
    return {
        "site": "civitai", "page": f"https://civitai.com/models/{model_id}" if model_id else "",
        "name": str(model.get("name") or "").strip()[:200], "kind": str(model.get("type") or "")[:40],
        "description": description,
        "hint": weight_hint(plain_of(description), *(plain_of(version.get("description")) for version in versions[:1])),
        "versions": shown, "records": records,
    }


def fetch(link):
    """The page `link` (link_sources.parse_link) names, and the version it names ("version_key").
    link_guard's Missing / Unreachable / Refused."""
    version = None
    model_id = link.get("model_id")
    if link.get("version_id"):
        version = ask(f"/api/v1/model-versions/{int(link['version_id'])}")
        model_id = version.get("modelId") or model_id
    if model_id:
        try:
            found = read_model(ask(f"/api/v1/models/{int(model_id)}"))
        except link_guard.Missing:
            if not version:
                raise
            found = None
        if found and (not version or str(version.get("id")) in found["records"]):
            found["version_key"] = str(version.get("id")) if version else ""
            return found
    found = read_model(version.get("model") or {}, [version])
    found["version_key"] = str(version.get("id"))
    return found
