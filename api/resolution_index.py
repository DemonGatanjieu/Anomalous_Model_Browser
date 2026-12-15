"""Versioned directory membership and sidecar-only SHA-256 evidence for Model Check."""
import json
import os
import time
from collections import OrderedDict
from functools import lru_cache
from threading import Lock

from .metadata import _info_base, _select_info_file, sidecar_file_hash
from .model_constants import MODEL_EXTENSIONS
from .path_utils import model_directory
try:
    from ..model_sidecars import layout, places
except ImportError:
    from model_sidecars import layout, places


def file_version(path):
    try:
        stat = os.stat(path)
    except OSError:
        return None
    return stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns, stat.st_dev, stat.st_ino


_directories = OrderedDict()
_directory_lock = Lock()


def _scan(directory):
    """Keep names only. An in-place file write need not change its parent directory."""
    children, models = [], []
    with os.scandir(directory) as entries:
        for entry in entries:
            try:
                if entry.is_dir():
                    if entry.name.casefold() != ".amb":
                        children.append(entry.name)
                elif entry.name.lower().endswith(MODEL_EXTENSIONS):
                    models.append((entry.name, entry.is_symlink()))
            except OSError:
                continue
    return children, models


def _members(directory, version):
    with _directory_lock:
        now = time.monotonic()
        cached = _directories.get(directory)
        if cached and cached[0] == version and now < cached[1]:
            _directories.move_to_end(directory)
            return cached[2]
        names = _scan(directory)
        _directories[directory] = version, now + 5, names
        _directories.move_to_end(directory)
        if len(_directories) > 512:
            _directories.popitem(last=False)
        return names


def candidates(folder_type, base_dir, seen):
    root = os.path.abspath(base_dir)
    pending = [root]
    wanted = layout()
    visited = set()
    while pending:
        directory = pending.pop()
        if directory != root:
            try:
                model_directory(root, os.path.relpath(directory, root))
            except ValueError:
                continue
        real_dir = os.path.realpath(directory)
        if real_dir in visited:
            continue
        visited.add(real_dir)
        try:
            version = file_version(directory)
            if version is None:
                continue
            children, models = _members(directory, version)
        except OSError:
            continue
        pending.extend(os.path.join(directory, name) for name in reversed(children))
        for name, linked in models:
            path = os.path.join(directory, name)
            version = file_version(path)
            if version is None:
                continue
            real = os.path.realpath(path) if linked else os.path.join(real_dir, name)
            if real in seen:
                continue
            seen.add(real)
            yield {"type": folder_type, "filename": os.path.relpath(path, base_dir).replace(os.sep, "/"),
                   "path": path, "size": version[0], "version": version, "linked": linked, "layout": wanted}


@lru_cache(maxsize=8192)
def _read_hash(path, model_version, sidecars):
    value = ""
    for info, _ in sidecars:
        try:
            with open(info, encoding="utf-8") as source:
                data = json.load(source)
            selected = _select_info_file(data, path)
            found, _ = sidecar_file_hash(data, path, selected)
            if found:
                value = found.upper()
        except (OSError, ValueError, TypeError, AttributeError):
            continue
    return value


def known_hash(candidate):
    path = candidate["path"]
    base = os.path.splitext(path)[0]
    linked = candidate["linked"] if "linked" in candidate else os.path.islink(path)
    if linked:
        base = _info_base(path, base)
    # Same precedence as model details: preferred .info, then Civitai's external sidecar.
    sidecars = []
    for info in places(base, ".info", candidate.get("layout")):
        version = file_version(info)
        if version is not None:
            sidecars.append((info, version))
            break
    external = base + ".civitai.info"
    version = file_version(external)
    if version is not None:
        sidecars.append((external, version))
    return _read_hash(path, candidate.get("version") or file_version(path), tuple(sidecars)) if sidecars else ""


def clear():
    with _directory_lock:
        _directories.clear()
    _read_hash.cache_clear()
