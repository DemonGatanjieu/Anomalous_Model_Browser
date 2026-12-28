"""What a character's card holds several of, outfits, poses and styles, and the models that go with one of them
(web/modules/cast_cards.js keeps them). A file can be changed by hand: what is none of them is passed over."""

ITEMS = ("outfits", "poses", "styles")


def items_of(data, kind):
    """Card `data`'s items of a kind of ITEMS."""
    return [item for item in data[kind] if isinstance(item, dict)] if isinstance(data.get(kind), list) else []


def item_models(data):
    """The models its items have, as the card keeps a model: (record, the folder one that names none is of)."""
    found = []
    for kind in ITEMS:
        for item in items_of(data, kind):
            loras = item.get("loras") if isinstance(item.get("loras"), list) else []
            found += [(item.get("mainModel"), "checkpoints"), *((lora, "loras") for lora in loras)]
    return [(record, folder) for record, folder in found if isinstance(record, dict) and isinstance(record.get("filename"), str) and record["filename"]]


def model_ref(record, folder):
    """A model as the card keeps it, or only its path: (its folder, its path in there)."""
    if not isinstance(record, dict):
        return (folder, str(record or ""))
    path = "/".join(part for part in (str(record.get("subfolder") or "").strip("/\\"), record.get("filename")) if part)
    return (record.get("type") or folder, path)
