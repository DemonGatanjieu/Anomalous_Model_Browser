"""Read-only output history. Paths are derived exclusively from ComfyUI, never the URL."""
import asyncio
import logging
from pathlib import Path
import subprocess
from urllib.parse import urlencode

from aiohttp import web
import folder_paths

from .evolution_engine import ENGINE, index_db, invoke

_gate = asyncio.Lock()


def _page(model, offset, limit, refresh, path_filter):
    root = Path(folder_paths.get_output_directory()).resolve()
    page = invoke({"op": "model_images", "root": str(root), "db": index_db("model-history-v1", root),
                   "model": model, "filter": path_filter, "offset": offset, "limit": limit, "refresh": refresh})
    for image in page["images"]:
        image["url"] = "/view?" + urlencode({"filename": image["filename"], "type": "output",
                                             "subfolder": image["subfolder"]})
    return page


async def api_get_model_images(request):
    query = request.query
    # Older callers sent a widget value including its library subfolder, and expected all hits.
    model = query.get("model_name", "").replace("\\", "/").rsplit("/", 1)[-1]
    try:
        path_filter = query.get("filter", "").strip()
        if len(path_filter.encode()) > 512 or "\x00" in path_filter:
            raise ValueError("Invalid path filter")
        offset = int(query.get("offset", "0"))
        limit = int(query["limit"]) if "limit" in query else 100_000
        if not 0 <= offset <= 100_000 or not 1 <= limit <= (200 if "limit" in query else 100_000):
            raise ValueError
        if len(model.encode()) > 1024 or "\x00" in model or query.get("refresh", "0") not in ("0", "1"):
            raise ValueError
    except ValueError:
        return web.json_response({"message": "Invalid history query"}, status=400)
    if not model:
        return web.json_response({"images": [], "total": 0, "skipped": 0, "issue": None, "parsed": 0})
    if not ENGINE.is_file():
        return web.json_response({"code": "engine_missing", "message": "Build the AMB release engine first"}, status=503)
    try:
        async with _gate:
            page = await asyncio.to_thread(_page, model, offset, limit, query.get("refresh") == "1", path_filter)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        logging.getLogger(__name__).warning("Model history unavailable: %s", error)
        return web.json_response({"message": "Model history unavailable", "detail": type(error).__name__}, status=503)
    return web.json_response(page, headers={"Cache-Control": "no-store"})
