"""Adds, updates and removes the user's cards and packs (skill_packs.py) when the user presses the button.

What the page offers is data: AMB's own try-outs as cards (api/skill_cards/*.md, copied as they are, no
network) and packs by others (api/data/recommended_packs.json). A pack is GitHub's archive of its branch,
from codeload.github.com only. The whole archive is checked before anything is written (names, sizes, counts);
only its Markdown files and licence are kept, never a script; it is put together in a folder of its own and
then takes its place in one move, so a failed download leaves what was there. GitHub gives no fingerprint to
check a branch's archive by, so the page says where it came from and which version it is.

Removing: a pack exactly as it was downloaded is AMB's own copy and is deleted; one the user changed or added
to, a folder the user put there and every card go to the Recycle Bin (AGENTS.md, rule 5). Its switch goes too."""

import asyncio
import hashlib
import io
import json
import os
import re
import shutil
import stat
import threading
import time
import unicodedata
import urllib.error
import uuid
import zipfile
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request

from aiohttp import web

from . import ai_skills, local_guard, sandbox, skill_card_edit, skill_packs
from .path_utils import atomic_write_json
from .trash import move_to_trash

try:
    from ..net_proxy import failure, urlopen
except ImportError:  # loaded outside the package (tests)
    from net_proxy import failure, urlopen

HERE = os.path.dirname(os.path.abspath(__file__))
LIST = os.path.join(HERE, "data", "recommended_packs.json")
HOST = "codeload.github.com"
MAX_ARCHIVE, MAX_UNPACKED, MAX_FILES, MAX_RATIO = 20 * 1024 * 1024, 40 * 1024 * 1024, 3000, 100
SECONDS = 120
_working = re.compile(r"\.(new|old)-[0-9a-f]{32}")
_reserved = re.compile(r"(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?", re.I)
_lock = threading.Lock()


class InstallError(Exception):
    """A stable code the page explains; `detail`: why the network failed (net_proxy.failure)."""

    def __init__(self, code, detail=""):
        super().__init__(code)
        self.code, self.detail = code, detail


# What is offered -------------------------------------------------------------------------------------

def _listed():
    try:
        with open(LIST, encoding="utf-8") as source:
            return json.load(source)["packs"]
    except (OSError, ValueError, KeyError):
        return []


def offered(folder):
    """The list's entry for the pack in folder `folder` (GitHub names an unpacked archive "<repo>-<branch>"), or None."""
    return next((entry for entry in _listed() if folder in (entry["id"], f"{entry['id']}-{entry['branch']}")), None)


def _page(entry):
    return f"https://github.com/{entry['repo']}"


def offers():
    """What the page can add: AMB's try-out cards and recommended packs that are not there yet."""
    there, found = {**skill_packs.cards(), **skill_packs.packs()}, []
    for name in sorted(os.listdir(skill_card_edit.CARDS)):
        stem, suffix = os.path.splitext(name)
        if suffix == ".md" and skill_packs.CARD + stem not in there:
            card = skill_packs._card(os.path.join(skill_card_edit.CARDS, name), stem)
            found.append({"name": skill_packs.CARD + stem, "kind": "card", "title": card["title"], "about": card["about"],
                          "models": skill_packs.model_labels(card["models"]), "text": card["text"]})
    for entry in _listed():
        if not any(skill_packs.PACK + folder in there for folder in (entry["id"], f"{entry['id']}-{entry['branch']}")):
            found.append({"name": skill_packs.PACK + entry["id"], "kind": "pack", "title": entry["title"], "about": entry["about"], "models": [],
                          "author": entry["author"], "license": entry["license"], "size": entry["size"], "page": _page(entry)})
    return found


# Downloading -----------------------------------------------------------------------------------------

