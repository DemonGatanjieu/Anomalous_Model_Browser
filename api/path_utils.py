"""Filesystem containment and atomic JSON helpers."""

import json
import logging
import os
import time

import folder_paths

from .recipe_constants import MODEL_FILE_SUFFIXES
from .model_constants import is_model_file
try:
    from .. import file_creation
    from ..model_tree import check_name, model_directory, walk_models
except ImportError:
    import file_creation
    from model_tree import check_name, model_directory, walk_models


def resolve_within(base_dir, *parts):
    """Resolve a path and require it to stay inside base_dir, including through symlinks."""
    base_real = os.path.realpath(base_dir)
    candidate = os.path.realpath(os.path.join(base_real, *parts))
    try:
        if os.path.commonpath([base_real, candidate]) != base_real:
            raise ValueError("Path escapes the configured directory")
    except ValueError:
        raise ValueError("Path escapes the configured directory")
    return candidate


def _model_roots():
    for folder_type in getattr(folder_paths, "folder_names_and_paths", {}):
        try:
            paths = folder_paths.get_folder_paths(folder_type)
        except Exception:
            continue
        for path_index, base_dir in enumerate(paths or []):
            if os.path.isdir(base_dir):
                yield folder_type, path_index, os.path.realpath(base_dir)


def model_file_within(directory, filename):
    """The model file `filename` (a bare name) in `directory`, which was resolved inside its
    models folder already, as named: a model that is a link stays the link (on a cloud server
    the models folder links into a shared, read-only model disk). Its covers and info are the
    ones beside the link, edits are written there and a delete moves the link; only the folder
    part must stay inside the models folder, and the name cannot leave it."""
    if not is_model_file(check_name(filename)):
        raise ValueError("Invalid model filename")
    return os.path.join(directory, filename)


def model_reference_within(base_dir, relative):
    """model_file_within for a path relative to the models folder `base_dir` (subfolders and
    a file name): the subfolders must stay inside it, through links too."""
    head, _, name = relative.replace("\\", "/").rpartition("/")
    if relative.startswith(("/", "\\")):
        raise ValueError("Expected a relative model path")
    directory, _ = model_directory(base_dir, head)
    return model_file_within(directory, name)


def _resolve_exact_model_reference(saved_value):
    """Resolve one saved model value without recursive scanning or hashing."""
    if not isinstance(saved_value, str) or not saved_value.strip():
        return None
    relative_value = saved_value.replace("/", os.sep)
    for folder_type, path_index, base_dir in _model_roots():
        try:
            candidate = model_reference_within(base_dir, relative_value)
        except ValueError:
            continue
        if not os.path.isfile(candidate) or not candidate.lower().endswith(MODEL_FILE_SUFFIXES):
            continue
        return {
            "path": candidate,
            "folder_type": folder_type,
            "path_index": path_index,
        }
    return None


def get_folder_root(folder_type, path_idx=0):
    paths = folder_paths.get_folder_paths(folder_type)
    if not paths or not isinstance(path_idx, int) or path_idx < 0 or path_idx >= len(paths):
        raise ValueError("Invalid folder path")
    return os.path.realpath(paths[path_idx])


def _contains_model(base, folder):
    """Stop at the first actual model. Never treat a second mount as evidence."""
    for current, _, files in walk_models(folder, registered_root=base, mounted=True):
        if any(is_model_file(name) and os.path.isfile(os.path.join(current, name)) for name in files):
            return True
    return False


def resolve_folder_subdir(folder_type, path_idx=0, subfolder='/', *, cover=False):
    """Folder access needs a model in the subtree. Media verifies the exact owner instead."""
    base_dir = get_folder_root(folder_type, path_idx)
    relative = str(subfolder or "").replace("\\", "/")
    if relative.startswith("//"):
        raise ValueError("Invalid model directory")
    target, mounted = model_directory(base_dir, relative.strip("/"), cover=cover)
    if mounted and not cover and not _contains_model(base_dir, target):
        raise ValueError("Not a model directory")
    return base_dir, target


def require_filename(filename):
    if not isinstance(filename, str) or filename in ("", ".", "..") or os.path.basename(filename) != filename:
        raise ValueError("Invalid filename")
    return filename


_written = {}  # path -> (mtime, size) of what this process wrote there: known to be readable
MAX_WRITTEN = 500


def _stamp(path):
    try:
        info = os.stat(path)
    except FileNotFoundError:
        return None
    return info.st_mtime_ns, info.st_size


def _keep_unreadable(path, value):
    """Moves aside the file at `path` when its JSON cannot be read (cut short, a slip in a hand edit) or is no
    `value`-like thing: its readers took it for empty, and writing over it would lose what is still in it.
    Its new name, or None when nothing had to be kept. A file that cannot even be opened raises OSError."""
    stamp = _stamp(path)
    if stamp is None or _written.get(path) == stamp:
        return None
    try:
        with open(path, encoding="utf-8") as source:
            if type(json.load(source)) is type(value):
                return None
    except ValueError:
        pass
    kept = f"{path}.unreadable-{time.strftime('%Y%m%d-%H%M%S')}.bak"
    os.rename(path, kept)
    logging.warning("[Anomalous Browser] %s could not be read; kept as %s", os.path.basename(path), os.path.basename(kept))
    return os.path.basename(kept)


def atomic_write_json(path, value, max_bytes=12 * 1024 * 1024, *, create_only=False):
    """Replaces the JSON file `path` in one step. What was there is only replaced when it could be read; else it is
    kept beside it (_keep_unreadable), and the name it has now is returned."""
    encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) > max_bytes:
        raise ValueError("JSON record is too large")
    fd, temporary = file_creation.mkstemp(prefix=".write-", suffix=".tmp", dir=os.path.dirname(path))
    kept = None
    try:
        with os.fdopen(fd, "wb") as output:
            output.write(encoded)
            output.flush()
            os.fsync(output.fileno())
        if create_only:
            rename_new(temporary, path)
        else:
            kept = _keep_unreadable(path, value)
            os.replace(temporary, path)
        if len(_written) >= MAX_WRITTEN:
            _written.clear()
        _written[path] = _stamp(path)
        return kept
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def rename_new(source, dest):
    """Publish a file under an unclaimed name, including on filesystems without hard links."""
    if os.name == "nt":
        os.rename(source, dest)
        return
    try:
        os.link(source, dest, follow_symlinks=False)
    except FileExistsError:
        raise
    except OSError:  # no hard links here (FAT, some network shares)
        # Claim the name atomically before renaming over our own reservation.
        with file_creation.open_new(dest) as reservation:
            try:
                os.replace(source, dest)
            except OSError:
                if os.path.samestat(os.fstat(reservation.fileno()), os.lstat(dest)):
                    os.unlink(dest)
                raise
        return
    os.remove(source)
