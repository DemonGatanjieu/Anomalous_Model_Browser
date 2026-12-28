"""The pictures a card of the Characters page (设定集) keeps as its own: the cover, the reference pictures, one for an outfit
or a pose. A copy, so clearing the gallery leaves the card as it was. Each is made again as a WebP, EDGE at most on its longer
side (no workflow or other metadata kept), in the `pictures` folder beside the cards, named by what it shows; one that no
card has any more goes to the Recycle Bin (notebooks.py). `directory` is the folder of the cards."""

import base64
import hashlib
import io
import os
import re

import folder_paths
from PIL import Image, ImageOps

from .trash import TrashUnavailable, move_to_trash
from .utils import resolve_within

FOLDER = "pictures"
EDGE = 1600
MAX_BYTES = 40 * 1024 * 1024
MAX_PIXELS = 100_000_000
NAME = re.compile(r"[0-9a-f]{24}\.webp")
ITEMS = ("outfits", "poses", "styles")  # what a character has several of (web/modules/cast_cards.js)


class PictureError(ValueError):
    pass


def path_of(directory, name):
    """The file of the picture `name`, "" when there is none."""
    if not isinstance(name, str) or not NAME.fullmatch(name):
        return ""
    path = resolve_within(directory, FOLDER, name)
    return path if os.path.isfile(path) else ""


def items_of(data, kind):
    """Card `data`'s outfits, poses or styles; what is none of them in a file changed by hand is passed over."""
    return [item for item in data[kind] if isinstance(item, dict)] if isinstance(data.get(kind), list) else []


def names_in(data):
    """The pictures card `data` has."""
    items = [item.get("pic") for kind in ITEMS for item in items_of(data, kind)]
    refs = data.get("refs") if isinstance(data.get("refs"), list) else []
    return {name for name in [data.get("cover_pic"), *refs, *items] if isinstance(name, str) and NAME.fullmatch(name)}


def _source(wanted):
    """What to open: a picture of output ({filename, subfolder}), or the bytes of one sent as a data URL."""
    if isinstance(wanted.get("image"), dict):
        image = wanted["image"]
        path = resolve_within(folder_paths.get_output_directory(), str(image.get("subfolder") or ""), str(image.get("filename") or ""))
        if not os.path.isfile(path):
            raise FileNotFoundError(path)
        return path
    data = wanted.get("data")
    if not isinstance(data, str) or not data.startswith("data:image/") or "," not in data or len(data) > MAX_BYTES * 4 // 3 + 100:
        raise PictureError("Expected a picture")
    try:
        return io.BytesIO(base64.b64decode(data.split(",", 1)[1], validate=True))
    except ValueError as error:
        raise PictureError("The picture could not be read") from error


def keep(directory, wanted):
    """Keeps a copy of the picture `wanted` names ({image} or {data}); its name."""
    source = _source(wanted)
    try:
        with Image.open(source) as opened:
            if opened.width * opened.height > MAX_PIXELS:
                raise PictureError("The picture is too large")
            opened.thumbnail((EDGE, EDGE), Image.Resampling.LANCZOS)
            picture = ImageOps.exif_transpose(opened)
            picture = picture.convert("RGBA" if "A" in picture.getbands() or "transparency" in picture.info else "RGB")
    except PictureError:
        raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
        raise PictureError("The picture could not be read") from error
    made = io.BytesIO()
    picture.save(made, "WEBP", quality=90, method=4)
    name = hashlib.sha256(made.getvalue()).hexdigest()[:24] + ".webp"
    target = resolve_within(directory, FOLDER, name)
    if not os.path.isfile(target):
        os.makedirs(os.path.dirname(target), exist_ok=True)
        temporary = f"{target}.tmp"
        with open(temporary, "wb") as file:
            file.write(made.getvalue())
        os.replace(temporary, target)
    return name


def drop(directory, names):
    """Moves these pictures to the Recycle Bin; where there is none they stay."""
    paths = [path for path in (path_of(directory, name) for name in names) if path]
    if not paths:
        return
    try:
        move_to_trash(*paths)
    except (TrashUnavailable, OSError):
        pass