class _SameHost(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        _check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _check_url(url):
    target = urlsplit(url)
    if target.scheme != "https" or target.hostname != HOST or target.port not in (None, 443) or target.username or target.password:
        raise InstallError("bad_source")


def _fetch(entry):
    """The archive's bytes, within MAX_ARCHIVE and SECONDS."""
    url = f"https://{HOST}/{quote(entry['repo'])}/zip/refs/heads/{quote(entry['branch'])}"
    _check_url(url)
    deadline, parts, received = time.monotonic() + SECONDS, [], 0
    try:
        with urlopen(Request(url, headers={"User-Agent": "Anomalous-Model-Browser"}), timeout=20, redirect=_SameHost()) as source:
            _check_url(source.geturl())
            while chunk := source.read(128 * 1024):
                received += len(chunk)
                if received > MAX_ARCHIVE:
                    raise InstallError("too_big")
                if time.monotonic() > deadline:
                    raise InstallError("network", "timeout")
                parts.append(chunk)
    except (urllib.error.URLError, OSError) as error:
        raise InstallError("network", failure(error)) from error
    return b"".join(parts)


def _safe_name(name):
    """The parts of an archive entry's name; InstallError when it could land anywhere but inside the folder."""
    if not name or len(name) > 240 or "\\" in name or ":" in name or name.startswith("/"):
        raise InstallError("unsafe")
    parts = name.rstrip("/").split("/")
    for part in parts:
        if part in ("", ".", "..") or part != part.strip() or part.endswith(".") or _reserved.fullmatch(part) \
                or any(ord(char) < 32 or char in '<>"|?*' for char in part):
            raise InstallError("unsafe")
    return parts


def unpack(raw):
    """({path: bytes} of the archive's Markdown files and licence, its commit). The whole archive is checked first."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(raw))
        infos = archive.infolist()
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        raise InstallError("bad_archive") from error
    if len(infos) > MAX_FILES:
        raise InstallError("too_big")
    wanted, seen, total = [], set(), 0
    for info in infos:
        parts = _safe_name(info.filename)
        same = unicodedata.normalize("NFC", "/".join(parts)).casefold()
        if same in seen or info.flag_bits & 0x1:
            raise InstallError("unsafe")
        seen.add(same)
        total += info.file_size
        if total > MAX_UNPACKED or info.compress_size and info.file_size / info.compress_size > MAX_RATIO:
            raise InstallError("too_big")
        if info.is_dir() or stat.S_ISLNK(info.external_attr >> 16) or len(parts) < 2 or any(part.startswith(".") for part in parts[1:]):
            continue
        name = parts[-1].lower()
        if name.endswith(".md") and info.file_size <= skill_packs.CHAPTER_BYTES or name in ("license", "license.txt"):
            wanted.append((parts, info))
    if len({parts[0] for parts, _ in wanted}) != 1 or not any(parts[-1].lower().endswith(".md") for parts, _ in wanted):
        raise InstallError("no_text")
    try:
        files = {"/".join(parts[1:]): archive.read(info) for parts, info in wanted}
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile) as error:
        raise InstallError("bad_archive") from error
    commit = archive.comment.decode("ascii", "ignore").strip()  # GitHub writes it there
    return files, commit if re.fullmatch(r"[0-9a-f]{40}", commit) else ""


# Putting in place ------------------------------------------------------------------------------------

def _digest(data):
    return hashlib.sha256(data).hexdigest()


def _untouched(folder):
    """Whether pack `folder` is exactly as AMB downloaded it: the same files, each with its fingerprint."""
    files = skill_packs.record(folder).get("files")
    if not isinstance(files, dict) or not files:
        return False
    found = {}
    for current, folders, names in os.walk(folder):
        if any(not skill_packs._plain(folder, os.path.join(current, name)) for name in folders + names):
            return False
        for name in names:
            path = os.path.join(current, name)
            found[os.path.relpath(path, folder).replace("\\", "/")] = path
    found.pop(skill_packs.RECORD, None)
    if set(found) != set(files):
        return False
    for name, path in found.items():
        with open(path, "rb") as source:
            if _digest(source.read()) != files[name]:
                return False
    return True


def _aside(base, kind):
    return os.path.join(base, f".{kind}-{uuid.uuid4().hex}")


def _sweep(base):
    """Folders a stopped ComfyUI left behind: only those AMB named itself, which never hold the user's own words."""
    for name in os.listdir(base):
        path = os.path.join(base, name)
        if _working.fullmatch(name) and skill_packs._plain(base, path):
            shutil.rmtree(path, ignore_errors=True)


def _write(folder, files, kept):
    os.makedirs(folder)
    for name, data in files.items():
        path = os.path.join(folder, *name.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "xb") as target:
            target.write(data)
    atomic_write_json(os.path.join(folder, skill_packs.RECORD), {**kept, "files": {name: _digest(data) for name, data in files.items()}})


def _discard(base, folder):
    """Gets rid of pack `folder`: deleted when it is AMB's own copy, else to the Recycle Bin."""
    if _untouched(folder):
        aside = _aside(base, "old")
        os.rename(folder, aside)  # fails whole when a file is in use: nothing is half deleted
        shutil.rmtree(aside, ignore_errors=True)
        return "removed"
    move_to_trash(folder)
    if os.path.lexists(folder):
        raise InstallError("in_use")
    return "trashed"


def _install(entry, update):
    base = skill_packs.root()
    folder = os.path.join(base, entry["id"])
    there = os.path.lexists(folder)
    if there and (not update or not skill_packs.record(folder) or not skill_packs._plain(base, folder)):
        raise InstallError("exists")
    files, commit = unpack(_fetch(entry))
    if there and commit and skill_packs.record(folder).get("commit") == commit and _untouched(folder):
        return "current"
    os.makedirs(base, exist_ok=True)
    _sweep(base)
    fresh = _aside(base, "new")
    kept = {key: entry[key] for key in ("id", "repo", "branch", "author", "license", "title", "about", "chapter_models")}
    try:
        _write(fresh, files, {**kept, "commit": commit, "installed_at": int(time.time())})
        if there:
            result = _swap(base, folder, fresh)
        else:
            os.rename(fresh, folder)
            result = "installed"
    finally:
        shutil.rmtree(fresh, ignore_errors=True)
        _tidy(base)
    return result


def _swap(base, folder, fresh):
    """`fresh` in the place of `folder`; when the old one cannot be moved or thrown away, everything is as it was."""
    own = _untouched(folder)
    old = _aside(base, "old") if own else os.path.join(base, f"{os.path.basename(folder)} (old {time.strftime('%Y-%m-%d %H%M%S')})")
    os.rename(folder, old)
    try:
        os.rename(fresh, folder)
    except OSError:
        os.rename(old, folder)
        raise
    if own:
        shutil.rmtree(old, ignore_errors=True)  # what stays is swept next time
        return "updated"
    try:
        _discard(base, old)
    except (OSError, InstallError):
        os.rename(folder, fresh)
        os.rename(old, folder)
        raise
    return "updated"


def _tidy(base):
    """The empty folder goes too: nothing of the user's cards and packs is left once the last is removed."""
    try:
        os.rmdir(base)
    except OSError:
        pass


def _busy():
    if not _lock.acquire(blocking=False):
        raise InstallError("busy")
    return _lock


def add(name):
    """Puts offered card or pack `name` in the user's folder. The page asked for it: this may use the network."""
    if sandbox.is_on():
        raise InstallError("sandbox")
    offer = next((item for item in offers() if item["name"] == name), None)
    if not offer:
        raise InstallError("not_offered")
    lock = _busy()
    try:
        if offer["kind"] == "pack":
            return _install(offered(name[len(skill_packs.PACK):]), False)
        file, base = name[len(skill_packs.CARD):] + ".md", skill_packs.root()
        os.makedirs(base, exist_ok=True)
        with open(os.path.join(skill_card_edit.CARDS, file), "rb") as source, open(os.path.join(base, file), "xb") as target:
            shutil.copyfileobj(source, target)
        skill_card_edit.note(file, skill_packs.stamp(skill_card_edit.shipped(file).decode("utf-8")))
        return "installed"
    except FileExistsError as error:
        raise InstallError("exists") from error
    except OSError as error:
        raise InstallError("write", str(error)) from error
    finally:
        lock.release()


def update(name):
    """Downloads pack `name` again when AMB installed it and still offers it; "current" when nothing changed."""
    if sandbox.is_on():
        raise InstallError("sandbox")
    pack = skill_packs.packs().get(name)
    entry = offered(name[len(skill_packs.PACK):]) if pack and pack["record"] else None
    if not entry or entry["id"] != name[len(skill_packs.PACK):]:
        raise InstallError("not_offered")
    lock = _busy()
    try:
        return _install(entry, True)
    except OSError as error:
        raise InstallError("write", str(error)) from error
    finally:
        lock.release()


def remove(name):
    """Removes card or pack `name` and its switch: "removed" or, for what may hold the user's own words, "trashed"."""
    if sandbox.is_on():
        raise InstallError("sandbox")
    base = skill_packs.root()
    lock = _busy()
    try:
        card, pack = skill_packs.cards().get(name), skill_packs.packs().get(name)
        if card:
            path = os.path.join(base, card["file"])
            move_to_trash(path)
            if os.path.lexists(path):
                raise InstallError("in_use")
            skill_card_edit.note(card["file"], None)
            result = "trashed"
        elif pack:
            result = _discard(base, os.path.join(base, name[len(skill_packs.PACK):]))
        else:
            raise InstallError("gone")
        _tidy(base)
    except OSError as error:
        raise InstallError("trash", str(error)) from error
    finally:
        lock.release()
    ai_skills.forget_missing()
    return result


def _rewrite(work):
    """skill_card_edit.py's `work` in its turn, its codes as this file's."""
    if sandbox.is_on():
        raise InstallError("sandbox")
    lock = _busy()
    try:
        return work()
    except skill_packs.PackError as error:
        raise InstallError(str(error)) from error
    except OSError as error:
        raise InstallError("write", str(error)) from error
    finally:
        lock.release()


def open_folder():
    """Opens the folder in this computer's file manager, making it first."""
    from .model_folder import _open_folder

    os.makedirs(skill_packs.root(), exist_ok=True)
    _open_folder(skill_packs.root())
    return "opened"


async def api_change(request):
    """POST /anomalous/skill_packs {do: add | update | remove | restore | open, name} or {do: save, name, text, was}: {result, skills, offers},
    or {error: code, detail}.
    This computer only (local_guard.py), and refused in the sandbox (sandbox.py)."""
    try:
        body = await request.json()
    except (ValueError, UnicodeDecodeError):
        body = None
    body = body if isinstance(body, dict) else {}
    name, do = body.get("name"), body.get("do")
    work = {"add": add, "update": update, "remove": remove, "restore": lambda card: _rewrite(lambda: skill_card_edit.restore(card)),
            "save": lambda card: _rewrite(lambda: skill_card_edit.save(card, body.get("text"), body.get("was")))}.get(do)
    if do == "open":
        if not local_guard.is_local(request):  # the window would open on the server
            return local_guard.refusal()
        name, work = "", lambda _: open_folder()
    if not work or not isinstance(name, str) or len(name) > 300:
        return web.json_response({"error": "bad_request"}, status=400)
    try:
        result = await asyncio.to_thread(work, name)
    except InstallError as error:
        return web.json_response({"error": error.code, "detail": error.detail}, status=409)
    except OSError as error:
        return web.json_response({"error": "write", "detail": str(error)}, status=409)
    skills, more = await asyncio.to_thread(lambda: (ai_skills.status(), offers()))
    return web.json_response({"result": result, "skills": skills, "offers": more})


def register_routes(app):
    app.router.add_post("/anomalous/skill_packs", api_change)
