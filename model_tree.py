"""Logical model paths shared by ComfyUI routes and the standalone scanner.

An existing directory link in a registered tree can mount another model disk. Keep
the link's name (ComfyUI's widget value), and never follow a second redirect out
of the mount. This is deliberately separate from general file containment.
"""

import os
import stat


def check_name(name):
    """One path component, including when a Windows path reaches a POSIX server."""
    if (not isinstance(name, str) or not name or name in (".", "..")
            or any(ch in name for ch in "/\\:\0")
            or (os.name == "nt" and (name.endswith((" ", ".")) or
                                     getattr(os.path, "isreserved", lambda _: False)(name)))):
        raise ValueError("Invalid model path")
    return name


def _under(root, path):
    try:
        return os.path.commonpath([root, path]) == root
    except ValueError:  # distinct volumes
        return False


def _identity(path, info):
    # Some network and Windows filesystems do not report inode numbers.
    if info.st_ino:
        return info.st_dev, info.st_ino
    return os.path.normcase(os.path.realpath(path))


def _reparse(path, info, boundary=None):
    """Name surrogates can change the namespace. In-place cloud/WOF data cannot."""
    tag = getattr(info, "st_reparse_tag", 0)
    if tag in (0xA0000003, 0xA000000C) or (not tag and stat.S_ISLNK(info.st_mode)):  # junction or symlink
        return True
    if getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        if tag & 0x20000000:  # IsReparseTagNameSurrogate
            raise ValueError("Unknown directory redirect")
        if boundary is None:
            boundary = os.path.normcase(os.path.realpath(os.path.dirname(path), strict=True))
        if not _under(boundary, os.path.normcase(os.path.realpath(path, strict=True))):
            raise ValueError("Reparse point escapes model directory")
    return False


def redirected_directory(path):
    """Sidecar folders may carry in-place attributes but must never redirect."""
    try:
        return _reparse(path, os.lstat(path))
    except FileNotFoundError:
        return False
    except (OSError, ValueError):
        return True


def _step(path, boundary, mounted, ancestors):
    """Check a directory edge. Only a local symlink or junction may extend the tree."""
    name = check_name(os.path.basename(path))
    info = os.lstat(path)
    if _reparse(path, info, boundary):
        real = os.path.normcase(os.path.realpath(path, strict=True))
        if name.casefold() == ".amb" or ".amb" in real.casefold().split(os.sep) or not os.path.isdir(real):
            raise ValueError("Invalid model directory link")
        if not _under(boundary, real):
            system = os.environ.get("SystemRoot") if os.name == "nt" else None
            if (mounted or _under(real, boundary) or os.path.dirname(real) == real
                    or real.startswith("\\\\") or (system and _under(os.path.normcase(system), real))):
                raise ValueError("Link escapes model mount")
            boundary, mounted = real, True
        info = os.stat(real)
    key = _identity(path, info)
    if not stat.S_ISDIR(info.st_mode) or key in ancestors:
        raise ValueError("Invalid or cyclic model directory")
    return boundary, mounted, ancestors | {key}


def _directory(base, relative, *, cover=False):
    """Retain the registered boundary and all ancestor identities for a subtree walk."""
    info = os.stat(base)
    state = os.path.normcase(os.path.realpath(base)), False, {_identity(base, info)}
    current = base
    if relative:
        parts = relative.replace("\\", "/").split("/")
        for index, part in enumerate(parts):
            if part.casefold() == ".amb" and not (cover and index == len(parts) - 1):
                raise ValueError("Invalid sidecar directory")
            current = os.path.join(current, check_name(part))
            state = _step(current, *state)
    return current, state


def model_directory(base, relative, *, cover=False):
    """Return (logical path, crossed an external mount) after checking every edge."""
    if not relative:
        return base, False
    try:
        current, state = _directory(base, relative, cover=cover)
        return current, state[1]
    except OSError as exc:
        raise ValueError("Invalid model directory") from exc


def walk_models(base, *, mounted=False, registered_root=None, mounted_dirs=None):
    """Walk a model tree. Subfolder scans start with the same state as a full walk."""
    try:
        if registered_root:
            relative = os.path.relpath(base, registered_root)
            _, state = _directory(registered_root, "" if relative == "." else relative)
            if mounted and not state[1]:
                raise ValueError("Model mount changed")
        else:
            _, (boundary, _, ancestors) = _directory(base, "")
            state = boundary, mounted, ancestors
    except OSError:
        return
    pending = {os.fspath(base): state}
    for current, dirs, files in os.walk(base, followlinks=True):
        state = pending.pop(current)
        if state[1] and mounted_dirs is not None:
            mounted_dirs.add(current)
        allowed = []
        for name in dirs:
            if name.casefold() == ".amb":
                continue
            child = os.path.join(current, name)
            try:
                pending[child] = _step(child, *state)
            except (OSError, ValueError):
                continue
            allowed.append(name)
        dirs[:] = allowed
        yield current, dirs, files
