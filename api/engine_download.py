"""Install the official optional engine only after a local, explicit request."""
import asyncio
import hashlib
import hmac
import os
from pathlib import Path
import re
import threading
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler

from aiohttp import web

from .path_utils import file_creation
from . import evolution_engine as engine, local_guard

try:
    from ..net_proxy import urlopen
except ImportError:
    from net_proxy import urlopen

ENGINE_RELEASE = "v1.69.2"
_RELEASE = "https://github.com/DemonGatanjieu/Anomalous_Model_Browser/releases/download"
_RELEASE_HOSTS = {"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}
_MAX_ENGINE = 64 * 1024 * 1024
_MAX_MANIFEST = 64 * 1024
_lock = threading.Lock()


class DownloadError(Exception):
    """Stable code returned by the explicit install route."""


def _allowed_url(url):
    target = urlsplit(url)
    return (target.scheme == "https" and target.hostname in _RELEASE_HOSTS
            and target.port in (None, 443) and target.username is None and target.password is None)


class ReleaseRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not _allowed_url(newurl):
            raise DownloadError("untrusted_redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _open_asset(url):
    response = urlopen(url, timeout=20, redirect=ReleaseRedirect())
    if not _allowed_url(response.geturl()):
        response.close()
        raise DownloadError("untrusted_redirect")
    return response


def _expected_hash(manifest, name):
    if len(manifest) > _MAX_MANIFEST:
        raise DownloadError("invalid_checksums")
    try:
        lines = manifest.decode("ascii").splitlines()
    except UnicodeDecodeError as error:
        raise DownloadError("invalid_checksums") from error
    hashes = []
    for line in lines:
        match = re.fullmatch(r"([a-fA-F0-9]{64}) [ *]([A-Za-z0-9_.-]+)", line)
        if not match:
            raise DownloadError("invalid_checksums")
        if match[2] == name:
            hashes.append(match[1].lower())
    if len(hashes) != 1:
        raise DownloadError("invalid_checksums")
    return hashes[0]


def _receive(url, path, expected):
    digest, received = hashlib.sha256(), 0
    deadline = time.monotonic() + 120
    with _open_asset(url) as source, path.open("wb") as target:
        while chunk := source.read(128 * 1024):
            received += len(chunk)
            if received > _MAX_ENGINE:
                raise DownloadError("asset_too_large")
            if time.monotonic() > deadline:
                raise DownloadError("download_timeout")
            digest.update(chunk)
            target.write(chunk)
        target.flush()
        os.fsync(target.fileno())
    if not received or not hmac.compare_digest(digest.hexdigest(), expected):
        raise DownloadError("sha256_mismatch")


def _download():
    key = engine.platform_key()
    if key is None:
        raise DownloadError("unsupported_platform")
    destination = engine.cached_engine()
    if destination is None:
        raise DownloadError("unsafe_cache_path")
    if not _lock.acquire(blocking=False):
        raise DownloadError("download_in_progress")
    try:
        if engine.probe(destination)[0] == "ready":
            return {"status": "already_installed", **engine._health()}
        suffix = ".exe" if key.startswith("windows-") else ""
        name = f"amb-engine-{key}-p{engine.EXPECTED_PROTOCOL_VERSION}{suffix}"
        base = f"{_RELEASE}/{ENGINE_RELEASE}"
        with _open_asset(f"{base}/SHA256SUMS.txt") as source:
            expected = _expected_hash(source.read(_MAX_MANIFEST + 1), name)
        file_creation.ensure_directory(destination.parent)
        if engine.cached_engine() != destination:
            raise DownloadError("unsafe_cache_path")
        fd, temp_name = file_creation.mkstemp(prefix=".amb-engine-", suffix=f".part{suffix}", dir=destination.parent)
        os.close(fd)
        part = Path(temp_name)
        try:
            _receive(f"{base}/{name}", part, expected)
            if not suffix:
                part.chmod(0o700)
            if engine.probe(part)[0] != "ready":
                raise DownloadError("incompatible_engine")
            if engine.cached_engine() != destination:
                raise DownloadError("unsafe_cache_path")
            part.replace(destination)
        finally:
            part.unlink(missing_ok=True)
        return {"status": "installed", "release": ENGINE_RELEASE, "sha256": expected, **engine._health()}
    finally:
        _lock.release()


async def api_download(request):
    origin = request.headers.get("Origin")
    try:
        same_origin = not origin or (
            urlsplit(origin).scheme == request.scheme and urlsplit(origin).netloc == request.host
        )
    except ValueError:
        same_origin = False
    if not local_guard.is_local(request) or not same_origin:
        return local_guard.refusal()
    try:
        body = await request.json() if request.content_type == "application/json" else None
    except ValueError:
        body = None
    confirmed = isinstance(body, dict) and body.keys() == {"confirm"} and body["confirm"] is True
    if not confirmed:
        return web.json_response({"status": "error", "code": "confirmation_required"}, status=400)
    try:
        return web.json_response(await asyncio.to_thread(_download))
    except DownloadError as error:
        code = str(error)
        status = {"download_in_progress": 409, "unsupported_platform": 400, "unsafe_cache_path": 409}.get(code, 502)
    except HTTPError as error:
        code, status = ("release_asset_missing", 404) if error.code == 404 else ("download_failed", 502)
    except (OSError, ValueError):
        code, status = "download_failed", 502
    return web.json_response({"status": "error", "code": code}, status=status)
