"""Run a compatible native worker, falling back within the calling worker thread."""
import asyncio
from functools import lru_cache
import hashlib
import json
import logging
import os
from pathlib import Path
import platform
import subprocess

from aiohttp import web
import folder_paths

from . import engine_worker, sandbox
from .path_utils import resolve_within

EXPECTED_PROTOCOL_VERSION = 2
ENGINE = Path(__file__).resolve().parents[1] / "engine" / "target" / "release" / (
    "amb-engine.exe" if os.name == "nt" else "amb-engine"
)
_PROCESS_ERRORS = (OSError, ValueError, RuntimeError, subprocess.SubprocessError)
_logger = logging.getLogger(__name__)


def index_db(namespace, root):
    key = hashlib.sha256(os.path.normcase(str(root)).encode()).hexdigest()
    user = Path(folder_paths.get_user_directory()).resolve()
    if sandbox.is_on():
        # Neither mkdir can recreate a sandbox that was discarded after this request began.
        base = user / sandbox.FOLDER / "amb-next"
        base.mkdir(exist_ok=True)
        cache = base / namespace
        cache.mkdir(exist_ok=True)
    else:
        if Path(root).resolve().is_relative_to(user / sandbox.FOLDER):
            raise RuntimeError("Sandbox was closed during index lookup")
        cache = user / "amb-next" / namespace
        cache.mkdir(parents=True, exist_ok=True)
    return str(cache / (key + ".sqlite"))


def _invoke(path, payload, timeout):
    completed = subprocess.run(
        [str(path)], input=json.dumps(payload).encode(), capture_output=True, timeout=timeout,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if completed.returncode:
        raise RuntimeError(completed.stderr.decode("utf-8", "replace").strip() or
                           f"engine exited with status {completed.returncode}")
    return json.loads(completed.stdout)


@lru_cache(maxsize=16)
def _probe(path, mtime_ns, size):
    try:
        result = _invoke(path, {"op": "health"}, 5)
    except _PROCESS_ERRORS:
        return "probe_failed", None, (), ()
    version = result.get("protocol_version") if isinstance(result, dict) else None
    if type(version) is not int or version != EXPECTED_PROTOCOL_VERSION:
        legacy = result.get("protocol") if isinstance(result, dict) else None
        return "protocol_mismatch", version if type(version) is int else legacy if type(legacy) is int else None, (), ()
    modes = result.get("modes")
    ops = result.get("ops")
    return "ready", version, modes if isinstance(modes, list) else (), ops if isinstance(ops, list) else ()


def platform_key():
    machine, system = platform.machine().lower(), platform.system()
    if machine in ("amd64", "x86_64") and system in ("Windows", "Linux"):
        return f"{system.lower()}-x86_64"
    if machine in ("arm64", "aarch64") and system == "Darwin":
        return "macos-arm64"
    return None


def cached_engine():
    key = platform_key()
    if key is None:
        return None
    name = "amb-engine.exe" if key.startswith("windows-") else "amb-engine"
    parts = ("amb-next", "bin", f"p{EXPECTED_PROTOCOL_VERSION}", key, name)
    try:
        root = Path(folder_paths.get_user_directory()).resolve()
        expected = root.joinpath(*parts)
        resolved = Path(resolve_within(root, *parts))
    except (OSError, ValueError):
        return None
    return expected if resolved == expected else None


def _capabilities(path):
    try:
        info = path.stat()
        if not path.is_file():
            return "not_executable", None, ()
    except FileNotFoundError:
        return "missing", None, ()
    except OSError:
        return "not_executable", None, ()
    return _probe(path, info.st_mtime_ns, info.st_size)[:3]


def probe(path):
    return _capabilities(path)[:2]


def _selection():
    selected = _capabilities(ENGINE)
    if selected[0] == "ready":
        return ENGINE, *selected
    if (cached := cached_engine()) is not None:
        downloaded = _capabilities(cached)
        if downloaded[0] == "ready":
            return cached, *downloaded
        if selected[0] == "missing":
            selected = downloaded
    engine_worker.close()
    return None, *selected


def invoke(payload, timeout=120, channel="default"):
    path, reason, _, _ = _selection()
    if path is None:
        raise RuntimeError(f"Native engine unavailable ({reason})")
    info = path.stat()
    signature = (path, info.st_mtime_ns, info.st_size)
    if "serve" in _probe(*signature)[2]:
        try:
            return engine_worker.call(path, signature, payload, timeout, channel=channel)
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            _logger.warning("Native pipe failed (%s); retrying once in one-shot mode", error)
    with engine_worker.stopped():
        return _invoke(path, payload, timeout)


def native_or(native, fallback, *, op=None):
    path = _selection()[0]
    if path is not None:
        try:
            if op is None:
                return native()
            info = path.stat()
            if op in _probe(path, info.st_mtime_ns, info.st_size)[3]:
                return native()
        except _PROCESS_ERRORS as error:
            _logger.warning("Native engine operation failed (%s); using Python", type(error).__name__)
    return fallback()


def _health():
    """Whether a compatible worker is used and why not; `source` says which ("local": built in this plugin
    folder, "downloaded": the official one in the user folder), `platform` whether an official build exists
    for this computer (None: no download offered). Settings shows it (ui_settings_engine.js)."""
    path, reason, version, modes = _selection()
    source = None if path is None else "local" if path == ENGINE else "downloaded"
    return {"engine": "amb-engine", "available": path is not None, "reason": reason, "source": source,
            "platform": platform_key(), "protocol_version": version, "modes": list(modes),
            "expected_protocol_version": EXPECTED_PROTOCOL_VERSION}


async def api_health(request):
    return web.json_response(await asyncio.to_thread(_health), headers={"Cache-Control": "no-store"})
