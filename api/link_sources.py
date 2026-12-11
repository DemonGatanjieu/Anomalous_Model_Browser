"""What a pasted model-page link points at, for "fill in from a link" (link_fetch.py).

Only the parts of the link are read here, nothing is fetched: link_modelscope.py and
link_civitai.py ask each site's own API, on addresses built from these parts, never the link
itself. Each site is one reader in SITES; another site (Hugging Face, …) is one more reader.

- ModelScope (modelscope.cn, modelscope.ai): /models/{owner}/{name} or /aigc/models/{owner}/{name}, with any page after it
  (/summary, /files, /file/view/…, /resolve/…) and any query.
- Civitai (civitai.com, civitai.red): /models/{id}[/slug][?modelVersionId=V], a version's
  download link (/api/download/models/V) and the API's own /api/v1/models/{id} and
  /api/v1/model-versions/{V}.
Any other web address is kept as the model's source link only ("web").
"""

import re
import urllib.parse

MAX_LINK = 2048
MODELSCOPE_SITES = ("modelscope.cn", "modelscope.ai")
CIVITAI_SITES = ("civitai.com", "civitai.red")
_REPO_PART = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


def on_site(host, sites):
    """Whether `host` is one of `sites` or a subdomain of one."""
    return any(host == site or host.endswith("." + site) for site in sites)


def _modelscope(parsed, host):
    if not on_site(host, MODELSCOPE_SITES):
        return None
    parts = [urllib.parse.unquote(part) for part in parsed.path.split("/") if part]
    if parts[:1] == ["aigc"]:
        parts = parts[1:]
    if len(parts) < 3 or parts[0] != "models" or not all(_REPO_PART.fullmatch(part) for part in parts[1:3]):
        return {"site": "modelscope", "error": "not_model_page"}
    owner, name = parts[1], parts[2]
    domain = "modelscope.ai" if on_site(host, ("modelscope.ai",)) else "modelscope.cn"
    return {"site": "modelscope", "domain": domain, "owner": owner, "name": name,
            "page": f"https://www.{domain}/models/{owner}/{name}"}


def _number(text):
    return int(text) if text and text.isdigit() and 0 < len(text) <= 12 else None


def _civitai(parsed, host):
    if not on_site(host, CIVITAI_SITES):
        return None
    path = parsed.path.rstrip("/")
    query = urllib.parse.parse_qs(parsed.query)
    version = _number((query.get("modelVersionId") or [""])[0])
    model = None
    for pattern, kind in ((r"^/models/(\d+)(?:/[^/]*)?$", "model"), (r"^/api/v1/models/(\d+)$", "model"),
                          (r"^/api/v1/model-versions/(\d+)$", "version"), (r"^/api/download/models/(\d+)$", "version"),
                          (r"^/model-versions/(\d+)$", "version")):
        match = re.match(pattern, path)
        if match:
            if kind == "model":
                model = _number(match.group(1))
            else:
                version = version or _number(match.group(1))
            break
    if not model and not version:
        return {"site": "civitai", "error": "not_model_page"}
    page = f"https://civitai.com/models/{model}" if model else ""
    if page and version:
        page += f"?modelVersionId={version}"
    return {"site": "civitai", "model_id": model, "version_id": version, "page": page}


SITES = (_modelscope, _civitai)


def parse_link(text):
    """What the link names: {"site": "modelscope", domain, owner, name, page} | {"site": "civitai",
    model_id, version_id, page} | {"site": "web", page}; a known site's link that names no model
    page has {"site", "error": "not_model_page"}. None for anything that is not an http(s) link."""
    value = str(text or "").strip()
    if not value or len(value) > MAX_LINK or not re.match(r"^https?://", value, re.IGNORECASE) or re.search(r"\s", value):
        return None
    try:
        parsed = urllib.parse.urlsplit(value)
        host = (parsed.hostname or "").lower().rstrip(".")
        parsed.port  # noqa: B018 - raises ValueError for a port that is not a number
    except ValueError:
        return None
    if not host or "." not in host or parsed.username or parsed.password:
        return None
    for reader in SITES:
        found = reader(parsed, host)
        if found:
            return found
    return {"site": "web", "page": value}


def source_links(values):
    """Validate editor input and keep the first spelling of each distinct model page."""
    if not isinstance(values, list):
        raise ValueError("Invalid source links")
    result, seen = [], set()
    for raw in values:
        if not isinstance(raw, str):
            raise ValueError("Invalid source link")
        url = raw.strip()
        if not url:
            continue
        parsed = parse_link(url)
        if not parsed:
            raise ValueError("Invalid source link")
        key = parsed.get("page") or url
        if key not in seen:
            result.append(url)
            seen.add(key)
    return result


def saved_links(meta):
    extra = meta.get("source_urls")
    values = [meta.get("source_url") or "", *(extra if isinstance(extra, list) else [])]
    return source_links([value for value in values if isinstance(value, str) and parse_link(value)])


def set_links(user, links):
    user["source_urls"] = links
    user["source_url"] = links[0] if links else ""
