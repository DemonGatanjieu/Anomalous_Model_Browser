"""What a draft in the control library keeps beside its picture (pose_presets.py, kind "draft"): where it came from, the
SVG it was drawn from, the things in it with their words and boxes, and one mask per person of a 3D scene. And the two
things made of them: the box prompt MOSS-Image reads and the drawing's place in a picture of another shape. No files here."""
import base64
import binascii
import io
import json
import math

from PIL import Image, ImageOps

from .svg_check import ID, LABELS, MAX_BYTES

ORIGINS = ("picture", "svg", "3d")
MAX_ITEMS, MAX_MASKS = 80, 8
MAX_WORDS, MAX_SUMMARY = 1000, 4000
MASK_SIDE = 768
FULL_VIEW = "Full camera view"


def _words(value, limit, what):
    if not isinstance(value, str) or len(value) > limit:
        raise ValueError(f"{what} needs at most {limit} characters.")
    return " ".join(value.split())


def item(raw):
    """One thing in the picture: {label, caption, box [left, top, right, bottom] in fractions of it, id?}."""
    if not isinstance(raw, dict) or raw.get("label") not in LABELS:
        raise ValueError("Each item needs a label: object, character or text.")
    box = raw.get("box")
    if (not isinstance(box, (list, tuple)) or len(box) != 4 or
            not all(type(n) in (int, float) and math.isfinite(n) and -.01 <= n <= 1.01 for n in box)
            or box[0] >= box[2] or box[1] >= box[3]):
        raise ValueError("Each item needs a box [left, top, right, bottom] from 0 to 1.")
    name = raw.get("id")
    if name is not None and (not isinstance(name, str) or not ID.fullmatch(name)):
        raise ValueError("An item's id is letters, digits, - and _.")
    return {"label": raw["label"], "caption": _words(raw.get("caption", ""), MAX_WORDS, "An item's caption"),
            "box": [round(min(1, max(0, n)), 4) for n in box], **({"id": name} if name else {})}


def check(raw):
    """The kept notes, each part checked again when it is read."""
    if not isinstance(raw, dict) or raw.get("origin", "picture") not in ORIGINS:
        raise ValueError("Invalid draft notes.")
    items, masks, svg = raw.get("items", []), raw.get("masks", {}), raw.get("svg", "")
    if not isinstance(items, list) or len(items) > MAX_ITEMS or not isinstance(masks, dict) or len(masks) > MAX_MASKS:
        raise ValueError(f"A draft keeps at most {MAX_ITEMS} items and {MAX_MASKS} masks.")
    if not isinstance(svg, str) or len(svg) > MAX_BYTES * 2:
        raise ValueError("The kept SVG is too large.")
    if any(not ID.fullmatch(str(name)) or not isinstance(data, str) or len(data) > 400_000 for name, data in masks.items()):
        raise ValueError("Invalid mask.")
    return {"origin": raw.get("origin", "picture"), "summary": _words(raw.get("summary", ""), MAX_SUMMARY, "The summary"),
            "items": [item(one) for one in items], "masks": masks, "svg": svg}


def small_mask(data):
    """A person's mask (PNG bytes, white on them) as a small two-tone PNG in base64."""
    with Image.open(io.BytesIO(data)) as picture:
        if picture.format != "PNG" or picture.width * picture.height > 4096 ** 2:
            raise ValueError("Expected a PNG mask.")
        picture = picture.convert("L")
    picture.thumbnail((MASK_SIDE, MASK_SIDE))
    out = io.BytesIO()
    picture.point(lambda value: 255 if value > 127 else 0).convert("1").save(out, "PNG", optimize=True)
    return base64.b64encode(out.getvalue()).decode("ascii")


def hides(masks):
    """Each mask turned round (dark on the person) as a data URI, for svg_check.for_page."""
    out = {}
    for name, data in masks.items():
        try:
            with Image.open(io.BytesIO(base64.b64decode(data, validate=True))) as picture:
                turned = ImageOps.invert(picture.convert("L"))
        except (binascii.Error, OSError):
            raise ValueError(f"The mask of {name} cannot be read.") from None
        buffer = io.BytesIO()
        turned.save(buffer, "PNG", optimize=True)
        out[name] = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")
    return out


