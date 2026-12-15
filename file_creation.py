"""Bounded same-directory staging for the API and the standalone scanner.

Callers validate containment first. On Windows a junction in a parent can make
CREATE_NEW report a collision even for an unused name. Resolve the parent before
creating anything. Never follow the final filename or give up exclusive creation.
"""

from contextlib import contextmanager
import errno
import os
import shutil
import uuid


MAX_ATTEMPTS = 8


def _parent(directory):
    if os.name == "nt":
        return os.path.realpath(directory or os.curdir, strict=True)
    return directory


def ensure_directory(path):
    """Like makedirs(exist_ok=True), starting at the real existing ancestor on Windows."""
    if os.name == "nt" and path:
        parent = os.path.abspath(path)
        missing = []
        while not os.path.lexists(parent):
            parent, name = os.path.split(parent)
            if not name:
                raise FileNotFoundError(errno.ENOENT, "No accessible parent directory", path)
            missing.append(name)
        path = os.path.join(_parent(parent), *reversed(missing))
    os.makedirs(path, exist_ok=True)


def _check_collision(path, exc):
    if not os.path.lexists(path):
        # A new name won't fix a broken filesystem. In particular, don't let callers
        # with their own name counters mistake this for a real collision.
        raise OSError(errno.EIO, "Exclusive creation failed: nonexistent name reported as taken", path) from exc


def open_new(path, *, encoding=None):
    """Claim one exact name. Real collisions, including dangling links, stay FileExistsError."""
    directory, name = os.path.split(path)
    target = os.path.join(_parent(directory), name)
    try:
        return open(target, "x" if encoding else "xb", encoding=encoding)
    except FileExistsError as exc:
        _check_collision(target, exc)
        raise


def _temporary(directory, prefix, suffix, *, folder):
    directory = _parent(os.path.abspath(directory))
    for _ in range(MAX_ATTEMPTS):
        name = prefix + uuid.uuid4().hex + suffix
        if os.path.basename(name) != name:
            raise ValueError("Temporary name must be a single component")
        path = os.path.join(directory, name)
        try:
            if folder:
                os.mkdir(path, 0o700)
                return path
            flags = os.O_RDWR | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
            return os.open(path, flags, 0o600), path
        except FileExistsError as exc:
            _check_collision(path, exc)
    raise FileExistsError(errno.EEXIST, f"No free temporary name after {MAX_ATTEMPTS} attempts", directory)


def mkstemp(*, dir, prefix="tmp", suffix=""):
    return _temporary(dir, prefix, suffix, folder=False)


def mkdtemp(*, dir, prefix="tmp", suffix=""):
    return _temporary(dir, prefix, suffix, folder=True)


@contextmanager
def temporary_directory(*, dir, prefix="tmp"):
    stage = mkdtemp(dir=dir, prefix=prefix)
    try:
        yield stage
    finally:
        shutil.rmtree(stage)
