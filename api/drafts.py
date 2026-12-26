"""Drafts made for the control library: an AI's SVG drawn by the open page and laid on white or on an earlier draft, and
the whole result of a 3D scene handed over by Anomalous Stage. Each is a new asset; nothing is ever written over."""
import base64
import binascii
import io
import math
import re
import uuid

from PIL import Image

from . import draft_notes, pose_presets, svg_check

MAX_PICTURE = 32 << 20
SIDES = (256, 2048)


def picture_of(data, what="picture"):
    """A PNG given as base64, opened and checked."""
    if not isinstance(data, str) or len(data) > MAX_PICTURE * 4 // 3 + 4:
        raise ValueError(f"The {what} is a PNG in base64, at most {MAX_PICTURE >> 20} MB.")
    try:
        picture = Image.open(io.BytesIO(base64.b64decode(data, validate=True)))
        pose_presets.check_png(picture)
        picture.load()
    except (binascii.Error, OSError):
        raise ValueError(f"The {what} cannot be read as a PNG.") from None
    return picture


def title_of(title, fallback):
    if title in (None, ""):
        return fallback
    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 60:
        raise ValueError("title needs 1 to 60 characters.")
    return title.strip()


def new_name(kind):
    return f"{kind}-{uuid.uuid4().hex[:12]}"


def _pixels(frame, under):
    """The drawing's size in pixels: the draft's underneath, else its own frame brought between SIDES, near a megapixel when small."""
    wide, tall = frame[2:]
    if under:
        w, h = under["pixels"]
        if abs(math.log((wide / tall) / (w / h))) > .02:
            raise svg_check.SvgError(f'Drawn over {under["id"]}, the SVG needs its frame: viewBox="0 0 {w} {h}".')
        return w, h
    scale = 1 if min(wide, tall) >= 512 and max(wide, tall) <= SIDES[1] else math.sqrt(1024 * 1024 / (wide * tall))
    scale = min(scale, SIDES[1] / max(wide, tall))
    if min(wide, tall) * scale < SIDES[0]:
        raise svg_check.SvgError("The drawing is too long and thin: at most 1:8.")
    return tuple(round(side * scale / 8) * 8 for side in (wide, tall))


def draw(svg, page, title=None, over=None):
    """A drawing as a new draft. `page(request)` has the open page draw it: {png (base64, clear where nothing is), boxes
    {part id: [left, top, right, bottom] or None}}. Returns (summary, picture, what the AI should know)."""
    drawing = svg_check.check(svg)
    under = None
    if over is not None:
        under = pose_presets.read(over)
        if "draft" not in under:
            raise svg_check.SvgError("over names a draft (draft:…).")
    notes = under["draft"] if under else {"summary": "", "items": [], "masks": {}}
    unknown = sorted({part["behind"] for part in drawing["parts"] if part.get("behind")} - set(notes["masks"]))
    if unknown:
        raise svg_check.SvgError(f"data-behind={unknown[0]}: " + (f"this draft has masks of {', '.join(notes['masks'])}." if notes["masks"]
                                                                   else "only a draft from Anomalous Stage, given as over, has masks of its people."))
    width, height = _pixels(drawing["frame"], under)
    drawn = page({"svg": svg_check.for_page(drawing["svg"], width, height, draft_notes.hides(notes["masks"])),
                  "width": width, "height": height, "parts": [part["id"] for part in drawing["parts"]]})
    if not isinstance(drawn, dict):
        raise ValueError("The page did not draw the SVG.")
    layer = picture_of(drawn.get("png"), "drawing").convert("RGBA")
    if layer.size != (width, height):
        raise ValueError("The page drew the SVG at another size.")
    ground = Image.new("RGBA", layer.size, "white")
    if under:
        with Image.open(under["png"]) as picture:
            ground.paste(pose_presets.rgb(picture))
    picture = Image.alpha_composite(ground, layer).convert("RGB")
    boxes = drawn.get("boxes") if isinstance(drawn.get("boxes"), dict) else {}
    items = [draft_notes.item({"id": part["id"], "label": part["label"], "caption": part["caption"], "box": boxes[part["id"]]})
             for part in drawing["parts"] if boxes.get(part["id"])]
    unseen = [part["id"] for part in drawing["parts"] if not boxes.get(part["id"])]
    record = {"origin": notes["origin"] if under else "svg", "summary": notes["summary"], "masks": notes["masks"],
              "items": draft_notes.merged(notes["items"], items), "svg": drawing["svg"]}
    veil = under.get("veil") if under else None
    saved = pose_presets.keep("draft", new_name("draft"), title_of(title, "Draft"), picture, record, veil)
    return saved, picture, {"boxes": {one["id"]: [round(n, 2) for n in one["box"]] for one in items},
                            **({"not_seen": unseen} if unseen else {}), **({"left_out": drawing["removed"]} if drawing["removed"] else {})}


def take_scene(data):
    """What Anomalous Stage hands over ({title, shaded, moss, size, masks?, depth?, pose?}: PNGs in base64) as library
    assets: the grey picture with its boxes and masks as a draft, the depth map and the skeleton beside it. All is checked
    before anything is kept."""
    title = title_of(data.get("title"), "3D")
    shaded = picture_of(data.get("shaded"), "shaded picture")
    size, masks = data.get("size"), data.get("masks") or {}
    if not isinstance(size, list) or len(size) != 2 or any(type(n) is not int or not 64 <= n <= 4096 for n in size) or not isinstance(masks, dict):
        raise ValueError("Expected size [width, height] of the box prompt, and masks by name.")
    if len(masks) > draft_notes.MAX_MASKS:
        raise ValueError(f"At most {draft_notes.MAX_MASKS} masks.")
    notes = {"origin": "3d", **(draft_notes.from_moss(data["moss"], *size) if data.get("moss") else {}),
             "masks": {name: draft_notes.small_mask(_bytes(mask)) for name, mask in masks.items() if re.fullmatch(svg_check.ID, str(name))}}
    draft_notes.check(notes)
    depth = picture_of(data["depth"], "depth map") if data.get("depth") else None
    pose = data.get("pose")
    figure = None
    if pose is not None:
        if not isinstance(pose, dict):
            raise ValueError("Expected the pose as an object with people.")
        figure = {**pose_presets.skeleton({key: pose[key] for key in ("people", "hidden") if key in pose}), "ratio": shaded.width / shaded.height}
        pose_presets.skeleton(figure)
    names = {"zh": title, "en": title}
    out = {"draft": pose_presets.keep("draft", new_name("scene"), title, shaded, notes)["id"]}
    if depth:
        out["depth"] = pose_presets.keep("depth", new_name("scene"), title, depth)["id"]
    if figure:
        aspect = pose_presets.closest_aspect(shaded.width / shaded.height)
        out["pose"] = pose_presets.save({**figure, "name": new_name("scene"), "title": names, "aspect": aspect})["id"]
    return {**out, "boxes": len(notes.get("items", [])), "masks": sorted(notes["masks"])}


def _bytes(data):
    if not isinstance(data, str) or len(data) > MAX_PICTURE:
        raise ValueError("Each mask is a PNG in base64.")
    try:
        return base64.b64decode(data, validate=True)
    except binascii.Error:
        raise ValueError("Each mask is a PNG in base64.") from None
