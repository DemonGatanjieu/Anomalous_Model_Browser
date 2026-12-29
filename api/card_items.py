"""What a character's card holds several of, outfits, poses and styles, the models that go with one of them, and what the
user wrote down: who it is, a note on a model (web/modules/cast_cards.js keeps them). A file can be changed by hand: what is
none of them is passed over."""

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


def said(value):
    return value.strip() if isinstance(value, str) else ""


def bio_of(data):
    """Who card `data` is of, in the user's words; a card of before has them in its combo's note."""
    return said(data["bio"] if isinstance(data.get("bio"), str) else data.get("note"))


def model_notes(holder):
    """The user's notes on the models of a card, or of one item of it: {file name: note}. A node group has them beside its nodes, by
    path; one on a model that is no longer in it is left out."""
    if holder.get("kind") == "nodes":
        noted, values = holder.get("model_notes"), holder.get("values")
        there = {str(value).replace("\\", "/") for value in values.values()} if isinstance(values, dict) else set()
        return {path.rsplit("/", 1)[-1]: said(note) for path, note in noted.items() if path in there and said(note)} if isinstance(noted, dict) else {}
    loras = holder.get("loras") if isinstance(holder.get("loras"), list) else []
    records = [record for record in (holder.get("mainModel"), *loras) if isinstance(record, dict)]
    return {record["filename"]: said(record["note"]) for record in records if said(record.get("note")) and isinstance(record.get("filename"), str)}


def control_of(pose):
    """What of the control library a pose is bound to: {"id", "kind", "name"}, None for nothing."""
    ref = pose.get("control_ref")
    if not isinstance(ref, dict) or not said(ref.get("id")) or ref.get("kind") not in ("pose", "depth", "draft"):
        return None
    return {"id": ref["id"], "kind": ref["kind"], "name": said(ref.get("name"))}


def model_ref(record, folder):
    """A model as the card keeps it, or only its path: (its folder, its path in there)."""
    if not isinstance(record, dict):
        return (folder, str(record or ""))
    path = "/".join(part for part in (str(record.get("subfolder") or "").strip("/\\"), record.get("filename")) if part)
    return (record.get("type") or folder, path)
