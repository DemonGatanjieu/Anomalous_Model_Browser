"""The only way "fill in from a link" reaches the web (link_modelscope.py, link_civitai.py,
link_fetch.py): fixed sites, https, a time limit and a size limit.

- Site data comes only from the sites' own API addresses (API_HOSTS); pictures only from
  their picture servers (PICTURE_SITES and their subdomains). Anything else is refused, and so
  is a redirect that leaves them, a user name or password in the address, a port other than
  443, and an address written as an IP.
- Before connecting, the host's addresses are looked up: one on this computer or the local
  network (loopback, 10.x, 192.168.x, link-local …) is refused. 198.18.0.0/15 is allowed, the
  addresses a proxy app's "fake IP" mode answers with. When a proxy is set (net_proxy.py) and
  the name does not resolve here, the proxy resolves it.
- Answers stop at MAX_JSON / MAX_PICTURE bytes and TIMEOUT seconds. A picture counts only when
  its header identifies a supported image, MP4 or WebM: sites send pictures as octet-stream too.
"""

import ipaddress
import json
import socket
import urllib.error
import urllib.parse
import urllib.request

try:
    from ..civitai_client import USER_AGENT
    from ..net_proxy import configured, failure, urlopen
except ImportError:  # loaded outside the package (tests)
    from civitai_client import USER_AGENT
    from net_proxy import configured, failure, urlopen
from .link_sources import on_site

API_HOSTS = ("civitai.com", "civitai.red", "www.modelscope.cn", "modelscope.cn", "www.modelscope.ai", "modelscope.ai")
PICTURE_SITES = ("civitai.com", "civitai.red", "modelscope.cn", "modelscope.ai")
TIMEOUT = 15
MAX_JSON = 8 * 1024 * 1024
MAX_PICTURE = 20 * 1024 * 1024
MAX_REDIRECTS = 3
FAKE_IP = ipaddress.ip_network("198.18.0.0/15")


class Refused(ValueError):
    """The address is not one this may ask (args[0]: why)."""


class Missing(Exception):
    """The site answered that there is no such page (400, 404, 410)."""


class Unreachable(Exception):
    """The site could not be asked; args[0] says why (net_proxy.failure words, 'too_big')."""


def allowed(url, kind):
    """Whether `url` may be asked: kind "api" (site data) or "picture"."""
    try:
        parsed = urllib.parse.urlsplit(str(url))
        port = parsed.port
    except ValueError:
        return False
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host or parsed.username or parsed.password or port not in (None, 443):
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return host in API_HOSTS if kind == "api" else on_site(host, PICTURE_SITES)


def _private(address):
    ip = ipaddress.ip_address(address.split("%")[0])
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    if ip.version == 4 and ip in FAKE_IP:
        return False
    return ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved


def check_address(host):
    """Refused when `host` points into this computer or the local network."""
    try:
        found = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError) as error:
        if configured():
            return  # the proxy looks the name up
        raise Unreachable("dns") from error
    if any(_private(item[4][0]) for item in found):
        raise Refused("private_address")


class _Redirects(urllib.request.HTTPRedirectHandler):
    max_redirections = MAX_REDIRECTS

    def __init__(self, kind):
        super().__init__()
        self.kind = kind

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed(newurl, self.kind):
            raise Refused("redirect")
        check_address(urllib.parse.urlsplit(newurl).hostname)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def get(url, kind, headers=None, limit=None):
    """(bytes, content type) of `url`. Refused, Missing or Unreachable otherwise."""
    if not allowed(url, kind):
        raise Refused("site")
    check_address(urllib.parse.urlsplit(url).hostname)
    limit = limit or (MAX_JSON if kind == "api" else MAX_PICTURE)
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
    try:
        with urlopen(request, timeout=TIMEOUT, redirect=_Redirects(kind)) as response:
            if not allowed(response.geturl(), kind):
                raise Refused("redirect")
            length = response.headers.get("Content-Length")
            if length and length.isdigit() and int(length) > limit:
                raise Unreachable("too_big")
            data = response.read(limit + 1)
            content_type = str(response.headers.get("Content-Type", "")).split(";")[0].strip().lower()
    except urllib.error.HTTPError as error:
        if error.code in (400, 404, 410):
            raise Missing(error.code) from error
        raise Unreachable(failure(error)) from error
    except (Refused, Unreachable):
        raise
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise Unreachable(failure(error)) from error
    if len(data) > limit:
        raise Unreachable("too_big")
    return data, content_type


def get_json(url, headers=None):
    """The JSON object at `url` (Refused, Missing or Unreachable otherwise)."""
    data, _type = get(url, "api", headers)
    try:
        found = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        raise Unreachable("other") from error
    if not isinstance(found, dict):
        raise Unreachable("other")
    return found


def picture_type(data):
    """The extension a picture's first bytes tell (".png" …), or "" for anything else."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return ".gif"
    # ISO BMFF: a complete file-type box naming a supported MP4 brand. AVIF/HEIF also use ftyp.
    if data[4:8] == b"ftyp":
        size = int.from_bytes(data[:4], "big")
        brands = {b"isom", b"iso2", b"mp41", b"mp42", b"avc1", b"M4V ", b"dash"}
        if 16 <= size <= min(4096, len(data)) and size % 4 == 0 and data[8:12] in brands:
            return ".mp4"
    # A WebM EBML header contains its DocType element inside the declared header.
    if data.startswith(bytes.fromhex("1a45dfa3")):
        def vint(pos):
            first = data[pos] if pos < len(data) else 0
            width = 9 - first.bit_length()
            if width > 8 or pos + width > len(data):
                return None, pos
            return int.from_bytes(data[pos:pos + width], "big") ^ (1 << (7 * width)), pos + width
        length, pos = vint(4)
        if length is not None and length <= 4096 and pos + length <= len(data):
            end = pos + length
            while pos < end:
                start = pos
                element, pos = vint(pos)
                size, value = vint(pos)
                if element is None or size is None or value + size > end:
                    break
                if data[start:pos] == b"\x42\x82" and data[value:value + size] == b"webm":
                    return ".webm"
                pos = value + size
    return ""


def get_picture(url):
    """(bytes, extension) of a picture on a site's picture server; Unreachable("not_picture")
    when the answer is no picture."""
    data, _type = get(url, "picture")
    extension = picture_type(data)
    if not extension:
        raise Unreachable("not_picture")
    return data, extension
