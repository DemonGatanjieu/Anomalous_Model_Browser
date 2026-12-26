"""A reference pack (skill_packs.py) cut into cards: one thing each, short enough for one answer, in groups, found by
what somebody wants to draw or by what went wrong. The pack's files stay as they are and nothing is kept: the cards are
cut from them at every look, so an update or a removal needs nothing done here.

A section that fits one answer is a card, a longer one is cut at its own headings, and a numbered one ("G46 …") is
always one. Which group a card is in and when to read it is AMB's own data for a pack it offers ("cards" of
api/data/recommended_packs.json names the file), by chapter and by the card's number or heading; without it a pack's
chapters are its groups. A card that data does not name, new in the pack since, is in OTHER until AMB sorts it. A group
with "ai": false is about the pack itself: shown to the user, never handed to an AI. A note is what AMB found out about a
card and its text does not say: told as AMB's own, before the text."""

import json
import math
import os
import re

from . import skill_packs as packs

DATA = os.path.join(os.path.dirname(__file__), "data")
ROOM = packs.BUDGET - 700  # of a card's text; the rest of the answer is its name and what goes with it
OTHER = "other"
FOUND, SHOWN = 60, 8  # cards a search finds, and how many of them an AI is told
IDLE = set("的了在是不有和与就都也很太想要把被让给个一这那什么怎样吗呢吧啊用写画图张")  # say nothing by themselves
FENCE = re.compile(r"^\s*(```|~~~)")
HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
NUMBER = re.compile(r"^([A-Z]{1,2}\d{1,3})(?![\dA-Za-z])[\s:：·]*")
TRIED = re.compile(r"实测|\btested\b", re.I)
LAST_BRACKETS = re.compile(r"\s*[（(]((?:[^（）()]|[（(][^（）()]*[）)])*)[）)]$")  # one pair inside allowed


# Cutting ---------------------------------------------------------------------------------------------

def _sections(text):
    """`text` at its headings: [(level, heading, its line, the lines under it)], what stands before the first at level 0."""
    found, fenced = [(0, "", "", [])], ""
    for line in text.split("\n"):
        fence = FENCE.match(line)
        if fence and fenced in ("", fence[1]):
            fenced = "" if fenced else fence[1]
        heading = None if fenced else HEADING.match(line)
        if heading:
            found.append((len(heading[1]), re.sub(r"\*\*|`", "", heading[2]), line, []))
        else:
            found[-1][3].append(line)
    return found


def _text(lines):
    """`lines` without the notes nobody sees and the line drawn under a section."""
    return re.sub(r"(?:(?:^|\n)\s*-{3,}\s*)+$", "", re.sub(r"<!--.*?-->", "", "\n".join(lines), flags=re.S).strip()).strip()


def _cut(rows, over=""):
    """(heading, the heading over it, text) of each card in the sections `rows`."""
    found, at = [], 0
    while at < len(rows):
        level, heading, _, body = rows[at]
        end = next((n for n in range(at + 1, len(rows)) if rows[n][0] <= level or NUMBER.match(heading) and NUMBER.match(rows[n][1])), len(rows))
        inner = rows[at + 1:end]
        whole = _text(body + [line for row in inner for line in (row[2], *row[3])])
        if NUMBER.match(heading) or not any(NUMBER.match(row[1]) for row in inner) and packs._cost(whole) <= ROOM:
            found.append((heading, over, whole))
        else:
            found += [(heading, over, _text(body)), *_cut(inner, heading)]
        at = end
    return [card for card in found if card[2]]


