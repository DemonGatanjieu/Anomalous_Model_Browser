"""Conditioning images from the control library: skeletons in the RGB BODY-18 convention of OpenPose ControlNets, depth maps and drafts."""
import hashlib
import io
import json
import math
import os
import re
from functools import lru_cache
from pathlib import Path

import folder_paths
from PIL import Image, ImageChops, ImageDraw, PngImagePlugin

from . import draft_notes, pose_presets as presets, sandbox
from .path_utils import file_creation, resolve_within

LIMBS = ((1, 2), (1, 5), (2, 3), (3, 4), (5, 6), (6, 7), (1, 8), (8, 9),
         (9, 10), (1, 11), (11, 12), (12, 13), (1, 0), (0, 14), (14, 16), (0, 15), (15, 17))
COLORS = ((255, 0, 0), (255, 85, 0), (255, 170, 0), (255, 255, 0), (170, 255, 0),
          (85, 255, 0), (0, 255, 0), (0, 255, 85), (0, 255, 170), (0, 255, 255),
          (0, 170, 255), (0, 85, 255), (0, 0, 255), (85, 0, 255), (170, 0, 255),
          (255, 0, 255), (255, 0, 170), (255, 0, 85))
SIZES = {"portrait": (832, 1216), "square": (1024, 1024), "landscape": (1216, 832)}
# A rendered picture in ComfyUI's input folder: amb_pose_<hash>.png for a skeleton, amb_depth_<hash>.png for a depth map,
# amb_draft_<hash>.png for a draft.
PREFIXES = {"pose": "amb_pose_", "depth": "amb_depth_", "draft": "amb_draft_"}
# A skeleton's picture carries, as this PNG text, the pose it was drawn from: placed() gives it back to be changed again.
PLACED = "amb_placed_pose"
SWAP = (0, 1, 5, 6, 7, 2, 3, 4, 11, 12, 13, 8, 9, 10, 15, 14, 17, 16)
STICKS = tuple(tuple(int(v * .6) for v in color) for color in COLORS)


def options(width, height, flip=False, scale=1., offset_y=0., offset_x=0., *, maximum=4096):
    for n in (width, height):
        if type(n) is not int or not 16 <= n <= maximum:
            raise ValueError(f"Dimensions must be integers between 16 and {maximum}.")
    if type(flip) is not bool:
        raise ValueError("flip must be boolean.")
    for n, low, high in ((scale, .5, 1.5), (offset_y, -.3, .3), (offset_x, -.5, .5)):
        if type(n) not in (float, int) or not low <= n <= high:
            raise ValueError("scale must be 0.5..1.5, offset_y -0.3..0.3, offset_x -0.5..0.5.")
    return width, height, flip, float(scale), float(offset_y), float(offset_x)


def frame(aspect, width, height, scale, offset_y, offset_x=0.):
    h = min(height, width / aspect) * scale
    w = h * aspect
    return w, h, (width - w) / 2 + offset_x * width, (height - h) / 2 + offset_y * height


def _figure(draw, person, box, flip, radius):
    w, h, dx, dy = box
    dots = []
    for i in range(18):
        p = person[SWAP[i] if flip else i]
        dots.append(None if p is None else (dx + (1 - p[0] if flip else p[0]) * w, dy + p[1] * h))
    for i, (a, b) in enumerate(LIMBS):
        if dots[a] is None or dots[b] is None:
            continue
        x, y = dots[a]
        vx, vy = (dots[b][0] - x) / 2, (dots[b][1] - y) / 2
        length = math.hypot(vx, vy)
        if length:
            # Rotated, tapered ellipse, matching the conditioning annotator's sticks.
            vertices = []
            for j in range(32):
                angle = math.tau * j / 32
                along, across = 1 + math.cos(angle), radius * math.sin(angle) / length
                vertices.append((x + along * vx - across * vy, y + along * vy + across * vx))
            draw.polygon(vertices, fill=STICKS[i])
    for p, color in zip(dots, COLORS):
        if p:
            x, y = p
            draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill=color)


def _mirror_rgb(pic):
    # The exact joint and stick palettes are distinct. Keep other RGB values intact.
    pixels = pic.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    bands = pixels.split()
    result = pixels.copy()
    palette = dict(zip(COLORS, (COLORS[i] for i in SWAP)))
    for i, (a, b) in enumerate(LIMBS):
        palette[STICKS[i]] = STICKS[LIMBS.index((SWAP[a], SWAP[b]))]
    for source, target in palette.items():
        if source != target:
            masks = [band.point([255 if v == channel else 0 for v in range(256)]) for band, channel in zip(bands, source)]
            mask = ImageChops.darker(masks[0], ImageChops.darker(masks[1], masks[2]))
            result.paste(target, (0, 0, *result.size), mask)
    return result


