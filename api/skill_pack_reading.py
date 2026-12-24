"""The user's own look into a reference pack (skill_packs.py): its chapters by name, then one chapter's text, for the
page that shows them (web/modules/ui_pack_reader.js). It only reads, and only chapters the pack itself lists: a path
never comes in. Which chapters are records of try-outs, and which one says what to look up for what went wrong, is
data beside the pack's entry (api/data/recommended_packs.json, "read"); a pack without it shows its chapters alone."""

import asyncio

from aiohttp import web

from . import skill_packs
from .skill_pack_install import offered


def contents(key):
    """{chapters: [{name, title, models}], records: [chapter], symptoms: chapter or ""} of pack `key`, or None."""
    pack = skill_packs.packs().get(key)
    if not pack:
        return None
    read = (offered(key.removeprefix(skill_packs.PACK)) or {}).get("read") or {}
    chapters = skill_packs._chapters(pack)
    return {"chapters": [{"name": name, "title": item["title"], "models": skill_packs.model_labels(item["models"])} for name, item in chapters.items()],
            "records": [name for name in read.get("records", []) if name in chapters],
            "symptoms": read.get("symptoms") if read.get("symptoms") in chapters else ""}


def chapter(key, name):
    """The text of chapter `name` of pack `key`, or None when there is none or it cannot be read."""
    pack = skill_packs.packs().get(key)
    file = skill_packs._names(pack).get(name) if pack else None
    found = skill_packs._chapter(pack, name, file) if file else None
    return found and {"name": name, "text": found["text"]}


async def api_read(request):
    """GET /anomalous/skill_packs/read?pack=pack:<folder>: contents(); with &chapter=<name>: chapter()."""
    key, name = request.query.get("pack", ""), request.query.get("chapter")
    found = await asyncio.to_thread(contents, key) if name is None else await asyncio.to_thread(chapter, key, name)
    return web.json_response(found) if found else web.json_response({"error": "gone"}, status=404)


def register_routes(app):
    app.router.add_get("/anomalous/skill_packs/read", api_read)