def from_moss(prompt, width, height):
    """The box prompt of a 3D scene (the 3D director's moss.json, pixels round the middle of `width`×`height`) as
    {summary, items}; its last box, the whole view, is written anew for the size a picture is made at."""
    try:
        summary, rows = prompt["summary"]["caption"], prompt["items"]
        if prompt.get("bbox_format") != "yxyx" or prompt.get("bbox_coord_space") != "abs_centralized":
            raise ValueError("Expected a box prompt with yxyx boxes round the middle.")
        items = []
        for row in rows:
            if str(row["caption"]).startswith(FULL_VIEW):
                continue
            top, left, bottom, right = row["bbox"]
            box = [(left + width // 2) / width, (top + height // 2) / height, (right + width // 2) / width, (bottom + height // 2) / height]
            box = [min(1, max(0, n)) for n in box]
            if box[0] < box[2] and box[1] < box[3]:
                items.append(item({"label": row["label"], "caption": row["caption"], "box": box}))
    except (KeyError, TypeError) as error:
        raise ValueError(f"Not a box prompt: {error}.") from None
    return {"summary": _words(summary, MAX_SUMMARY, "The summary"), "items": items}


def merged(under, over):
    """The items of a draft drawn on another: a part named like one underneath takes its place."""
    names = {one["id"] for one in over if one.get("id")}
    return [one for one in under if one.get("id") not in names] + over


def frame(ratio, width, height):
    """Where a picture of `ratio` lies when it covers `width`×`height`: (w, h, left, top), its middle in the middle."""
    h = max(height, width / ratio)
    w = h * ratio
    return w, h, (width - w) / 2, (height - h) / 2


def whole_view(words):
    """What a canvas's prompt says of the whole picture: a box prompt's summary, else all of it."""
    plain = words
    for mark in "{}|":
        plain = plain.replace("\\" + mark, mark)
    try:
        words = json.loads(plain)["summary"]["caption"]
    except (ValueError, KeyError, TypeError):
        pass
    return " ".join(str(words).split())[:MAX_SUMMARY]


def box_prompt(notes, ratio, width, height, caption):
    """The one-line box prompt for a `width`×`height` picture of this draft, `caption` saying the whole of it; "" when it has no boxes."""
    if not notes["items"]:
        return ""
    w, h, dx, dy = frame(ratio, width, height)
    rows = []
    for one in notes["items"]:
        left, top, right, bottom = one["box"]
        edges = [round(min(height, max(0, dy + top * h))), round(min(width, max(0, dx + left * w))),
                 round(min(height, max(0, dy + bottom * h))), round(min(width, max(0, dx + right * w)))]
        if edges[0] >= edges[2] or edges[1] >= edges[3]:
            continue  # cropped away
        rows.append({"label": one["label"], "caption": _spoken(one["caption"]),
                     "bbox": [edges[0] - height // 2, edges[1] - width // 2, edges[2] - height // 2, edges[3] - width // 2]})
    rows.append({"label": "object", "caption": f"{FULL_VIEW}: the entire {width} x {height} scene from edge to edge, with all the space around "
                 "the subjects. Every subject stays at the place and size its box gives it. No zooming in, no recentering, no border.",
                 "bbox": [-(height // 2), -(width // 2), height - height // 2, width - width // 2]})
    return json.dumps({"summary": {"canvas": "single", "caption": _spoken(caption)}, "items": rows,
                       "bbox_coord_space": "abs_centralized", "bbox_format": "yxyx"}, ensure_ascii=False, separators=(",", ":"))


def _spoken(words):
    """Without round brackets, which ComfyUI reads as weights."""
    return " ".join(words.replace("(", ", ").replace(")", "").split()).replace(" ,", ",")


def on_canvas(prompt):
    """`prompt` as ComfyUI's page must hold it: the page reads { | } as choices to draw from and // as a remark."""
    for mark in "{}|":
        prompt = prompt.replace(mark, "\\" + mark)
    return prompt.replace("//", "/ /").replace("/*", "/ *")


def picture_size(ratio, width=None, height=None, own=()):
    """A size to make a draft of `ratio` at: about as many pixels as `width`×`height` (else a megapixel), sides in steps of 16;
    the draft's `own` size in pixels when that is about it."""
    area = width * height if width and height else 1024 * 1024
    if width and height and abs(math.log(width / height / ratio)) < .03:
        return width, height
    if own and not any(side % 16 for side in own) and .85 < own[0] * own[1] / area < 1.15:
        return tuple(own)
    wide = math.sqrt(area * ratio)
    return tuple(max(256, min(4096, round(side / 16) * 16)) for side in (wide, wide / ratio))
