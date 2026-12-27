"""The user's own look at what the AI is given to read. A reference pack (skill_pack_cards.py): its cards by group, one card's
text, and the cards some words are about, found the way an AI's are, for the page that shows them (web/modules/ui_pack_reader.js).
And what a step of a task says the AI read (seen, web/modules/ui_card_seen.js): a card, a pack's card or chapter, or advice AMB
comes with. It only reads, and only what is there: a name is looked up among the cards and packs, so a path never comes in."""

import asyncio
import os

from aiohttp import web

from . import ai_skills, skill_card_edit, skill_pack_cards, skill_packs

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


def seen(name, told=None):
    """What the AI read under `name` (a step's "skill", ai_skills.note_use), whole and as it stands now: {kind, title, about: {zh, en},
    models, text, changed: when its file was last written, switch: whose switch keeps it from the AI, on}; a pack looked through has no
    text of its own. `told`: a step's for_model. None when it is gone."""
    off = ai_skills.turned_off()
    if name in ai_skills.SKILLS:
        skill = ai_skills.SKILLS[name]
        fits = told if told and told.get("form") in (skill.get("by_model") or {}) else None
        return {"kind": "advice", "title": skill["title"], "about": skill["about"], "models": [], "changed": None,
                "text": "\n\n".join(ai_skills.lines(name, fits)), "switch": name, "on": name not in off}
    if name.startswith(skill_packs.CARD):
        card = skill_packs.cards().get(name)
        return card and {"kind": "card", "title": card["title"], "about": card["about"], "models": skill_packs.model_labels(card["models"]),
                         "text": card.get("text", ""), "changed": _written(skill_packs.root(), card["file"]), "switch": name, "on": name not in off,
                         "problem": card.get("problem", ""), **skill_card_edit.standing(card)}
    whole, _, part = name.partition("/")
    key = skill_packs.PACK + whole.removeprefix(skill_packs.PACK).partition(":")[0]
    pack = skill_packs.packs().get(key)
    if not pack:
        return None
    answer = {"kind": "pack", "title": pack["title"], "about": pack["about"], "models": [], "text": "", "changed": None, "switch": key, "on": key not in off}
    if not part:
        return answer
    chapters = skill_packs._names(pack)
    file = chapters.get(part)
    read = skill_packs._chapter(pack, part, file) if file else skill_pack_cards.one(key, part)
    return read and {**answer, "kind": "part", "title": {"zh": read["title"], "en": read["title"]}, "of": pack["title"], "about": {"zh": "", "en": ""},
                     "models": skill_packs.model_labels(read["models"]), "text": read["text"], "changed": file and _written(pack["folder"], file)}


def _written(*path):
    try:
        return os.path.getmtime(os.path.join(*path))
    except OSError:
        return None


async def api_seen(request):
    """GET /anomalous/skill_packs/seen?name=<a step's skill>, with form, model and billions of its for_model: seen()."""
    told = None
    if request.query.get("form"):
        try:
            told = {"form": request.query["form"], "model": request.query.get("model", "")[:200], "billions": float(request.query.get("billions") or 0)}
        except ValueError:
            pass
    found = await asyncio.to_thread(seen, request.query.get("name", ""), told)
    return web.json_response(found) if found else web.json_response({"error": "gone"}, status=404)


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
    app.router.add_get("/anomalous/skill_packs/seen", api_seen)
