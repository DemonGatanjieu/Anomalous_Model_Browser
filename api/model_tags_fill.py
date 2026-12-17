"""Fills in the Civitai tags of models scanned before AMB kept them (scans before 2026-12-16 saved none, and
later scans skip a model already scanned). Only when you press 「补标签」 on the Models page, a few model
pages a call so the page can show what is left: one request per Civitai model page (versions of one model
share it), no new hash. The tags go into the model's scan record beside the rest; a page with no tags is
noted as such, so it is not asked again."""
import asyncio
import os

from aiohttp import web

try:
    from ..civitai_client import fetch_model_page
    from ..model_identity import civitai_tags, civitai_tags_unasked, read_json, scan_info_path
except ImportError:
    from civitai_client import fetch_model_page
    from model_identity import civitai_tags, civitai_tags_unasked, read_json, scan_info_path
from .model_catalog import _allowed_folder_types, _iter_search_models
from .path_utils import atomic_write_json

BATCH = 6  # model pages a call


def waiting(folder_type):
    """{Civitai model page id: [scan records]} of the models of `folder_type` that never asked for tags."""
    found, seen = {}, set()
    for _type, _idx, _base, file_path in _iter_search_models([folder_type]):
        real = os.path.realpath(file_path)  # folders registered twice count once
        if real in seen:
            continue
        seen.add(real)
        path = scan_info_path(os.path.splitext(file_path)[0])
        record = read_json(path) if path else None
        if civitai_tags_unasked(record):
            found.setdefault(str(record["modelId"]), []).append(path)
    return found


def fill(folder_type, skip=()):
    """Asks up to BATCH model pages not in `skip`; {filled: models, failed: page ids, left: models}."""
    pages = {page: paths for page, paths in waiting(folder_type).items() if page not in skip}
    order = sorted(pages, key=int)
    filled, failed = 0, []
    for page in order[:BATCH]:
        answer = fetch_model_page(page)
        if not isinstance(answer.get("tags"), list):
            failed.append(page)  # not reached, or no such page: asked again next time
            continue
        tags = civitai_tags({"tags": answer["tags"]})
        for path in pages[page]:
            record = read_json(path)
            if not civitai_tags_unasked(record):
                continue  # a scan wrote it meanwhile
            about = record.get("model") if isinstance(record.get("model"), dict) else {}
            record["model"] = {**about, "tags": tags}
            atomic_write_json(path, record)
            filled += 1
    return {"filled": filled, "failed": failed, "left": sum(len(pages[page]) for page in order[BATCH:])}


async def api_fill_tags(request):
    """POST /anomalous/model_tags/fill {type, skip: [page ids that failed this round]}."""
    try:
        data = await request.json()
        folder_type, skip = data.get("type"), data.get("skip", [])
        if folder_type not in _allowed_folder_types([folder_type]) or not isinstance(skip, list) or len(skip) > 2000:
            raise ValueError("query")
        skip = {str(page) for page in skip}
    except (ValueError, TypeError, AttributeError):
        return web.json_response({"error": "Invalid request"}, status=400)
    try:
        return web.json_response(await asyncio.to_thread(fill, folder_type, skip))
    except OSError:
        return web.json_response({"error": "Could not save"}, status=500)
