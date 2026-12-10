"""What "fill in from a link" keeps beside a model (link_fetch.py), and what it never touches.

- The page's facts become the model's scan record (<model>.info): for Civitai the version
  record a scan would have written, for another site a record of the same shape (name, kind,
  base model, trigger words, description, pictures) without Civitai ids. Either way it carries
  `anomalous_link` (site, page, the fingerprint check) so a later scan that finds nothing on
  Civitai keeps it (scraper.py), and the file's own SHA-256 when it is known.
- The user's layer (<model>.anomalous.json) is theirs: the name, notes and AI note are never
  replaced. Only what the user ticked is done to it: the page as the source link, notes written
  where there are none, the name they gave taken away so the page's shows.
- A picture becomes the cover only when picked, and over a cover the user chose only when that
  is ticked too; the old covers are kept the way a cover upload keeps them (model_media.py).

The fingerprint check (check): the file's SHA-256, when already known (never computed here),
against the SHA-256 of the page's files: "match" (which file), "mismatch", or without one of
them "size" (a file of the page has the same size) or "unknown".
"""

import copy
import os
import tempfile
import time

try:
    from ..model_identity import USER_INFO_SUFFIX, computed_file_identity, normalise_sha256, read_json, sidecar_info
    from ..model_sidecars import COVER_HASH_KEY, backups, is_civitai_cover, note_cover_hash, target
except ImportError:  # loaded outside the package (tests)
    from model_identity import USER_INFO_SUFFIX, computed_file_identity, normalise_sha256, read_json, sidecar_info
    from model_sidecars import COVER_HASH_KEY, backups, is_civitai_cover, note_cover_hash, target
from . import link_guard
from .metadata import clear_metadata_cache, get_metadata
from .model_constants import MEDIA_EXTENSIONS, PREVIEW_SUFFIXES
from .model_match import known_hash
from .model_media import _publish_cover
from .path_utils import atomic_write_json

MAX_NOTES = 5000


class LinkError(Exception):
    """Nothing was saved; args[0]: "mismatch" | "version" | "user_file"."""


def local_state(file_path):
    """What the model has now: its known SHA-256, the user's fields, and its cover."""
    base = os.path.splitext(file_path)[0]
    meta = get_metadata(file_path)
    shown = next((base + suffix for suffix in PREVIEW_SUFFIXES + MEDIA_EXTENSIONS if os.path.isfile(base + suffix)), "")
    return {
        "hash": known_hash(file_path), "size": os.path.getsize(file_path),
        "name": meta.get("name") or "", "custom_name": meta.get("custom_name") or "",
        "custom_notes": meta.get("custom_notes") or "", "ai_note": meta.get("ai_note") or "",
        "source_url": meta.get("source_url") or "", "info_source": meta.get("info_source") or "",
        "cover": bool(shown), "cover_custom": bool(shown) and not is_civitai_cover(shown, base, backups(base)),
    }


def check(local_hash, local_size, files):
    """{"state": "match" | "mismatch" | "size" | "unknown", "file": the page's file it is}."""
    remote = [item for item in files if normalise_sha256(item.get("sha256"))]
    digest = normalise_sha256(local_hash)
    if digest and remote:
        hit = next((item for item in remote if normalise_sha256(item["sha256"]) == digest), None)
        return {"state": "match", "file": hit["name"]} if hit else {"state": "mismatch", "file": remote[0]["name"]}
    same = next((item for item in files if local_size and item.get("size") == local_size), None)
    return {"state": "size", "file": same["name"]} if same else {"state": "unknown", "file": ""}


def chosen_key(found, local_hash, local_size):
    """The version to show first: the one holding this file, else the one the link names, else the first."""
    for version in found["versions"]:
        if check(local_hash, local_size, version["files"])["state"] == "match":
            return version["key"]
    keys = [version["key"] for version in found["versions"]]
    return found.get("version_key") if found.get("version_key") in keys else (keys[0] if keys else "")