def draw(pose, width, height, flip=False, scale=1., offset_y=0., offset_x=0.):
    result = Image.new("RGB", (width, height))
    if "png" in pose:
        with Image.open(pose["png"]) as original:
            presets.check_png(original)
            pic = presets.rgb(original)
        kind = presets.kind_of(pose["id"])
        smooth = kind != "pose"
        # A draft fills the picture, its overhang cut evenly: a strip beside it would be drawn as part of the scene.
        w, h, dx, dy = draft_notes.frame(pic.width / pic.height, width, height) if kind == "draft" else \
            frame(pic.width / pic.height, width, height, scale, offset_y, offset_x)
        if flip:  # a skeleton's colors say left and right; a depth map or draft is only turned round
            pic = pic.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if smooth else _mirror_rgb(pic)
        less = int(min(pic.width / w, pic.height / h))
        if smooth and less > 1:  # smooth shades made much smaller: averaged, not sampled
            pic = pic.reduce(less)
        # Inverse mapping clips at the output edges; a tall/thin input never allocates an oversized intermediate.
        return pic.transform(result.size, Image.Transform.AFFINE, (pic.width/w, 0, -dx*pic.width/w,
                             0, pic.height/h, -dy*pic.height/h), Image.Resampling.BILINEAR if smooth else Image.Resampling.NEAREST)
    box = frame(pose.get("ratio", presets.ASPECTS[pose["aspect"]]), width, height, scale, offset_y, offset_x)
    pen = ImageDraw.Draw(result)
    for i, person in enumerate(pose["people"]):
        if pose.get("hidden"):
            person = [p if j not in pose["hidden"][i] else None for j, p in enumerate(person)]
        _figure(pen, person, box, flip, max(1, min(box[:2]) / 105))
    return result


def _version(pose_id):
    path = presets.locate(pose_id)
    if path is None:
        return presets.read(pose_id)["people"]
    stat = path.stat()
    return str(path), stat.st_mtime_ns, stat.st_size


@lru_cache(maxsize=64)
def _preview(pose_id, args, revision):
    output = io.BytesIO()
    pose = presets.read(pose_id)
    view = pose.get("view", {})
    draw(pose, *args[:2], args[2] ^ view.get("flip", False), view.get("scale", 1.),
         view.get("offset_y", 0.), view.get("offset_x", 0.)).save(output, "PNG")
    return output.getvalue()


def preview(pose_id, width, height, flip=False):
    args = options(width, height, flip, maximum=512)
    with sandbox.store_switch_lock, presets.LOCK:
        return _preview(pose_id, args, repr(_version(pose_id)))


def render(pose_id, width=832, height=1216, flip=..., scale=..., offset_y=..., offset_x=..., *, draft=None):
    with sandbox.store_switch_lock, presets.LOCK:
        return _render(pose_id, width, height, flip, scale, offset_y, offset_x, draft=draft)


def _render(pose_id, width, height, flip=..., scale=..., offset_y=..., offset_x=..., *, draft=None):
    if sandbox.is_on():
        raise PermissionError("Leave the sandbox to write a conditioning image to ComfyUI input.")
    pose = presets.read(pose_id)
    if draft is not None:
        if "png" in pose or not isinstance(draft, dict):
            raise ValueError("Expected an editable pose.")
        pose = {**pose, **presets.skeleton(draft)}
    fields = dict(flip=flip, scale=scale, offset_x=offset_x, offset_y=offset_y)
    view = {**pose.get("view", {}), **{k: v for k, v in fields.items() if v is not ...}}
    args = options(**{**view, "width": width, "height": height})
    key = json.dumps(["body18-v3", pose_id, _version(pose_id), args, pose.get("people"), pose.get("hidden"), pose.get("ratio"),
                      *([pose["build"]] if "build" in pose else [])])
    # The top of the input folder, where LoadImage lists its pictures: ComfyUI's page marked one in a
    # subfolder (the first amb_poses/) as missing media after a reload, and an AI told the user so.
    filename = PREFIXES[presets.kind_of(pose_id)] + hashlib.sha256(key.encode()).hexdigest()[:32] + ".png"
    root = Path(folder_paths.get_input_directory())
    file_creation.ensure_directory(root)
    target = Path(resolve_within(root, filename))
    if not target.is_file():
        image = draw(pose, *args)
        info = PngImagePlugin.PngInfo()
        if presets.kind_of(pose_id) == "pose":
            kept = ("id", "aspect", "people", "hidden", "ratio", "build") if "people" in pose else ("id",)
            view = dict(zip(("width", "height", "flip", "scale", "offset_y", "offset_x"), args))
            info.add_text(PLACED, json.dumps({**{key: pose[key] for key in kept if key in pose}, "view": view}))
        fd, temp = file_creation.mkstemp(dir=root, suffix=".tmp")
        try:
            with os.fdopen(fd, "wb") as out:
                image.save(out, "PNG", pnginfo=info)
            os.replace(temp, target)
        finally:
            Path(temp).unlink(missing_ok=True)
    return {"id": pose_id, "image": filename, "width": width, "height": height}


