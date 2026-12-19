"""Serve all stylesheets listed in `web/styles.css` as one mtime-cached CSS bundle.

GET /anomalous/styles.css replaces serial `@import` round-trips with a single
response while keeping `web/styles.css` as the single source-of-truth manifest
and fallback. Edits invalidate immediately via `(rel_path, st_mtime_ns, st_size)`.
"""

import asyncio
import hashlib
import os
import posixpath
import re
import threading
from urllib.parse import unquote, urlsplit

from aiohttp import web

PLUGIN_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB_DIR = os.path.join(PLUGIN_ROOT, "web")
MANIFEST_NAME = "styles.css"
STYLES_SUBDIR = "styles"
EXTENSION_STATIC_PREFIX = f"/extensions/{os.path.basename(PLUGIN_ROOT)}/"

_BLOCK_COMMENT_RE = re.compile(r"/\*[\s\S]*?\*/")
_IMPORT_RE = re.compile(
    r"""^\s*@import\s+(?:url\(\s*(?P<q1>['"]?)(?P<u1>[^'")]+)(?P=q1)\s*\)|(?P<q2>['"])(?P<u2>[^'"]+)(?P=q2))\s*;\s*$""",
    re.IGNORECASE,
)
_COMMENT_OR_URL_RE = re.compile(
    r"""(?P<comment>/\*[\s\S]*?\*/)|url\(\s*(?:"(?P<dq>[^"]*)"|'(?P<sq>[^']*)'|(?P<uq>[^)'"\s]+))\s*\)""",
    re.IGNORECASE,
)
_NON_RELATIVE_PREFIXES = ("data:", "http:", "https:", "//", "/", "#", "blob:", "about:")


def _is_within(root_real, candidate_real):
    try:
        return os.path.commonpath([root_real, candidate_real]) == root_real
    except ValueError:
        return False


def _resolve_stylesheet_path(raw_url, web_real, styles_real):
    """Validate and resolve a manifest `@import` URL strictly inside `web/styles/`."""
    if not raw_url or "\x00" in raw_url:
        raise ValueError(f"Invalid stylesheet import URL: {raw_url!r}")
    parts = urlsplit(raw_url.strip())
    if parts.scheme or parts.netloc:
        raise ValueError(f"External stylesheet import rejected: {raw_url!r}")
    raw_path = unquote(parts.path).replace("\\", "/")
    if not raw_path or raw_path.startswith("/") or os.path.splitdrive(raw_path)[0]:
        raise ValueError(f"Absolute stylesheet import rejected: {raw_url!r}")
    if ".." in raw_path.split("/"):
        raise ValueError(f"Traversal stylesheet import rejected: {raw_url!r}")
    candidate = os.path.realpath(os.path.join(web_real, raw_path))
    if not _is_within(styles_real, candidate) or candidate == styles_real:
        raise ValueError(f"Stylesheet escapes web/styles/: {raw_url!r}")
    if not candidate.lower().endswith(".css"):
        raise ValueError(f"Non-CSS stylesheet import rejected: {raw_url!r}")
    return os.path.relpath(candidate, web_real).replace(os.sep, "/"), candidate


def parse_manifest(manifest_text, web_dir=WEB_DIR):
    """Return ordered `(rel_path, abs_path)` tuples parsed from `web/styles.css`."""
    web_real = os.path.realpath(web_dir)
    styles_real = os.path.realpath(os.path.join(web_real, STYLES_SUBDIR))
    stripped = _BLOCK_COMMENT_RE.sub("", manifest_text.lstrip("\ufeff"))
    entries = []
    for raw_line in stripped.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        match = _IMPORT_RE.match(line)
        if not match:
            raise ValueError(f"Unsupported directive in {MANIFEST_NAME}: {line!r}")
        entries.append(_resolve_stylesheet_path(match.group("u1") or match.group("u2"), web_real, styles_real))
    if not entries:
        raise ValueError(f"No stylesheet imports found in {MANIFEST_NAME}")
    return entries