def _page_record(found, version, result):
    """A record of a non-Civitai page in the shape of a scan's."""
    files = [item for item in version["files"] if result["state"] == "match" and item["name"] == result["file"]]
    return {
        "name": version["name"], "baseModel": version["base"], "trainedWords": list(version["trigger"]),
        "description": found["description"],
        "model": {"name": found["name"], "type": found["kind"], "description": found["description"]},
        "images": [{"url": url, "type": "image"} for url in version["images"]],
        "files": [{"name": item["name"], "sizeKB": (item.get("size") or 0) / 1024,
                   "hashes": {"SHA256": item["sha256"].upper()}} for item in files],
    }


def record_for(found, version, result, previous, file_path, local_hash):
    record = copy.deepcopy(found["records"][version["key"]]) if found["site"] == "civitai" else _page_record(found, version, result)
    record["anomalous_link"] = {"site": found["site"], "url": found["page"], "check": result["state"], "at": int(time.time())}
    if normalise_sha256(local_hash):
        record["anomalous_file_identity"] = computed_file_identity(file_path, local_hash)
    previous = previous or {}
    if previous.get(COVER_HASH_KEY):
        record[COVER_HASH_KEY] = previous[COVER_HASH_KEY]  # the cover it has stays known as the site's
    if not record.get("trainedWords") and isinstance(previous.get("anomalous_header_words"), list):
        record["anomalous_header_words"] = previous["anomalous_header_words"]
    return record


def _save_cover(base, data, extension):
    folder = os.path.dirname(base)
    fd, staged = tempfile.mkstemp(prefix=".amb-link-cover-", suffix=".part", dir=folder)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        dest = base + ".preview" + extension
        _publish_cover(base, dest, staged)
        note_cover_hash(base, dest)
    finally:
        if os.path.exists(staged):
            os.remove(staged)


def apply(file_path, found, key, choices, confirmed=False):
    """Keeps version `key` of `found` for the model at `file_path`, as `choices` say: {"cover": a
    picture's index or -1, "replace_cover", "source_url", "notes": text for empty notes, "use_name"}.
    Returns {"check", "cover": "new" | "kept" | "failed" | "none", "user": the fields changed}."""
    version = next((item for item in found["versions"] if item["key"] == key), None)
    if not version:
        raise LinkError("version")
    base = os.path.splitext(file_path)[0]
    user_path = target(base, USER_INFO_SUFFIX)
    if os.path.exists(user_path) and read_json(user_path) is None:
        raise LinkError("user_file")
    local = local_state(file_path)
    result = check(local["hash"], local["size"], version["files"])
    if result["state"] == "mismatch" and not confirmed:
        raise LinkError("mismatch")
    picture, cover = None, "none"
    index = choices.get("cover", -1)
    if isinstance(index, int) and 0 <= index < len(version["images"]):
        if local["cover_custom"] and not choices.get("replace_cover"):
            cover = "kept"
        else:
            try:
                picture = link_guard.get_picture(version["images"][index])
            except (link_guard.Refused, link_guard.Missing, link_guard.Unreachable):
                cover = "failed"
    atomic_write_json(target(base, ".info"), record_for(found, version, result, sidecar_info(base), file_path, local["hash"]))
    if picture:
        try:
            _save_cover(base, *picture)
            cover = "new"
        except (OSError, ValueError):
            cover = "failed"
    user = read_json(user_path) or {"format": 1}
    changed = []
    if choices.get("source_url") and user.get("source_url") != found["page"] and found["page"]:
        user["source_url"] = found["page"]
        changed.append("source_url")
    notes = str(choices.get("notes") or "").strip()[:MAX_NOTES]
    if notes and not str(user.get("custom_notes") or "").strip():
        user["custom_notes"] = notes
        changed.append("custom_notes")
    if choices.get("use_name") and str(user.get("custom_name") or ""):
        user.pop("custom_name", None)
        changed.append("custom_name")
    if changed:
        atomic_write_json(user_path, user)
    clear_metadata_cache()
    return {"check": result, "cover": cover, "user": changed}
