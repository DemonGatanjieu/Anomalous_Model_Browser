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


def _step(path, boundary, mounted, ancestors):
    """Check a directory edge. Only a local symlink or junction may extend the tree."""
    name = check_name(os.path.basename(path))
    info = os.lstat(path)
    redirect = stat.S_ISLNK(info.st_mode) or getattr(info, "st_reparse_tag", None) == getattr(stat, "IO_REPARSE_TAG_MOUNT_POINT", -1)
    if not redirect and getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError("Unsupported reparse point")
    if redirect:
        real = os.path.normcase(os.path.realpath(path, strict=True))
        if name.casefold() == ".amb" or not os.path.isdir(real):
            raise ValueError("Invalid model directory link")
        if not _under(boundary, real):
            if (mounted or _under(real, boundary) or os.path.dirname(real) == real
                    or real.startswith("\\\\")):
                raise ValueError("Link escapes model mount")
            boundary, mounted = real, True
        info = os.stat(real)
    key = _identity(path, info)
    if not stat.S_ISDIR(info.st_mode) or key in ancestors:
        raise ValueError("Invalid or cyclic model directory")
    return boundary, mounted, ancestors | {key}


def _start(base):
    info = os.stat(base)
    return os.path.normcase(os.path.realpath(base)), False, {_identity(base, info)}


def model_directory(base, relative):
    """Return (logical path, crossed an external mount) after checking every edge."""
    if not relative:
        return base, False
    try:
        state = _start(base)
        current = base
        parts = relative.replace("\\", "/").split("/")
        if any(part.casefold() == ".amb" for part in parts[:-1]):
            raise ValueError("Invalid sidecar directory")
        for part in parts:
            current = os.path.join(current, check_name(part))
            state = _step(current, *state)
        return current, state[1]
    except OSError as exc:
        raise ValueError("Invalid model directory") from exc


def walk_models(base, *, mounted=False):
    """Top-down traversal with os.walk pruning semantics, no cycles or hidden sidecars."""
    try:
        boundary, _, ancestors = _start(base)
    except OSError:
        return
    pending = {os.fspath(base): (boundary, mounted, ancestors)}
    for current, dirs, files in os.walk(base, followlinks=True):
        state = pending.pop(current)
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
