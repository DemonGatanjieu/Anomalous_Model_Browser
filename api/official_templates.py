"""Read-only, lazy catalog of the installed official ComfyUI workflow bundles."""
import importlib
import json
import re
from functools import lru_cache, wraps
from pathlib import Path
from threading import RLock
from urllib.parse import quote

from . import template_dependencies as deps
from .path_utils import resolve_within

NAME = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.-]{0,199}")
MEDIA = (".webp", ".png", ".jpg", ".jpeg")
_LOCK = RLock()


def valid(name):
    if not isinstance(name, str) or not NAME.fullmatch(name) or ".." in name or name.endswith("."):
        raise ValueError("Invalid template name.")
    return name


def _root(package):
    try:
        module = importlib.import_module(package)
        return Path(module.__path__[0]) / "templates"
    except (ImportError, AttributeError, IndexError):
        return None


def _json(path, size=12 << 20):
    with path.open("rb") as source:
        raw = source.read(size + 1)
    if len(raw) > size:
        raise ValueError("Template file is too large.")
    return json.loads(raw)


@lru_cache(maxsize=1)
def package_root():
    for package in ("comfyui_workflow_templates_json", "comfyui_workflow_templates"):
        root = _root(package)
        if root and (root / "index.json").is_file():
            return root
    return None


def _localized(english, chinese, key, fallback=""):
    en = english.get(key) or fallback
    return {"en": en, "zh": chinese.get(key) or en}


@lru_cache(maxsize=2)
def _index(root, version):
    english = _json(Path(resolve_within(root, "index.json")))
    zh = Path(resolve_within(root, "index.zh.json"))
    chinese = _json(zh) if zh.is_file() else []
    translated = {t["name"]: (t, g) for g in chinese for t in g.get("templates", [])}
    rows, categories = {}, {}
    for group in english:
        label = group["title"]
        category = re.sub("[^a-z0-9]+", "-", label.lower()).strip("-")
        for item in group.get("templates", []):
            name = item["name"]
            if not NAME.fullmatch(name) or ".." in name:
                continue
            other, zgroup = translated.get(name, ({}, {}))
            categories[category] = {"id": category, "title": _localized(group, zgroup, "title")}
            title = _localized(item, other, "title", name)
            desc = _localized(item, other, "description")
            tags = _localized(item, other, "tags", [])
            models = list(dict.fromkeys([*(item.get("models") or []), *(other.get("models") or [])]))
            rows[name] = {"name": name, "category": category, "title": title, "description": desc, "tags": tags,
                          "models": models, "openSource": item.get("openSource"),
                          "thumb": "/anomalous/official_templates/thumb?name=" + quote(name),
                          "_search": " ".join([name, *title.values(), *desc.values(), *tags["en"], *tags["zh"], *models]).casefold()}
    return rows, list(categories.values())


def _stamp(path):
    stat = path.stat()
    return stat.st_mtime_ns, stat.st_size


def catalog():
    root = package_root()
    if root is None:
        return {}, []
    zh = root / "index.zh.json"
    return _index(root, (_stamp(root / "index.json"), _stamp(zh) if zh.is_file() else None))


def entry(name):
    valid(name)
    row = catalog()[0].get(name)
    if row is None:
        raise FileNotFoundError("Unknown official template.")
    return row


def workflow(name):
    entry(name)
    return _json(Path(resolve_within(package_root(), name + ".json")))


@lru_cache(maxsize=2048)
def _requirements(path, stamp):
    return deps.inspect(_json(path))


def requirements(name):
    # Only catalog IDs reach here. A direct package child can be checked with lstat;
    # avoid resolving every parent directory for every row on every warm list request.
    path = package_root() / (valid(name) + ".json")
    if path.is_symlink():
        path = Path(resolve_within(package_root(), path.name))
    with _LOCK:
        return _requirements(path, _stamp(path))


def public(row, lang):
    return {**{k: v for k, v in row.items() if not k.startswith("_")},
            "display_title": row["title"][lang], "display_description": row["description"][lang]}


def detail(name):
    row = entry(name)
    graph = workflow(name)
    report = deps.Environment().report(deps.inspect(graph), row["openSource"] is False)
    return {**public(row, "en"), **report, "workflow": graph}


def listing(category="", q="", lang="en", hide_paid=True, only_runnable=False, offset=0, limit=30):
    if lang not in ("en", "zh") or not 0 <= offset or not 1 <= limit <= 100:
        raise ValueError("Expected lang zh/en, offset >= 0, and limit 1..100.")
    rows, categories = catalog()
    terms = q.casefold().split()
    env = deps.Environment()
    total, items, skipped = 0, [], 0
    for row in rows.values():
        if category and row["category"] != category or not all(term in row["_search"] for term in terms):
            continue
        paid = row["openSource"] is False
        if paid and (hide_paid or only_runnable):
            continue
        try:
            status = "paid_api" if paid else env.report(requirements(row["name"]), False)["status"]
        except (FileNotFoundError, ValueError, KeyError, TypeError):
            skipped += 1
            continue
        if hide_paid and status == "paid_api" or only_runnable and status != "ready":
            continue
        if offset <= total < offset + limit:
            items.append({**public(row, lang), "status": status})
        total += 1
    return {"available": package_root() is not None, "total": total, "categories": categories, "items": items, "skipped": skipped}