def _cards_of(chapter, item):
    """Chapter `item` ({title, text, models}) as cards; what it says before its first section goes by the chapter's name."""
    rows = _sections(item["text"])
    first = next((at for at, row in enumerate(rows) if row[0] > 1), len(rows))
    before = _text([line for row in rows[:first] for line in row[3]])
    found = []
    for heading, over, text in ([(item["title"], "", before)] if before else []) + _cut(rows[first:]):
        number, brackets = NUMBER.match(heading), LAST_BRACKETS.search(heading)
        tried = brackets[1] if brackets and (TRIED.search(brackets[1]) or number and re.search(r"\d", brackets[1])) else ""
        title = NUMBER.sub("", heading[:brackets.start()] if tried else heading)
        found.append({"id": f"{chapter}@{len(found) + 1}", "chapter": chapter, "heading": heading, "number": number[1] if number else "",
                      "title": title or heading, "over": over, "tried": tried, "text": text,
                      "models": item["models"] or packs._named_families(heading)})
    return found


# Groups ----------------------------------------------------------------------------------------------

def _data(key):
    """What AMB says of the cards of pack `key`: {groups, cards}; {} for one it does not offer."""
    from .skill_pack_install import offered

    name = (offered(key.removeprefix(packs.PACK)) or {}).get("cards")
    if not name:
        return {}
    with open(os.path.join(DATA, os.path.basename(name)), encoding="utf-8") as source:
        return json.load(source)


def split(key):
    """(groups, cards) of pack `key`, or None when there is no such pack. A group: {id, title: {zh, en}, ai}; a card as
    _cards_of gives it, with its `group`, `when` it is worth reading and AMB's `note` ("" when nobody said), in the order of
    the data."""
    pack = packs.packs().get(key)
    if not pack:
        return None
    chapters, data = packs._chapters(pack), _data(key)
    groups = data.get("groups") or [{"id": name, "title": {"zh": item["title"], "en": item["title"]}} for name, item in chapters.items()]
    cards = []
    known = {**dict.fromkeys(name for name in data.get("cards", {}) if name in chapters), **chapters}
    for name in known:
        item, said = chapters[name], data.get("cards", {}).get(name, {})
        for card in _cards_of(name, item):
            group, when, *note = said.get(card["number"]) or said.get(card["heading"]) or (OTHER if data else name, "")
            cards.append({**card, "group": group, "when": when, "note": "".join(note)})
    return [{"ai": True, **group} for group in groups], cards


def count(key):
    """How many cards of pack `key` an AI can be given."""
    groups, cards = split(key)
    about = {group["id"] for group in groups if not group["ai"]}
    return sum(card["group"] not in about for card in cards)


# Finding ---------------------------------------------------------------------------------------------

def _bits(words):
    """What to look for in a text: words of letters, and Chinese ones whole, two characters at a time and by themselves."""
    found = []
    for run in re.findall(r"[a-z0-9]+|[\u3400-\u9fff]+", words.lower()):
        found.append(run)
        if run > "z":
            found += [run[at:at + 2] for at in range(len(run) - 1)] + [sign for sign in run if sign not in IDLE]
    return list(dict.fromkeys(found))[:80]


def find(cards, words):
    """The cards that `words` are about, best first: a rare word counts for more, one in a card's name, "when" or note for
    more than one in its text, and a single character only there."""
    heads = [f"{card['number']} {card['title']} {card['when']} {card['note']}".lower() for card in cards]
    texts, scores = [card["text"].lower() for card in cards], [0.0] * len(cards)
    for bit in _bits(words):
        alone = len(bit) == 1 and bit > "z"
        hits = [(2 if alone else 5) if bit in head else 1 if not alone and bit in text else 0 for head, text in zip(heads, texts)]
        worth = math.log(1 + len(cards) / (1 + sum(map(bool, hits))))
        scores = [score + worth * hit for score, hit in zip(scores, hits)]
    least = max(scores, default=0) * 0.3
    best = sorted((at for at, score in enumerate(scores) if score > least), key=lambda at: -scores[at])
    return [cards[at] for at in best[:FOUND]]


# What the AI is given --------------------------------------------------------------------------------

