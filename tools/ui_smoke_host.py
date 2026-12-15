"""Launch the smoke host with private paths and offline HTTP transports."""
import os
import runpy
import sys
import threading
import weakref
from pathlib import Path
from urllib.parse import urlsplit

main, origin, mock, *args = sys.argv[1:]
sys.argv = [main, *args]
sys.path.insert(0, str(Path(main).parent))
allowed = {(urlsplit(url).hostname, urlsplit(url).port) for url in (origin, mock)}


# On Windows asyncio builds its wakeup socket pair through a temporary loopback listener.
listeners = weakref.WeakSet()


def socket_guard(event, data):
    if event in {"subprocess.Popen", "os.system", "os.startfile", "os.posix_spawn"}:
        raise PermissionError("child processes are disabled in the isolated smoke host")
    if event == "socket.bind" and isinstance(data[1], tuple) and data[1][0] in {"127.0.0.1", "::1"}:
        if data[1][1] in {8188, 8787, 18188}:
            raise PermissionError("reserved port")
        listeners.add(data[0])

    if event in {"socket.connect", "socket.sendto"} and isinstance(data[1], tuple):
        address = tuple(data[1][:2])
        if address in {s.getsockname()[:2] for s in listeners if s.fileno() >= 0}:
            return
        if address not in allowed:
            raise PermissionError("smoke host blocked a non-fixture socket")
    if event in {"socket.getaddrinfo", "socket.gethostbyname", "socket.gethostbyaddr"}:
        if data[0] not in {"127.0.0.1", "::1", "localhost", None}:
            raise PermissionError("smoke host blocked external name resolution")


def watch_parent():
    # On Windows a blocking CRT stdin read can stall native module initialisation.
    if sys.platform == "win32":
        import _winapi
        parent = _winapi.OpenProcess(_winapi.SYNCHRONIZE, False, os.getppid())
        try:
            _winapi.WaitForSingleObject(parent, _winapi.INFINITE)
        finally:
            _winapi.CloseHandle(parent)
    else:
        os.read(sys.stdin.fileno(), 1)
    os._exit(0)


threading.Thread(target=watch_parent, daemon=True).start()
sys.addaudithook(socket_guard)
import comfy.options
comfy.options.enable_args_parsing()
import utils.extra_config

# main.py normally imports the installation's extra_model_paths.yaml even with --base-directory.
utils.extra_config.load_extra_path_config = lambda *a, **kw: None

import aiohttp
import requests
import urllib.request

def outside(url):
    parsed = urlsplit(str(url))
    return parsed.scheme in {"http", "https"} and (parsed.hostname, parsed.port) not in allowed


# Send only an empty GET to the local JSON fixture, never forward credentials or request bodies.
stdlib_open = urllib.request.OpenerDirector.open
requests_send = requests.adapters.HTTPAdapter.send
aio_request = aiohttp.ClientSession._request


def open_url(self, url, *args, **kw):
    if outside(getattr(url, "full_url", url)):
        return stdlib_open(self, mock)
    return stdlib_open(self, url, *args, **kw)


def send_request(self, request, **kw):
    if outside(request.url):
        return requests_send(self, requests.Request("GET", mock).prepare(), timeout=5)
    return requests_send(self, request, **kw)


async def send_async(self, method, url, **kw):
    if outside(url):
        return await aio_request(self, "GET", mock)
    return await aio_request(self, method, url, **kw)


urllib.request.OpenerDirector.open = open_url
requests.adapters.HTTPAdapter.send = send_request
aiohttp.ClientSession._request = send_async
runpy.run_path(main, run_name="__main__")