def thumbnail(name):
    entry(name)
    try:
        from comfyui_workflow_templates import get_asset_path, get_template_entry
        record = get_template_entry(name)
    except (ImportError, KeyError):
        record = None
    if record:
        for asset in record.assets:
            filename = asset.filename
            if not NAME.fullmatch(filename) or not filename.lower().endswith(MEDIA):
                continue
            bundle = asset.bundle or record.bundle
            if not re.fullmatch(r"media-[a-z0-9-]+", bundle):
                continue
            root = _root("comfyui_workflow_templates_" + bundle.replace("-", "_"))
            if root is None:
                continue
            safe = Path(resolve_within(root, filename))
            try:
                actual = Path(get_asset_path(name, filename)).resolve()
            except (FileNotFoundError, KeyError):
                continue
            if actual == safe and safe.is_file():
                return safe
    for suffix in MEDIA:
        for stem in (name + "-1", name):
            path = Path(resolve_within(package_root(), stem + suffix))
            if path.is_file():
                return path
    raise FileNotFoundError("No installed thumbnail.")


NOT_READY_SHOWN = 3
NOT_READY_NOTE = ("Not ready here: open_workflow opens one anyway, then download_missing_models gets its models; "
                  "missing nodes come from ComfyUI-Manager. The ready ones are in official; query 'official:' lists them all.")
ALL_READY = "list_workflows(query='official:') lists every ready one, 'official:<words>' searches them"
ALL_OFFICIAL = {"official", "official templates", "templates", "官方", "官方模板", "模板"}  # the word alone: list them


def not_ready(term, ready_total):
    """The free templates matching `term` that cannot run here yet, for an AI asked what one lacks:
    {total, templates: [{name, title, status, lacks}], more, note}, a few named and only with a search word (more:
    how many of the total are not named, as an exam AI took the three named for all four); {} when none."""
    found = listing(q=term, limit=100)
    total = found["total"] - ready_total
    if total <= 0:
        return {}
    env, shown = deps.Environment(), []
    for row in (item for item in found["items"] if term.strip() and item["status"] != "ready"):
        report = env.report(requirements(row["name"]), False)
        lacks = report["missing_nodes"][:3] + [f"{m['filename']} ({m['directory']})" for m in report["missing_models"][:3]]
        shown.append({"name": "official:" + row["name"], "title": row["display_title"], "status": row["status"], "lacks": lacks})
        if len(shown) == NOT_READY_SHOWN:
            break
    more = {"more": total - len(shown)} if shown and total > len(shown) else {}
    return {"not_ready": {"total": total, **({"templates": shown} if shown else {}), **more, "note": NOT_READY_NOTE}}


def counts():
    """For list_workflows without a search word: {official_templates: {ready, not_ready, how}}, {} when not installed."""
    ready = listing(only_runnable=True, limit=1)
    if not ready["available"]:
        return {}
    return {"official_templates": {"ready": ready["total"], "not_ready": listing(limit=1)["total"] - ready["total"],
                                   "how": ALL_READY}}


def with_official(saved):
    """Keep exact and default saved-workflow results stable. Add bounded discovery on search: the ready
    templates, and how many others match and what a few of them lack (an exam AI, told only of ready
    ones, could not tell "no SDPose template" from "SDPose templates lacking models")."""
    @wraps(saved)
    def search(query="", limit=20, *, exact_name=False):
        from .mcp_tools import _limit
        if str(query).strip().casefold() in ALL_OFFICIAL:  # an exam AI asked for "official" and was told of none
            query = "official:"
        explicit = str(query).startswith("official:")
        if not explicit:
            answer = saved(query, limit, exact_name=exact_name)
            if exact_name:
                return answer
            if not str(query).strip():  # an exam AI listed everything, saw no templates, and searched word by word
                return {**answer, **counts()}
        term = query.partition(":")[2] if explicit else query
        # Asked for by name ("official:"), up to the limit; beside saved workflows, five at most.
        hits = listing(q=term, only_runnable=True, limit=_limit(limit) if explicit else min(5, _limit(limit)))
        cards = [{"name": "official:" + r["name"], "title": r["display_title"], "status": "ready"} for r in hits["items"]]
        lacking = not_ready(term, hits["total"])
        if explicit:
            return {"total_matches": hits["total"], "workflows": cards, **lacking}
        # Always there once the templates are installed, [] too: an exam AI that never saw the key told the user none ran.
        return {**answer, **({"official": cards} if hits["available"] else {}), **lacking}
    return search
