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
import time

try:
    from ..model_identity import USER_INFO_SUFFIX, computed_file_identity, normalise_sha256, read_json, sidecar_info
    from ..model_sidecars import COVER_HASH_KEY, backups, is_civitai_cover, target
except ImportError:  # loaded outside the package (tests)
    from model_identity import USER_INFO_SUFFIX, computed_file_identity, normalise_sha256, read_json, sidecar_info
    from model_sidecars import COVER_HASH_KEY, backups, is_civitai_cover, target
from .link_sources import saved_links, set_links, source_links
from . import link_guard
from .metadata import clear_metadata_cache, get_metadata, model_edit_lock
from .model_constants import MEDIA_EXTENSIONS, PREVIEW_SUFFIXES
from .model_match import known_hash
from .model_media import _publish_cover
from .path_utils import file_creation, atomic_write_json, resolve_within

MAX_NOTES = 5000


class LinkError(Exception):
    """Nothing was saved; args[0]: "mismatch" | "version" | "user_file"."""


def local_state(file_path):
    """What the model has now: its known SHA-256, the user's fields, and its cover."""
    base = os.path.splitext(file_path)[0]
    meta = get_metadata(file_path)
    attribution = (sidecar_info(base) or {}).get("anomalous_link")
    active_page = attribution.get("url") if isinstance(attribution, dict) else ""
    shown = next((base + suffix for suffix in PREVIEW_SUFFIXES + MEDIA_EXTENSIONS if os.path.isfile(base + suffix)), "")
    return {
        "hash": known_hash(file_path), "size": os.path.getsize(file_path),
        "name": meta.get("name") or "", "custom_name": meta.get("custom_name") or "",
        "custom_notes": meta.get("custom_notes") or "", "ai_note": meta.get("ai_note") or "",
        "active_page": active_page or meta.get("civitai_url") or "",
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
    for key in ("anomalous_custom_name", "anomalous_custom_notes", "anomalous_source_url"):
        if key in previous:
            record[key] = previous[key]
    if previous.get(COVER_HASH_KEY):
        record[COVER_HASH_KEY] = previous[COVER_HASH_KEY]  # the cover it has stays known as the site's
    if not record.get("trainedWords") and isinstance(previous.get("anomalous_header_words"), list):
        record["anomalous_header_words"] = previous["anomalous_header_words"]
    return record


def _save_cover(base, data, extension, replace_custom, rating):
    folder = os.path.dirname(base)
    fd, staged = file_creation.mkstemp(prefix=".amb-link-cover-", suffix=".part", dir=folder)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        dest = base + ".preview" + extension
        return _publish_cover(base, dest, staged, from_site=True, replace_custom=replace_custom, rating=rating)
    finally:
        if os.path.exists(staged):
            os.remove(staged)


def _side_file(base, suffix):
    path = target(base, suffix)
    folder = os.path.dirname(base)
    resolve_within(folder, os.path.relpath(path, folder))
    if os.path.islink(path):
        raise ValueError("Linked sidecar")
    return path


def apply(file_path, found, key, choices, confirmed=False):
    """Keeps version `key` of `found` for the model at `file_path`, as `choices` say: {"cover": a
    picture's index or -1, "replace_cover", "source_url", "notes": text for empty notes, "use_name"}.
    Returns {"check", "cover": "new" | "kept" | "failed" | "none", "user": the fields changed}."""
    version = next((item for item in found["versions"] if item["key"] == key), None)
    if not version:
        raise LinkError("version")
    base = os.path.splitext(file_path)[0]
    user_path = _side_file(base, USER_INFO_SUFFIX)
    if os.path.exists(user_path) and read_json(user_path) is None:
        raise LinkError("user_file")
    local = local_state(file_path)
    result = check(local["hash"], local["size"], version["files"])
    if result["state"] == "mismatch" and not confirmed:
        raise LinkError("mismatch")
    picture, cover = None, "none"
    reason = ""
    used = None
    index = choices.get("cover", -1)
    if isinstance(index, int) and 0 <= index < len(version["images"]):
        if local["cover_custom"] and not choices.get("replace_cover"):
            cover = "kept"
        else:
            for candidate in [index] + [i for i in range(len(version["images"])) if i != index]:
                try:
                    picture = link_guard.get_picture(version["images"][candidate])
                    used = candidate
                    break
                except (link_guard.Refused, link_guard.Missing, link_guard.Unreachable) as error:
                    if not reason:
                        reason = str(error.args[0]) if error.args else "read"
                    cover = "failed"
    with model_edit_lock:
        return _publish(file_path, found, version, choices, confirmed, local["custom_name"], picture, cover, used, reason)


def _publish(file_path, found, version, choices, confirmed, original_name, picture, cover, used, reason):
    # Re-read after the download. The model, user edits or chosen cover may have changed.
    base = os.path.splitext(file_path)[0]
    info_path, user_path = _side_file(base, ".info"), _side_file(base, USER_INFO_SUFFIX)
    local = local_state(file_path)
    result = check(local["hash"], local["size"], version["files"])
    if result["state"] == "mismatch" and not confirmed:
        raise LinkError("mismatch")
    user = read_json(user_path) if os.path.exists(user_path) else {"format": 1}
    if not isinstance(user, dict):
        raise LinkError("user_file")
    changed = []
    previous = saved_links({**user, "source_url": user.get("source_url") or local["source_url"]})
    links = previous
    if local["active_page"] and local["active_page"] != found["page"]:
        links = saved_links({"source_urls": [*previous, local["active_page"]]})
    if choices.get("source_url") and found["page"]:
        links = source_links([found["page"], *links])
    if links != previous:
        set_links(user, links)
        changed.append("source_url")
    notes = str(choices.get("notes") or "").strip()[:MAX_NOTES]
    if notes and not local["custom_notes"].strip():
        user["custom_notes"] = notes
        changed.append("custom_notes")
    if choices.get("use_name") and user.get("custom_name") == original_name and original_name:
        user.pop("custom_name", None)
        changed.append("custom_name")
    old = read_json(info_path) if os.path.exists(info_path) else None
    if os.path.exists(info_path) and not isinstance(old, dict):
        raise LinkError("user_file")
    record = record_for(found, version, result, sidecar_info(base), file_path, local["hash"])
    atomic_write_json(info_path, record)
    try:
        if changed:
            atomic_write_json(user_path, user)
    except (OSError, ValueError):
        if old is None:
            os.remove(info_path)  # only the record just created here
        else:
            atomic_write_json(info_path, old)
        raise
    if picture:
        try:
            from .media_ratings import example_ratings
            rating = example_ratings(record, version["images"])[used]
            saved = _save_cover(base, *picture, choices.get("replace_cover") is True, rating)
            cover = "new" if saved else "kept"
        except (OSError, ValueError):
            cover, reason = "failed", "write"
    clear_metadata_cache()
    return {"check": result, "cover": cover, "cover_index": used, "cover_reason": reason, "user": changed}


def clear_fetched(file_path):
    """Replace the active external record with the scanner's unmatched state; keep all covers."""
    base = os.path.splitext(file_path)[0]
    with model_edit_lock:
        _clear_record(base, file_path)


def _clear_record(base, file_path):
    info_path = _side_file(base, ".info")
    active = sidecar_info(base)
    if not active:
        active = get_metadata(file_path)
        if active.get("info_source") not in ("link", "civitai"):
            return
    if active.get("id") == -1:
        return
    keep = ("anomalous_file_identity", COVER_HASH_KEY, "anomalous_custom_name", "anomalous_custom_notes", "anomalous_source_url")
    record = {key: active[key] for key in keep if key in active}
    record.update(id=-1, anomalous_unmatched_reason="cleared")
    atomic_write_json(info_path, record)
    clear_metadata_cache()
