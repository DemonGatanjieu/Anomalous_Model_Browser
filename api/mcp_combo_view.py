"""Read the model slots and recorded LoRA controls of a saved combo, in capture order."""

import os
import re

from .card_items import bio_of, control_of, item_models, items_of, model_notes, said


def _excerpt(text, limit):
    text = str(text or "").strip()
    return text if len(text) <= limit else text[:limit] + "…"


def _model_name(model):
    if isinstance(model, dict):
        return model.get("filename") or model.get("name") or ""
    return str(model or "")


def _controls(node, slot, linked):
    if slot.get("folder") != "loras":
        return {}
    mode = {2: "muted", 4: "bypassed"}.get(node.get("mode"))
    controls = {"node_state": mode} if mode else {}
    if slot.get("field") == "lora":
        row_id = re.fullmatch(r"lora_([1-9][0-9]{0,8})", str(slot.get("widget") or ""))
        rows = node.get("rows") or []
        index = int(row_id[1]) - 1 if row_id else -1
        if isinstance(rows, list) and 0 <= index < len(rows) and isinstance(rows[index], dict):
            row = rows[index]
            for field, key in (("strength", "strength_model"), ("strengthTwo", "strength_clip")):
                if type(row.get(field)) in (int, float):
                    controls[key] = row[field]
            if isinstance(row.get("on"), bool):
                controls["on"] = row["on"]
    elif node.get("type") in ("LoraLoader", "LoraLoaderModelOnly") and slot.get("widget") == "lora_name":
        for entry in node.get("widgets") or []:
            if isinstance(entry, (list, tuple)) and len(entry) == 2:
                key, value = entry
                if key in ("strength_model", "strength_clip") and (node["key"], key) not in linked and type(value) in (int, float):
                    controls[key] = value
    return controls


# What a character has several of, by the word an AI reads it under (web/modules/cast_cards.js keeps them).
SHEET_SHOWN = 12
SHEET = {"outfits": "outfits", "poses": "poses", "looks": "styles"}


def _search_text(note):
    data = note["data"]
    # All node model slot paths (including their basenames) are already in values.
    fields = [note["name"], data.get("bio"), data.get("note"), data.get("promptEn"), data.get("traits"), *(data.get("values") or {}).values(),
              *(item.get(key) for kind in SHEET.values() for item in items_of(data, kind) for key in ("name", "words")), *(_model_name(model) for model, _ in item_models(data))]
    if data.get("kind") != "nodes":
        fields.extend([_model_name(data.get("mainModel")), *map(_model_name, data.get("loras") or [])])
    return " ".join(str(value or "") for value in fields).lower()


class ComboIndex:
    def __init__(self, notes):
        self.notes = notes
        self.by_name = {}
        self.texts = None
        for note in notes:
            name = note["name"]
            if isinstance(name, str):
                self.by_name.setdefault(name, []).append(note)

    def select(self, query, terms, exact):
        named = self.by_name.get(query, [])
        if named or exact:
            return named, True
        if not terms:
            return self.notes, False
        if self.texts is None:
            self.texts = [_search_text(note) for note in self.notes]
        return [note for note, text in zip(self.notes, self.texts) if all(term in text for term in terms)], False


def _filed(data):
    """What the user made it a card of (a character, a style, a scene) and wrote down about it and its models; a character's
    outfits, poses and styles, each a name, the words that go into the prompt for it, the models that go with it, what the user
    noted about them, and the skeleton, depth map or draft of the control library a pose is bound to."""
    about = data.get("about")
    notes = model_notes(data)
    sheet = {word: [{"name": item.get("name") or "", "words": _excerpt(item.get("words") or ("" if kind == "styles" or control_of(item) else item.get("name")), 200),
                     **({"models": models} if (models := [_model_name(model) for model, _ in item_models({kind: [item]})]) else {}),
                     **({"model_notes": noted} if (noted := model_notes(item)) else {}), **({"note": told} if (told := said(item.get("note"))) else {}),
                     **({"control": control} if (control := control_of(item)) else {})}
                    for item in items_of(data, kind)[:SHEET_SHOWN]] for word, kind in SHEET.items()} if about == "character" else {}
    return {**({"card_of": about} if about in ("character", "style", "scene") else {}), **({"note": _excerpt(bio_of(data), 1200)} if bio_of(data) else {}),
            **({"made_for": said(data["ecosystem"])} if said(data.get("ecosystem")) else {}), **({"model_notes": notes} if notes else {}),
            **({"traits": _excerpt(data["traits"], 400)} if data.get("traits") else {}), **{word: items for word, items in sheet.items() if items}}


def combo_view(note, *, controls=True):
    """Return a readable card and the LoRA filenames used by the materials picker."""
    data = note.get("data") or {}
    if data.get("kind") == "nodes":
        structure = data.get("structure") or {}
        nodes = structure.get("nodes") or []
        by_key = {node["key"]: node for node in nodes if "key" in node}
        linked = {(link.get("to"), link.get("toName")) for link in structure.get("links") or []}
        values = data.get("values") or {}
        models, texts = [], []
        for slot in structure.get("slots") or []:
            label = slot.get("label") or slot.get("widget")
            value = values.get(slot["id"])
            if slot.get("kind") == "model":
                file = os.path.basename(str(value or "").replace("\\", "/"))
                models.append({"slot": label, "folder": slot.get("folder") or "", "file": file,
                               **(_controls(by_key.get(slot.get("node"), {}), slot, linked) if controls else {})})
            elif slot.get("kind") == "text":
                texts.append({"slot": label, "text": _excerpt(value, 400)})
        main = next((m["file"] for m in models if m["folder"] in ("checkpoints", "diffusion_models", "unet")), "")
        return {"name": note["name"], "kind": "node structure", "models": models, "texts": texts,
                "nodes": [n.get("name") or n.get("type") for n in nodes], "main_model": main,
                "prompt": texts[0]["text"] if texts else "", **_filed(data)}, [m["file"] for m in models if m["folder"] == "loras"]
    loras = [_model_name(lora) for lora in data.get("loras") or []]
    return {"name": note.get("name"), "base_model": data.get("baseModel") or "", "main_model": _model_name(data.get("mainModel")),
            "loras": loras, "prompt": _excerpt(data.get("promptEn"), 800), **_filed(data)}, loras


def candidate(card):
    """Enough of each matching combo to choose which name to inspect."""
    files = [m["file"] for m in card.get("models", []) if m["folder"] == "loras"]
    prompt = card["prompt"]
    if len(prompt) > 96:
        # Keep complete clauses so the preview never cuts through a model name or trigger phrase.
        boundary = max((m.start() for m in re.finditer(r"[,，;；。\n]", prompt[:96])), default=0)
        prompt = prompt[:boundary] + "…" if boundary else ""
    return {key: value for key, value in (("name", card["name"]), ("kind", card.get("kind")), ("card_of", card.get("card_of")),
            ("main_model", card["main_model"]), ("base_model", card.get("base_model")),
            ("loras", card.get("loras", files)), ("prompt_preview", prompt)) if value}
