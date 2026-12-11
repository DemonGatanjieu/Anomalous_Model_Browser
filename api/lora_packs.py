"""A LoRA's word packs in the user's layer (<model>.anomalous.json): several sets of its own prompt words,
each with an optional name and an optional recommended strength. The first set is the LoRA's default and
is also kept in the older single fields (prompt_words, prompt_weight), so data saved before packs came is
the first pack as it is, and anything that reads those fields reads the default pack. No aiohttp here.
"""

import math
import re

WORDS_MAX = 1000
NAME_MAX = 40
PACKS_MAX = 12


def prompt_words(text):
    """A LoRA's words as kept: trimmed, each once (case aside), ", " between them."""
    seen, words = set(), []
    for piece in re.split(r"[,，;；\n]", str(text or "")[:WORDS_MAX]):
        word = piece.strip()
        if word and word.lower() not in seen:
            seen.add(word.lower())
            words.append(word)
    return ", ".join(words)


def prompt_weight(value):
    """The recommended strength as kept: a number from -10 to 10 (two decimals), None to clear it; ValueError else."""
    if value is None or value == "":
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ValueError("weight")
    number = float(value)
    if not math.isfinite(number) or not -10 <= number <= 10:
        raise ValueError("weight")
    return round(number, 2)


def clean_packs(value):
    """The packs as kept: [{name, words, weight}], at most PACKS_MAX, a pack with no words and no weight dropped.

    ValueError when it is no list or a weight is no number in range (nothing is saved then)."""
    if value is None:
        return []
    if not isinstance(value, list):
        raise ValueError("packs")
    packs = []
    for item in value[:PACKS_MAX]:
        if not isinstance(item, dict):
            raise ValueError("packs")
        pack = {"name": str(item.get("name") or "").strip()[:NAME_MAX],
                "words": prompt_words(item.get("words")), "weight": prompt_weight(item.get("weight"))}
        if pack["words"] or pack["weight"] is not None:
            packs.append(pack)
    return packs


def _kept_weight(value):
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) else None


def packs_of(user):
    """The packs a user layer holds, the single fields winning for the first (an older AMB may have edited them)."""
    try:
        packs = clean_packs(user.get("prompt_packs"))
    except ValueError:
        packs = []
    words = user.get("prompt_words")
    weight = _kept_weight(user.get("prompt_weight"))
    if not packs:
        words = prompt_words(words) if isinstance(words, str) else ""
        return [{"name": "", "words": words, "weight": weight}] if words or weight is not None else []
    first = dict(packs[0])
    if isinstance(words, str):
        first["words"] = prompt_words(words)
    if "prompt_weight" in user or isinstance(words, str):
        first["weight"] = weight
    return ([first] if first["words"] or first["weight"] is not None else []) + packs[1:]


def store_packs(user_data, packs):
    """Writes `packs` (cleaned) into a user layer: the list, and its first pack in the single fields."""
    user_data["prompt_packs"] = packs
    user_data["prompt_words"] = packs[0]["words"] if packs else ""
    if packs and packs[0]["weight"] is not None:
        user_data["prompt_weight"] = packs[0]["weight"]
    else:
        user_data.pop("prompt_weight", None)
    if not packs:
        user_data.pop("prompt_packs", None)


def follow_single_fields(user_data):
    """After the default's single fields were edited (the model editor): the list's first pack follows them."""
    if isinstance(user_data.get("prompt_packs"), list):
        store_packs(user_data, packs_of(user_data))


def packs_text(packs):
    """The packs in one line for the activity log: "name: words (0.8) / …"."""
    parts = []
    for pack in packs or []:
        text = f"{pack['name']}: {pack['words']}" if pack["name"] else pack["words"]
        if pack["weight"] is not None:
            text = f"{text} ({pack['weight']:g})".strip()
        parts.append(text)
    return " / ".join(parts)