def _name(card):
    return " › ".join(part for part in (card["over"], " ".join(part for part in (card["number"], card["title"]) if part)) if part)


def _line(card, numbers):
    only = f" [{'/'.join(card['models'])} only]" if card["models"] else ""
    ref = card["number"] if numbers.get(card["number"]) is card else card["id"]
    return f"{ref}{only}: {packs._cut(card['title'], 50)}" + (f"（{packs._cut(card['when'], 60)}）" if card["when"] else "")


def _text_for_ai(card):
    return (f"AMB's note, not the author's: {card['note']}\n\n" if card["note"] else "") + card["text"]


def _numbers(cards):
    """{number: the first card with it}."""
    return {card["number"]: card for card in reversed(cards) if card["number"]}


def _for_ai(key, base):
    """(groups, cards, words on what is left out) for an AI on the canvas's model."""
    groups, cards = split(key)
    groups = [group for group in groups if group["ai"]]
    known, own = base() if any(card["models"] for card in cards) else "", {group["id"] for group in groups}
    cards = [card for card in cards if card["group"] in own]
    kept = [card for card in cards if packs.suits(card["models"], known) is not False]
    others = sorted({model for card in cards if card not in kept for model in card["models"]})
    return groups, kept, {"left_out": f"{len(cards) - len(kept)} for {' / '.join(others)} models only; the canvas's is {known}."} if others else {}


def contents(key, pack, base):
    """The groups of a pack AMB knows, a line each, and how to ask; None for another pack."""
    if not _data(key):
        return None
    groups, cards, left = _for_ai(key, base)
    count = {group["id"]: sum(card["group"] == group["id"] for card in cards) for group in groups}
    return {"skill": key, "title": pack["title"]["en"], "note": packs.PACK_NOTE,
            "how": f"{len(cards)} cards. Say in Chinese what you are about to draw or what went wrong, {packs._call(key + ':雨夜 背光')}, "
                   f"and read the one or two that fit. A group's cards: {packs._call(key + ':<group>')}.",
            **left, "groups": [f"{group['id']} ({count[group['id']]}): {group['title']['zh']}" for group in groups if count[group["id"]]]}


def ask(key, pack, words, page, base):
    """`key`:`words` for an AI: the cards of the group of that name, else those the words are about, the best one's text with them."""
    groups, cards, left = _for_ai(key, base)
    numbers, words = _numbers(cards), " ".join(words.split())
    more = "" if re.search(r"[\u3400-\u9fff]", words) else " The cards are in Chinese: Chinese words find more."
    head = {"title": f"{pack['title']['en']}: {packs._cut(words, 40)}", "note": packs.PACK_NOTE, "how": f"Read one: {packs._call(key + '/<card>')}.{more}", **left}
    group = next((group for group in groups if words.lower() in (group["id"].lower(), group["title"]["zh"])), None)
    if group:
        lines = [_line(card, numbers) for card in cards if card["group"] == group["id"]]
        return packs._paged(f"{key}:{group['id']}", "\n".join(lines) or "None for the canvas's model.", page or 1, head)
    found = find(cards, words)[:SHOWN]
    if not found:
        raise packs.PackError(f"Nothing in {key} on {words!r}. It is written in Chinese: ask with a few Chinese words, or see its groups, {packs._call(key)}.")
    answer = {"skill": f"{key}:{packs._cut(words, 60)}", **head, "cards": [_line(card, numbers) for card in found]}
    first = {**answer, "first": answer["cards"][0].partition(":")[0], "text": _text_for_ai(found[0])}
    return first if packs.size(first) <= packs.BUDGET else answer


def one(key, name):
    """Card `name` (its number, or its id) of pack `key` as _chapter gives a chapter, or None."""
    cards = split(key)[1]
    card = _numbers(cards).get(name) or next((card for card in cards if card["id"] == name), None)
    return card and {"title": _name(card), "text": _text_for_ai(card), "models": card["models"]}
