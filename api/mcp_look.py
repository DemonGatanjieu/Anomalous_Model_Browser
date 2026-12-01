"""zoom_image, the AI's closer look: part of a picture (in ComfyUI's output, input or temp folder)
cut out and shown larger, and the same part of a second picture beside it to compare a before
and an after, attached to the answer. It reads only: the pictures stay as they are. With it an AI
need not crop, enlarge or compare pictures with code of its own (each such command asks the user
to allow it). The region is in fractions of the picture, as the user's marks give theirs."""

import base64
import io
import subprocess

from PIL import Image

from . import evolution_engine
from .engine_proof_sheet import proof_sheet
from .mcp_tools import ToolError, _resolve_folder_image, _tool

MIN_SIZE, MAX_SIZE, DEFAULT_SIZE = 256, 1024, 768
MAX_ENLARGE = 4  # a tiny part is shown at most this many times its size
MIN_PIXELS = 8


def _box(region, width, height):
    """Region {x, y, width, height} (fractions 0-1, default the whole picture) as a pixel box."""
    region = region if isinstance(region, dict) else {}
    try:
        x, y = (min(1.0, max(0.0, float(region.get(key, 0)))) for key in ("x", "y"))
        w, h = (min(1.0, max(0.0, float(region.get(key, 1)))) for key in ("width", "height"))
    except (TypeError, ValueError):
        raise ToolError("region is {x, y, width, height}, each a fraction 0-1 of the picture.")
    left, top = round(x * width), round(y * height)
    right, bottom = min(width, round((x + w) * width)), min(height, round((y + h) * height))
    if right - left < MIN_PIXELS or bottom - top < MIN_PIXELS:
        raise ToolError(f"The region is under {MIN_PIXELS} pixels across; give a larger one.")
    return left, top, right, bottom


def _part(path, region, size):
    """(facts, MCP image item) of `region` of the picture at `path`, its longer side `size` at most."""
    try:
        with Image.open(path) as picture:
            box = _box(region, picture.width, picture.height)
            part = picture.crop(box).convert("RGB")
            whole = f"{picture.width}x{picture.height}"
    except (OSError, ValueError, Image.DecompressionBombError):
        raise ToolError("The picture cannot be read.")
    scale = min(size / max(part.size), MAX_ENLARGE)
    shown = part.resize((max(1, round(part.width * scale)), max(1, round(part.height * scale))), Image.LANCZOS)
    data = io.BytesIO()
    shown.save(data, "JPEG", quality=88)
    facts = {"picture": whole, "region": f"x {box[0]}-{box[2]}, y {box[1]}-{box[3]} px", "shown": f"{shown.width}x{shown.height}"}
    return facts, {"type": "image", "data": base64.b64encode(data.getvalue()).decode("ascii"), "mimeType": "image/jpeg"}


def _sheet(paths, region, size, grid):
    region = {} if region is None else region
    keys = ("x", "y", "width", "height")
    if not isinstance(region, dict) or region.keys() - set(keys):
        raise ToolError("region takes x, y, width, height as fractions.")
    fractions = [region.get(key, default) for key, default in zip(keys, (0, 0, 1, 1))]
    if any(type(v) not in (int, float) or not 0 <= v <= 1 for v in fractions) or min(fractions[2:]) <= 0:
        raise ToolError("Use fractions 0-1 and a positive crop size.")
    try:
        result = evolution_engine.native_or(
            lambda: evolution_engine.invoke({"op": "proof_sheet", "paths": paths, "region": fractions,
                                             "size": size, "grid": grid}, timeout=30),
            lambda: proof_sheet(paths, fractions, size, grid),
        )
    except (RuntimeError, OSError, ValueError, Image.DecompressionBombError, subprocess.TimeoutExpired) as error:
        raise ToolError("Cannot render sheet. Use readable PNG/JPEG/WebP up to 32 MP and a crop at least 8 pixels across.") from error
    return {"panels": result["panels"], **({"grid": "source percent, x right / y down"} if grid else {})}, [
        {"type": "image", "data": result["data"], "mimeType": "image/jpeg"}]


def zoom_image(image, region=None, folder="output", compare_with="", compare_folder="", size=DEFAULT_SIZE, grid=False):
    try:
        size = min(MAX_SIZE, max(MIN_SIZE, int(size)))
    except (TypeError, ValueError):
        raise ToolError(f"size is {MIN_SIZE}-{MAX_SIZE} pixels.")
    if folder not in ("input", "output", "temp") or compare_folder not in ("", "input", "output", "temp"):
        raise ToolError("Put subfolders in image/compare_with (e.g. album/a.png). folder selects output, input or temp.")
    rel, path = _resolve_folder_image(image, folder)
    if not isinstance(grid, bool) or not isinstance(compare_with, (str, list)):
        raise ToolError("grid takes true/false; compare_with takes a filename or 1-3 filenames.")
    if isinstance(compare_with, list) or grid:
        others = compare_with if isinstance(compare_with, list) else [compare_with] if compare_with else []
        if (isinstance(compare_with, list) and not others) or len(others) > 3 or any(not isinstance(n, str) or not n for n in others):
            raise ToolError("compare_with lists 1-3 picture names.")
        paths = [path, *(_resolve_folder_image(n, compare_folder or folder)[1] for n in others)]
        return _sheet(paths, region, size, grid)
    facts, item = _part(path, region, size)
    answer = {"image": rel, "folder": folder, **facts}
    extra = [item]
    if compare_with:
        other_folder = compare_folder or folder
        other_rel, other_path = _resolve_folder_image(compare_with, other_folder)
        other_facts, other_item = _part(other_path, region, size)
        answer["compare_with"] = {"image": other_rel, "folder": other_folder, **other_facts}
        answer["note"] = "Two pictures are attached: first image, then compare_with, the same region of each."
        extra.append(other_item)
    return answer, extra


_REGION = {"type": "object", "description": "Fractions 0-1, like the user's marks; default all.",
           "properties": {name: {"type": "number", "minimum": 0, "maximum": 1} for name in ("x", "y", "width", "height")}}
_FOLDER = {"type": "string", "enum": ["output", "input", "temp"], "default": "output"}

LOOK_TOOLS = dict([
    _tool("zoom_image", "Look closer at a picture",
          "Inspect a crop. compare_with: filename for two attachments, or 1-3 names for one sheet in reading order. "
          "grid labels original-image percentages for repaint. Sheets: PNG/JPEG/WebP. Private: local checks only.",
          zoom_image, {"image": {"type": "string", "description": "Relative name including subfolder."}, "region": _REGION, "folder": _FOLDER, "grid": {"type": "boolean"},
                       "compare_with": {"oneOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}, "maxItems": 3}]},
                       "compare_folder": {"type": "string", "enum": ["output", "input", "temp"]},
                       "size": {"type": "integer", "minimum": MIN_SIZE, "maximum": MAX_SIZE, "default": DEFAULT_SIZE}},
          ["image"]),
])
