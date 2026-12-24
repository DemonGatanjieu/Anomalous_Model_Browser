"""Pictures in a task. brief() says what made one in a few words (models, LoRAs, prompts, size, sampler; read
from the picture's own workflow by ai_run_map.py), so one that goes with a message (ai_message_refs.py)
needs no describing. mark_gone() tells the page which of a task's pictures were deleted since. save_upload()
keeps a picture the user dropped or pasted into a message in the output folder's ai_inbox, so the gallery has
it and the message carries it like any other: read as a picture first, size-capped, never over a file.
to_input() puts one where ComfyUI's LoadImage reads."""

import hashlib
import io
import json
import os
import re
import time

from PIL import Image

from .path_utils import file_creation
from . import ai_run_map, ai_tasks
from .image_search import read_png_text
from .mcp_tools import ToolError, _resolve_image

INBOX = "ai_inbox"  # under the output folder
MAX_UPLOAD = 25 * 1024 * 1024
UPLOAD_TYPES = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp", "GIF": ".gif"}


class PicturesError(ValueError):
    pass


def brief(path):
    """What made the picture at `path`, from its own workflow: {models, loras, positive, negative, size, sampler} or {}."""
    try:
        prompt = json.loads((read_png_text(path) if path.lower().endswith(".png") else {}).get("prompt") or "null")
        shape = ai_run_map.map_of(prompt) if isinstance(prompt, dict) else None
    except (OSError, ValueError):
        shape = None
    if not shape:
        return {}
    out = {}
    for box in shape["boxes"]:
        facts = box["facts"]
        if box["role"] == "model" and facts.get("file"):
            out.setdefault("models", []).append(facts["file"])
        elif box["role"] == "lora" and facts.get("file"):
            out.setdefault("loras", []).append(f"{facts['file']} ({facts.get('strength', '?')})")
        elif box["role"] == "prompt" and facts.get("text"):
            out.setdefault("negative" if facts.get("polarity") == "negative" else "positive", facts["text"])
        elif box["role"] == "sampler":
            out["sampler"] = {key: facts[key] for key in ("steps", "cfg", "sampler_name", "scheduler", "denoise") if key in facts}
        if facts.get("width") and "size" not in out:
            out["size"] = f"{facts['width']}x{facts['height']}"
    return out


def mark_gone(task):
    """Marks each output picture `task` shows (results, panels, marks) that is no longer in the output
    folder, deleted or moved: "gone": true, so the page says so instead of a broken picture."""
    root = ai_tasks.folder_paths.get_output_directory()

    def walk(value):
        if isinstance(value, dict):
            if value.get("folder") == "output" and value.get("filename") and \
                    not os.path.isfile(os.path.join(root, value.get("subfolder") or "", value["filename"])):
                value["gone"] = True
            for item in value.values():
                walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)

    walk((task or {}).get("steps"))
    return task


def save_upload(data, name="", now=None):
    """Keeps picture bytes `data` (the file's own name `name`, for its stem) in output/ai_inbox.
    Returns its "ai_inbox/name.ext"."""
    if not data or len(data) > MAX_UPLOAD:
        raise PicturesError(f"A picture up to {MAX_UPLOAD // (1024 * 1024)} MB")
    try:
        with Image.open(io.BytesIO(data)) as image:
            kind = image.format
            image.verify()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise PicturesError("Not a picture Anomalous can read (PNG, JPEG, WebP or GIF)")
    if kind not in UPLOAD_TYPES:
        raise PicturesError("Not a picture Anomalous can read (PNG, JPEG, WebP or GIF)")
    stem = re.sub(r"[^\w\- ]+", "", os.path.splitext(os.path.basename(str(name or "")))[0]).strip()[:60] or "pasted"
    folder = os.path.join(ai_tasks.folder_paths.get_output_directory(), INBOX)
    file_creation.ensure_directory(folder)
    stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(time.time() if now is None else now))
    for count in range(1, 100):
        filename = f"{stem}_{stamp}{'' if count == 1 else f' ({count})'}{UPLOAD_TYPES[kind]}"
        try:
            with file_creation.open_new(os.path.join(folder, filename)) as out:  # never over a file
                out.write(data)
        except FileExistsError:
            continue
        return f"{INBOX}/{filename}"
    raise PicturesError("No free name for the picture")


def to_input(image):
    """Picture `image` as a file in ComfyUI's input folder, where LoadImage reads (a control block's
    reference, run_workflow's image): its name there. One already there stays itself; an output picture
    ("subfolder/name.png") is copied, its transparency kept (LoadImage's MASK), named by its content so
    the same picture is one file, never over another. Not "name.png [output]": ComfyUI's page flags that
    as a missing file once its run history is gone, though LoadImage reads it."""
    from .mcp_tools import _resolve_folder_image

    rel = str(image or "").replace("\\", "/").strip("/")
    if rel.endswith(" [output]"):  # ComfyUI's mark for an output picture, as Load Image shows it
        rel = rel[: -len(" [output]")]
    try:
        return _resolve_folder_image(rel, "input")[0]
    except ToolError:
        pass
    with open(_resolve_image(rel)[1], "rb") as source:
        data = source.read()
    name = f"anomalous_reference_{hashlib.sha1(data).hexdigest()[:12]}.png"
    target = os.path.join(ai_tasks.folder_paths.get_input_directory(), name)
    if not os.path.isfile(target):
        try:
            with Image.open(io.BytesIO(data)) as picture, file_creation.open_new(target) as out:
                clear = "A" in picture.getbands() or "transparency" in picture.info
                picture.convert("RGBA" if clear else "RGB").save(out, "PNG")
        except FileExistsError:
            pass  # the same picture, copied a moment ago
        except OSError:
            raise ToolError(f"{image} cannot be read as a picture.")
    return name