def _found(pic):
    """The one person of a skeleton drawn before its picture carried the pose, by the joints' colors. None: nobody, or several."""
    pic = presets.rgb(pic)
    bands, person = pic.split(), []
    for color in COLORS:
        masks = [band.point([255 if v == channel else 0 for v in range(256)]) for band, channel in zip(bands, color)]
        mask = ImageChops.darker(masks[0], ImageChops.darker(masks[1], masks[2]))
        box = mask.getbbox()
        if box is None:
            person.append(None)
            continue
        left, top, right, bottom = box
        # One dot is round and small; two of a color are two people.
        if max(right - left, bottom - top) > max(pic.size) / 25:
            return None
        person.append([(left + right) / 2 / pic.width, (top + bottom) / 2 / pic.height])
    return person if sum(p is not None for p in person) > 2 else None


def placed(image):
    """The pose behind a skeleton picture AMB put into ComfyUI's input folder: {id, view, aspect} and, unless it is a picture itself, its
    {people, hidden, ratio, build}. `id` is None once that library entry is gone."""
    if not isinstance(image, str) or not re.fullmatch(PREFIXES["pose"] + r"[a-f0-9]{32}\.png", image):
        raise ValueError("Expected a skeleton picture AMB placed.")
    path = Path(resolve_within(folder_paths.get_input_directory(), image))
    if path.stat().st_size > 32 << 20:
        raise ValueError("PNG exceeds 32 MiB.")
    with Image.open(path) as pic:
        presets.check_png(pic)
        raw = json.loads(pic.info.get(PLACED, "null"))
        if raw is None:
            person = _found(pic)
            if person is None:
                raise ValueError("No pose can be read back from this picture.")
            raw = {"people": [person], "ratio": pic.width / pic.height, "view": {"width": pic.width, "height": pic.height}}
    if not isinstance(raw, dict):
        raise ValueError("Invalid pose in the picture.")
    pose_id = raw.get("id")
    try:
        known = pose_id is not None and presets.kind_of(pose_id) == "pose" and ("people" in presets.read(pose_id)) == ("people" in raw)
    except (OSError, ValueError):
        known = False
    if "people" not in raw:
        if not known:
            raise FileNotFoundError("That pose is gone.")
        return {"id": pose_id, "view": presets.framing(raw)}
    pose = presets.skeleton(raw)
    aspect = raw.get("aspect") or presets.closest_aspect(pose.get("ratio", 1))
    if not isinstance(aspect, str) or aspect not in presets.ASPECTS:
        raise ValueError("Unknown aspect.")
    return {"id": pose_id if known else None, "aspect": aspect, **pose}


def render_for_canvas(pose_id, line, overrides):
    """Use a valid latent size as a pair; each explicit dimension overrides its own axis."""
    with sandbox.store_switch_lock, presets.LOCK:
        width, height = line.get("width"), line.get("height")
        if not ("width" in overrides and "height" in overrides):
            try:
                options(width, height)
            except ValueError:
                source = overrides.get("draft") or presets.read(pose_id)
                w, h = SIZES[source["aspect"]]
                view = source.get("view", {})
                width, height = view.get("width", w), view.get("height", h)
        return _render(pose_id, **{"width": width, "height": height, **overrides})


def file_error(exc):
    """Keep our own actionable library refusals; operating-system messages may contain paths."""
    if isinstance(exc, Image.UnidentifiedImageError):
        return "Expected a readable PNG."
    if isinstance(exc, (PermissionError, FileNotFoundError, FileExistsError)) and exc.errno is None:
        return str(exc)
    return "Could not read or write the pose file."


def load_image_value(image):
    """LoadImage's value for a picture in the input folder. A top-level one goes in by its bare name, so the
    page reads its list anew when the picture is new to it (a value it does not list is "missing media");
    only a subfolder path, which the list never holds, keeps ComfyUI's own " [input]" mark."""
    return image + " [input]" if "/" in image or "\\" in image else image