def rewrite_css_urls(css_text, source_rel_dir, web_real, extension_prefix):
    """Rewrite relative `url(...)` assets to `/extensions/<plugin>/...`."""
    prefix = extension_prefix if extension_prefix.endswith("/") else f"{extension_prefix}/"

    def _replace(match):
        if match.group("comment") is not None:
            return match.group(0)
        if match.group("dq") is not None:
            quote, target = '"', match.group("dq")
        elif match.group("sq") is not None:
            quote, target = "'", match.group("sq")
        else:
            quote, target = "", match.group("uq")
        trimmed = target.strip()
        if not trimmed or trimmed.lower().startswith(_NON_RELATIVE_PREFIXES):
            return match.group(0)
        parts = urlsplit(trimmed)
        path_part = unquote(parts.path).replace("\\", "/")
        if parts.scheme or parts.netloc or not path_part or os.path.splitdrive(path_part)[0]:
            return match.group(0)
        suffix = (f"?{parts.query}" if parts.query else "") + (f"#{parts.fragment}" if parts.fragment else "")
        rel = posixpath.normpath(posixpath.join(source_rel_dir, path_part))
        resolved = os.path.realpath(os.path.join(web_real, rel)) if not rel.startswith(("..", "/")) else ""
        if not resolved or not _is_within(web_real, resolved):
            return match.group(0)
        # Preserve legacy `url('assets/...')` rules written before styles moved under `web/styles/`.
        if not os.path.isfile(resolved) and not path_part.startswith("."):
            alt_rel = posixpath.normpath(path_part)
            if not alt_rel.startswith(("..", "/")):
                alt_abs = os.path.realpath(os.path.join(web_real, alt_rel))
                if _is_within(web_real, alt_abs) and os.path.isfile(alt_abs):
                    rel = alt_rel
        return f"url({quote}{prefix}{rel}{suffix}{quote})"

    return _COMMENT_OR_URL_RE.sub(_replace, css_text)


def _etag_matches(header_value, etag):
    if not header_value:
        return False
    for token in header_value.split(","):
        candidate = token.strip()
        if candidate == "*":
            return True
        if candidate.startswith("W/"):
            candidate = candidate[2:].strip()
        if candidate == etag:
            return True
    return False


class StyleBundleCache:
    """Thread-safe, mtime/size-validated in-memory stylesheet bundle cache."""

    def __init__(self, web_dir=WEB_DIR, extension_prefix=EXTENSION_STATIC_PREFIX):
        self.web_dir = web_dir
        self.extension_prefix = extension_prefix
        self._lock = threading.Lock()
        self._manifest_sig = None
        self._entries = []
        self._signature = None
        self._body = b""
        self._etag = ""

    def get_bundle(self):
        """Return `(body_bytes, strong_etag, stylesheet_count)` rebuilding only on change."""
        web_real = os.path.realpath(self.web_dir)
        manifest_path = os.path.join(web_real, MANIFEST_NAME)
        with self._lock:
            manifest_st = os.stat(manifest_path)
            manifest_sig = (manifest_st.st_mtime_ns, manifest_st.st_size)
            if manifest_sig != self._manifest_sig:
                with open(manifest_path, "r", encoding="utf-8-sig") as fh:
                    entries = parse_manifest(fh.read(), web_real)
            else:
                entries = self._entries

            file_sigs = [(MANIFEST_NAME, manifest_st.st_mtime_ns, manifest_st.st_size)]
            for rel_path, abs_path in entries:
                st = os.stat(abs_path)
                file_sigs.append((rel_path, st.st_mtime_ns, st.st_size))
            signature = tuple(file_sigs)
            if signature == self._signature:
                return self._body, self._etag, len(self._entries)

            chunks = []
            for rel_path, abs_path in entries:
                with open(abs_path, "r", encoding="utf-8-sig") as fh:
                    text = fh.read().replace("\r\n", "\n")
                chunks.append(rewrite_css_urls(text, posixpath.dirname(rel_path), web_real, self.extension_prefix))
            body = "\n".join(chunks).encode("utf-8")
            etag = f'"sha256-{hashlib.sha256(body).hexdigest()}"'
            self._manifest_sig, self._entries, self._signature = manifest_sig, entries, signature
            self._body, self._etag = body, etag
            return body, etag, len(entries)


_default_cache = StyleBundleCache()


async def api_styles_css(request):
    """Serve the concatenated stylesheet bundle with ETag revalidation."""
    try:
        body, etag, _ = await asyncio.to_thread(_default_cache.get_bundle)
    except Exception:
        return web.Response(status=500, text="Unable to build stylesheet bundle.")
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if _etag_matches(request.headers.get("If-None-Match", ""), etag):
        return web.Response(status=304, headers=headers)
    return web.Response(body=body, status=200, content_type="text/css", charset="utf-8", headers=headers)


def register_routes(app):
    app.router.add_get("/anomalous/styles.css", api_styles_css)
