"""The AI apps on this computer that AMB can open with a line already written in them (web/modules/ui_ai_app.js has
the links): which of them are here, so that nothing is offered that would not open, and the folder OpenCode is
opened in. A web page is told neither by the browser."""

import asyncio
import ctypes
import os
import sys

from aiohttp import web

APPS = ("claude", "codex", "antigravity", "opencode")  # each the scheme its app's links start with
IS_SCHEME = 0x1000  # ASSOCF_IS_PROTOCOL
APP_NAME = 4  # ASSOCSTR_FRIENDLYAPPNAME


def installed():
    """Those of APPS whose links an app on this computer opens, as Windows would choose it (a Store app such as
    ChatGPT, which opens Codex's, is not in the classes a program registers); None on another system: not known."""
    if sys.platform != "win32":
        return None
    ask = ctypes.windll.shlwapi.AssocQueryStringW
    return [app for app in APPS if ask(IS_SCHEME, APP_NAME, app, None, None, ctypes.byref(ctypes.c_ulong())) >= 0]


def folder():
    """The folder OpenCode is opened in, made when missing ("" when it cannot be): its link must name one, and its AI
    may change what is in it unasked. So an empty one, outside ComfyUI: OpenCode takes the whole Git checkout around
    a folder for its project, which from any folder of ComfyUI is all of ComfyUI."""
    base = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), ".local", "share")
    path = os.path.join(base, "Anomalous")
    try:
        os.makedirs(path, exist_ok=True)
    except OSError:
        return ""
    return path


def look():
    here = installed()
    return {"apps": here, "folder": folder() if here is None or "opencode" in here else ""}


async def api_ai_apps(_request):
    """GET /anomalous/ai_apps: {apps: ids, or null when this system cannot say, folder: OpenCode's}."""
    return web.json_response(await asyncio.to_thread(look))


def register_routes(app):
    app.router.add_get("/anomalous/ai_apps", api_ai_apps)
