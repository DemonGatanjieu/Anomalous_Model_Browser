"""Read-only output history. Paths are derived exclusively from ComfyUI, never the URL."""
import asyncio
import json
import logging
from pathlib import Path
import subprocess
from urllib.parse import urlencode

from aiohttp import web
import folder_paths

from .engine_model_scan import history_page as python_history_page
from .evolution_engine import index_db, invoke, native_or

_gate = asyncio.Lock()


def recent_saved():
    """Keep only PNG hints from completed jobs. An oversized batch requests one full scan."""
    from server import PromptServer
    host = getattr(PromptServer, "instance", None)
    if host is None:
        return []
    history = host.prompt_queue.get_history(max_items=8, map_function=lambda job: job.get("outputs", {}))
    return saved_jobs(history)


def saved_jobs(history):
    jobs = []
    budget = 32000  # Leave space in the 64 KiB native request. Prefer the newest jobs.
    for job, outputs in reversed(history.items()):
        paths = saved_paths(outputs, budget)
        if paths is not None:
            budget -= len(json.dumps(paths))
        jobs.append({"id": job, "paths": paths})
    return jobs[::-1]


def saved_paths(outputs, budget):
    paths = {}
    if not isinstance(outputs, dict):
        return []
    for node in outputs.values():
        images = node.get("images") if isinstance(node, dict) else None
        if not isinstance(images, list):
            continue
        for image in images:
            if not isinstance(image, dict) or image.get("type") != "output":
                continue
            name, folder = image.get("filename"), image.get("subfolder", "")
            if not isinstance(name, str) or not name.lower().endswith(".png") or not isinstance(folder, str):
                continue
            parts = [*folder.replace("\\", "/").split("/"), name] if folder else [name]
            if any(not part or part in (".", "..") or any(c in part for c in ":/\\\x00") for part in parts):
                continue
            paths["/".join(parts)] = None
            if len(paths) > 128:
                return None
    saved = list(paths)
    return saved if len(json.dumps(saved)) <= budget else None


def history_query(root, model, offset, limit, refresh, path_filter, adjacent=None):
    return {"root": str(root), "db": index_db("model-history-v1", root), "model": model, "filter": path_filter,
            "offset": offset, "limit": limit, "refresh": refresh, "jobs": recent_saved(), "adjacent": adjacent}


def history_page(model, offset, limit, refresh, path_filter, adjacent=None):
    root = Path(folder_paths.get_output_directory()).resolve()
    return native_or(
        lambda: invoke({"op": "model_images", **history_query(root, model, offset, limit, refresh, path_filter, adjacent)}),
        lambda: python_history_page(root, model, offset, limit, path_filter, adjacent),
    )


async def api_get_model_images(request):
    query = request.query
    # Older callers sent a widget value including its library subfolder, and expected all hits.
    model = query.get("model_name", "").replace("\\", "/").rsplit("/", 1)[-1]
    try:
        path_filter = query.get("filter", "").strip()
        if len(path_filter.encode()) > 512 or "\x00" in path_filter:
            raise ValueError("Invalid path filter")
        offset = int(query.get("offset", "0"))
        adjacent = None
        for direction in ("before", "after"):
            if direction in query:
                stamp, sep, key = query[direction].partition(":")
                if (adjacent or offset or len(query.getall(direction)) != 1 or not sep or not key or "\x00" in key
                        or not stamp.isascii() or not stamp.isdigit() or len(stamp) > 19 or int(stamp) > 2**63 - 1):
                    raise ValueError("Invalid history bookmark")
                adjacent = {direction: [int(stamp), key]}
        limit = int(query["limit"]) if "limit" in query else 100_000
        if not 0 <= offset <= 100_000 or not 1 <= limit <= (200 if "limit" in query else 100_000):
            raise ValueError
        if len(model.encode()) > 1024 or "\x00" in model or query.get("refresh", "0") not in ("0", "1"):
            raise ValueError
    except ValueError:
        return web.json_response({"message": "Invalid history query"}, status=400)
    if not model:
        return web.json_response({"images": [], "total": 0, "skipped": 0, "issue": None, "parsed": 0})
    try:
        async with _gate:
            page = await asyncio.to_thread(history_page, model, offset, limit, query.get("refresh") == "1", path_filter, adjacent)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        logging.getLogger(__name__).warning("Model history unavailable: %s", error)
        return web.json_response({"message": "Model history unavailable", "detail": type(error).__name__}, status=503)
    for image in page["images"]:
        image["url"] = "/view?" + urlencode({"filename": image["filename"], "type": "output",
                                             "subfolder": image["subfolder"]})
    return web.json_response(page, headers={"Cache-Control": "no-store"})
