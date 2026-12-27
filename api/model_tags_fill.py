"""Fills in the Civitai tags of models scanned before AMB kept them (scans before 2026-12-16 saved none, and
later scans skip a model already scanned). Only when you press 「补标签」 on the Models page, a few model
pages a call so the page can show what is left: one request per Civitai model page (versions of one model
share it), no new hash. The tags go into the model's scan record beside the rest; a page with no tags, or
one Civitai says it no longer has, is noted as having none, so it is not asked again."""
import asyncio
import os

from aiohttp import web

try:
    from ..civitai_client import CivitaiUnreachable, ask_model_page
    from ..model_identity import civitai_tags, civitai_tags_unasked, read_json, scan_info_path
except ImportError:
    from civitai_client import CivitaiUnreachable, ask_model_page
    from model_identity import civitai_tags, civitai_tags_unasked, read_json, scan_info_path
from .model_catalog import _allowed_folder_types, _iter_search_models
from .path_utils import atomic_write_json

BATCH = 6  # model pages a call
SILENT = 2  # pages in a row without any answer: Civitai is not reachable now, the rest would only wait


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
    """Asks up to BATCH model pages not in `skip`; {filled: models, gone: models whose page Civitai no longer
    has, failed: page ids that gave no answer, why: the last one's reason (net_proxy.failure), left: models}."""
    pages = {page: paths for page, paths in waiting(folder_type).items() if page not in skip}
    order = sorted(pages, key=int)
    filled, gone, failed, why, asked, silent = 0, 0, [], "", 0, 0
    for page in order[:BATCH]:
        if silent == SILENT:
            break
        asked += 1
        try:
            answer = ask_model_page(page)
            if answer is not None and not isinstance(answer.get("tags"), list):
                raise CivitaiUnreachable("other")
        except CivitaiUnreachable as e:
            failed.append(page)  # asked again next time
            why = str(e.args[0])
            silent = 0 if why.startswith("http:") else silent + 1
            continue
        silent = 0
        tags = civitai_tags(answer or {})
        for path in pages[page]:
            record = read_json(path)
            if not civitai_tags_unasked(record):
                continue  # a scan wrote it meanwhile
            about = record.get("model") if isinstance(record.get("model"), dict) else {}
            record["model"] = {**about, "tags": tags}
            atomic_write_json(path, record)
            if answer is None:
                gone += 1
            else:
                filled += 1
    left = sum(len(pages[page]) for page in order[asked:])
    return {"filled": filled, "gone": gone, "failed": failed, "why": why, "left": left}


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
