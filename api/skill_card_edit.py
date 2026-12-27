"""One of the user's cards (skill_packs.py) written again on the page, and AMB's own text taken back.

A card added from AMB (api/skill_cards) is a copy in the user's folder. Which of AMB's texts it was copied from
stands in .amb-cards.json beside it, so the page can say "you changed it" and "AMB has a newer one" apart; a copy
from before that was written down is only said to differ. Nothing replaces what the user wrote but the user: AMB's
newer text waits for a press, and the user's goes to the Recycle Bin then. What is typed is the text the AI reads:
the lines between the two "---" at the top stay as they are. A card changed elsewhere since the page read it is
refused ("changed"), so no other program's words are lost. The callers (skill_pack_install.py) hold the lock."""

import json
import os

from . import skill_packs
from .path_utils import atomic_write_json, rename_new
from .skill_packs import CARD_BYTES, PackError
from .trash import move_to_trash

try:
    from .. import file_creation
except ImportError:  # loaded outside the package (tests)
    import file_creation

CARDS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "skill_cards")
NOTES = ".amb-cards.json"  # {a card's file: the stamp of AMB's text it was copied from; "" when not known}


def _notes():
    try:
        with open(os.path.join(skill_packs.root(), NOTES), encoding="utf-8") as source:
            found = json.load(source)
    except (OSError, ValueError):
        return {}
    return found if isinstance(found, dict) else {}


def note(file, stamp):
    """Writes down that `file` holds, or held, AMB's text `stamp`; None forgets it, and the last one takes the list along."""
    notes, path = _notes(), os.path.join(skill_packs.root(), NOTES)
    if notes.get(file) == stamp:
        return
    if stamp is None:
        del notes[file]
    else:
        notes[file] = stamp
    if notes:
        atomic_write_json(path, notes)
    else:
        os.remove(path)


def shipped(file):
    """AMB's own text of card `file` as raw bytes, None when AMB has none of that name."""
    path = os.path.join(CARDS, os.path.basename(file))
    if not file.endswith(".md") or not os.path.isfile(path):
        return None
    with open(path, "rb") as source:
        return source.read()


def standing(card):
    """How `card` stands to AMB's own: {stamp, state: "" as AMB has it, or none of AMB's | "newer" AMB's is newer, this one
    untouched | "yours" changed by the user | "differs" it cannot be told which, news: AMB's is newer than the changed one's}."""
    own, found = shipped(card["file"]), {"stamp": card.get("stamp", ""), "state": "", "news": False}
    now = own and skill_packs.stamp(own.decode("utf-8"))
    if not now or now == card.get("stamp"):
        return found
    from_ = _notes().get(card["file"])
    if from_ is None:
        return {**found, "state": "differs"}
    return {**found, "state": "newer"} if from_ == card.get("stamp") else {**found, "state": "yours", "news": bool(from_) and from_ != now}


def _find(name):
    card = skill_packs.cards().get(name)
    if not card or card.get("problem"):
        raise PackError("gone")
    return card, os.path.join(skill_packs.root(), card["file"])


def _temporary(path, data):
    """`data` in a new file beside `path`, for one move into its place."""
    handle, temporary = file_creation.mkstemp(prefix=".write-", suffix=".tmp", dir=os.path.dirname(path))
    with os.fdopen(handle, "wb") as target:
        target.write(data)
        target.flush()
        os.fsync(target.fileno())
    return temporary


def _with_text(raw, text, file):
    """The card's file `raw` with `text` as what the AI reads, all else kept."""
    if file.lower().endswith(".json"):
        data = json.loads(raw)
        return json.dumps({**data, "text": text.split("\n") if isinstance(data["text"], list) else text}, ensure_ascii=False, indent=2) + "\n"
    head = raw[:len(raw) - len(skill_packs.front(raw)[1].lstrip())]
    if not head.strip() and skill_packs.front(text)[1] != text:
        head = "---\n---\n"  # a text that itself begins with a line between two "---" is no list of the card's words
    return f"{head}{text}\n"


def save(name, text, was):
    """Card `name` says `text` from now on. `was`: the stamp of what the page showed. "saved", or PackError with a code."""
    card, path = _find(name)
    text = text.encode("utf-8", "replace").decode("utf-8").replace("\r\n", "\n").replace("\r", "\n").replace("\0", "").strip() if isinstance(text, str) else ""
    if not text:
        raise PackError("no_words")
    if was != card["stamp"]:
        raise PackError("changed")
    if text == card["text"]:
        return "saved"
    written = _with_text(skill_packs.read_text(path, CARD_BYTES), text, card["file"]).encode("utf-8")
    if len(written) > CARD_BYTES:
        raise PackError("too_long")
    own = shipped(card["file"])
    if own and card["file"] not in _notes():
        note(card["file"], card["stamp"] if skill_packs.stamp(own.decode("utf-8")) == card["stamp"] else "")
    temporary = _temporary(path, written)
    try:
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)
    return "saved"


def restore(name):
    """AMB's own text in card `name`'s place. What the user wrote goes to the Recycle Bin ("restored"); an untouched
    older copy of AMB's is simply replaced ("updated"); "current" when it is AMB's text already."""
    card, path = _find(name)
    own = shipped(card["file"])
    if not own:
        raise PackError("not_offered")
    now = skill_packs.stamp(own.decode("utf-8"))
    if card["stamp"] == now:
        return "current"
    temporary = _temporary(path, own)
    try:
        if _notes().get(card["file"]) == card["stamp"]:
            os.replace(temporary, path)
            result = "updated"
        else:
            move_to_trash(path)
            if os.path.lexists(path):
                raise PackError("in_use")
            rename_new(temporary, path)
            result = "restored"
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)
    note(card["file"], now)
    return result
