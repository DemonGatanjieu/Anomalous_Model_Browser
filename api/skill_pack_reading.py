"""The user's own look into a reference pack (skill_pack_cards.py): its cards by group, one card's text, and the cards some
words are about, found the way an AI's are, for the page that shows them (web/modules/ui_pack_reader.js). It only reads,
and only a pack that is there: a card is looked up among those cut from it, so a path never comes in."""

import asyncio

from aiohttp import web

from . import skill_pack_cards, skill_packs

LISTED = ("id", "chapter", "number", "title", "over", "tried", "group", "when")


def contents(key):
    """{groups: [{id, title: {zh, en}}], cards: [{LISTED, models}], chapters: {name: title}} of pack `key`, without the
    cards' texts; None when it is gone."""
    found = skill_pack_cards.split(key)
    if not found:
        return None
    groups, cards = found
    used = {card["group"] for card in cards}
    return {"groups": [{"id": group["id"], "title": group["title"]} for group in groups if group["id"] in used],
            "cards": [{**{name: card[name] for name in LISTED}, "models": skill_packs.model_labels(card["models"])} for card in cards],
            "chapters": {name: item["title"] for name, item in skill_packs._chapters(skill_packs.packs()[key]).items()}}


def text(key, name):
    """{id, text, note} of the card with id `name` of pack `key`, or None."""
    _, cards = skill_pack_cards.split(key) or ([], [])
    return next(({"id": name, "text": card["text"], "note": card["note"]} for card in cards if card["id"] == name), None)


def find(key, words):
    """{found: [id]} of the cards `words` are about, best first, or None when the pack is gone."""
    found = skill_pack_cards.split(key)
    return found and {"found": [card["id"] for card in skill_pack_cards.find(found[1], words[:200])]}


async def api_read(request):
    """GET /anomalous/skill_packs/read?pack=pack:<folder>: contents(); with &card=<id>: text(); with &find=<words>: find()."""
    key, name, words = request.query.get("pack", ""), request.query.get("card"), request.query.get("find")
    if name is not None:
        found = await asyncio.to_thread(text, key, name)
    else:
        found = await (asyncio.to_thread(contents, key) if words is None else asyncio.to_thread(find, key, words))
    return web.json_response(found) if found else web.json_response({"error": "gone"}, status=404)


def register_routes(app):
    app.router.add_get("/anomalous/skill_packs/read", api_read)
