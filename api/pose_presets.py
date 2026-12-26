"""Original BODY-18 figures and the user's control library: poses (one JSON or PNG each), depth maps and drafts (one PNG each)."""
import hashlib
import json
import math
import os
import re
from pathlib import Path
from threading import RLock

import folder_paths
from PIL import Image, PngImagePlugin

from . import draft_notes, media_veils, sandbox, trash
from .path_utils import file_creation, atomic_write_json, rename_new, resolve_within

ASPECTS = {"portrait": 2 / 3, "square": 1, "landscape": 1.5}
BUILTINS = {p["id"]: p for p in json.loads((Path(__file__).parent / "data/pose_presets.json").read_bytes())}
# What a new skeleton starts from: someone standing, arms a little out. In no list; a page sends it back changed.
BLANK = {"id": "blank", "category": "standing", "aspect": "portrait", "title": {"zh": "新姿势", "en": "New pose"}, "desc": {"zh": "", "en": ""},
         "people": [[[.5, .15], [.5, .228], [.401, .24], [.341, .357], [.296, .468], [.599, .24], [.659, .357], [.704, .468], [.437, .53],
                     [.426, .714], [.413, .9], [.563, .53], [.574, .714], [.587, .9], [.478, .134], [.522, .134], [.449, .146], [.551, .146]]]}
MAX_PIXELS = 4096 ** 2
# What an id's prefix says: the kind of asset, its folder under user/anomalous and the files it may be kept in.
KINDS = {"user": ("pose", "poses", (".json", ".png")), "depth": ("depth", "depths", (".png",)), "draft": ("draft", "drafts", (".png",))}
PREFIXES = {kind: prefix for prefix, (kind, _folder, _files) in KINDS.items()}
# An asset read from a picture the user hides or blurs keeps that veil (media_veils.py): the page covers it, no AI sees it.
VEILS = ("hide", "blur")
PLAIN_TITLES = {"pose": {"zh": "姿势", "en": "Pose"}, "depth": {"zh": "深度图", "en": "Depth map"}, "draft": {"zh": "草稿", "en": "Draft"}}
LOCK = RLock()


def slug(value):
    if (not isinstance(value, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", value)
            or re.fullmatch(r"con|nul|prn|aux|(?:com|lpt)[1-9]", value)):
        raise ValueError("Use a safe lowercase pose name (letters, digits, hyphen or underscore).")
    return value


def library(prefix="user"):
    return Path(resolve_within(sandbox.home(sandbox.real_user_directory()), "anomalous", KINDS[prefix][1]))


def split(pose_id):
    """An id's prefix ("user", "depth" or "draft"; "" for a built-in pose) and its name."""
    if not isinstance(pose_id, str):
        raise ValueError("Expected a pose id.")
    prefix, mark, name = pose_id.partition(":")
    if not mark:
        return "", slug(pose_id)
    if prefix not in KINDS:
        raise ValueError("Unknown control library.")
    return prefix, slug(name)


def kind_of(pose_id):
    """"pose", "depth" or "draft": what a library id is, before any file is read."""
    prefix, _name = split(pose_id)
    return KINDS[prefix][0] if prefix else "pose"


EDGE = .01  # a joint a detector puts a hair past the picture's edge counts as on the edge


def validate_people(value):
    if not isinstance(value, list) or not 1 <= len(value) <= 8:
        raise ValueError("Expected 1 to 8 people.")
    for person in value:
        if not isinstance(person, list) or len(person) != 18:
            raise ValueError("Each person needs 18 BODY-18 points.")
        if not any(p is not None for p in person):
            raise ValueError("Each person needs a visible joint.")
        for point in person:
            if point is None:
                continue
            if (not isinstance(point, list) or len(point) != 2 or
                    not all(type(n) in (int, float) and math.isfinite(n) and -EDGE <= n <= 1 + EDGE for n in point)):
                raise ValueError("Each visible point needs normalized [x,y].")
    return [[point and [min(1, max(0, n)) for n in point] for point in person] for person in value]


def framing(data):
    """The checked view of a pose: how it lies in its picture, and that picture's size."""
    view = data.get("view", {})
    if not isinstance(view, dict) or view.keys() - {"width", "height", "flip", "scale", "offset_x", "offset_y"}:
        raise ValueError("Invalid framing.")
    if view:
        from .pose_render import options
        options(**{"width": 832, "height": 1216, **view})
    return view


# Each as times the pose's own; the page works them out (web/modules/pose_build.js). The first ones kept had no head and size.
BUILD = {"leg", "shoulders", "hips"}
BUILD_LATER = {"head", "size"}


def builds(data, count):
    """What build each person was given, null for the pose's own."""
    rows = data["build"]
    if not isinstance(rows, list) or len(rows) != count or any(
            row is not None and (not isinstance(row, dict) or not BUILD <= row.keys() <= BUILD | BUILD_LATER or
                                 not all(type(n) in (int, float) and .5 <= n <= 2 for n in row.values())) for row in rows):
        raise ValueError("Expected a build of leg, shoulders, hips, head and size, or null, per person.")
    return rows


def skeleton(data):
    """Keep hidden points available for later edits. Null means the source never supplied that joint."""
    people = validate_people(data.get("people"))
    hidden = data.get("hidden", [[] for _ in people])
    if not isinstance(hidden, list) or len(hidden) != len(people):
        raise ValueError("Expected a hidden joint list per person.")
    for person, indices in zip(people, hidden):
        if (not isinstance(indices, list) or len(indices) > 18 or
                any(type(i) is not int or not 0 <= i < 18 for i in indices)
                or not any(p and i not in indices for i, p in enumerate(person))):
            raise ValueError("Invalid hidden joints or empty figure.")
    geometry = {"people": people, "hidden": hidden, "view": framing(data)}
    if "ratio" in data:  # original coordinate space, independent of later output-size changes
        ratio = data["ratio"]
        if type(ratio) not in (float, int) or not 1 / 16 <= ratio <= 16:
            raise ValueError("Invalid coordinate aspect ratio.")
        geometry["ratio"] = ratio
    if data.get("build"):
        geometry["build"] = builds(data, len(people))
    return geometry


def metadata(name, data, prefix="user"):
    aspect = data.get("aspect", "portrait")
    if not isinstance(aspect, str) or aspect not in ASPECTS:
        raise ValueError("Unknown aspect.")
    result = {"id": f"{prefix}:{name}", "category": "custom", "aspect": aspect}
    if data.get("veil") is not None:
        if data["veil"] not in VEILS:
            raise ValueError("Unknown veil.")
        result["veil"] = data["veil"]
    for key, default in (("title", name), ("desc", "")):
        words = data.get(key, {})
        if not isinstance(words, dict):
            raise ValueError("Expected bilingual text.")
        result[key] = {}
        for lang in ("zh", "en"):
            word = words.get(lang, default)
            if not isinstance(word, str) or len(word) > 256:
                raise ValueError("Invalid pose text.")
            result[key][lang] = word
    return result


def _file(name, ext, prefix="user"):
    path = library(prefix) / (slug(name) + ext)
    if path.is_symlink() or (hasattr(path, "is_junction") and path.is_junction()):
        raise ValueError("Linked pose files are not supported.")
    return Path(resolve_within(library(prefix), path.name))


def locate(pose_id):
    prefix, name = split(pose_id)
    if prefix:
        for ext in KINDS[prefix][2]:
            path = _file(name, ext, prefix)
            if path.is_file():
                return path
    elif name in BUILTINS or name == BLANK["id"]:
        return None
    raise FileNotFoundError("Unknown pose.")


def closest_aspect(ratio):
    return min(ASPECTS, key=lambda key: abs(math.log(ASPECTS[key] / ratio)))


def check_png(pic):
    if pic.format != "PNG" or pic.width * pic.height > MAX_PIXELS:
        raise ValueError("Expected a PNG of at most 16 megapixels.")


def rgb(pic):
    """A PNG as 8-bit RGB, on white where it is clear. A 16-bit grey depth map is scaled down, not cut off at white."""
    if pic.mode.startswith("I"):
        wide = pic.convert("I")
        return wide.point(lambda value: value * (1 / 257)).convert("L").convert("RGB")
    if pic.mode == "F":
        raise ValueError("Expected an 8 or 16 bit PNG.")
    if "A" in pic.getbands() or "transparency" in pic.info:
        clear = pic.convert("RGBA")
        return Image.alpha_composite(Image.new("RGBA", clear.size, "white"), clear).convert("RGB")
    return pic.convert("RGB")


def read(pose_id):
    path = locate(pose_id)
    if path is None:
        return BUILTINS.get(pose_id, BLANK)
    if path.stat().st_size > (32 << 20 if path.suffix == ".png" else 64 << 10):
        raise ValueError("Pose file is too large.")
    if path.suffix == ".png":
        with Image.open(path) as pic:
            check_png(pic)
            raw = json.loads(pic.info.get("amb_pose", "{}"))  # every kind keeps its words in this PNG text
            if not isinstance(raw, dict):
                raise ValueError("Invalid PNG pose metadata.")
            raw.setdefault("aspect", closest_aspect(pic.width / pic.height))
            prefix, _name = split(pose_id)
            return {**metadata(path.stem, raw, prefix), "png": path, "ratio": pic.width / pic.height,
                    "pixels": [pic.width, pic.height],
                    **({"draft": draft_notes.check(raw.get("draft") or {})} if prefix == "draft" else {})}
    content = path.read_bytes()
    raw = json.loads(content)
    if not isinstance(raw, dict):
        raise ValueError("Expected a pose object.")
    return {**metadata(path.stem, raw), **skeleton(raw),
            "revision": hashlib.sha256(str(path).encode() + content).hexdigest()}


def detail(pose_id):
    with sandbox.store_switch_lock, LOCK:
        return _detail(read(pose_id))


def _detail(pose):
    if "png" in pose:
        return {**summary(pose), "ratio": pose["ratio"], "pixels": pose["pixels"]}
    return {**summary(pose), **skeleton(pose), "revision": pose.get("revision")}


def summary(pose):
    return {**{key: pose[key] for key in ("id", "category", "aspect", "title", "desc")},
            **{k: v for k, v in pose.get("view", {}).items() if k in ("width", "height")},
            **({"veil": pose["veil"]} if pose.get("veil") else {}),
            **({"origin": pose["draft"]["origin"], "boxes": len(pose["draft"]["items"])} if pose.get("draft") else {}),
            **(dict(zip(("width", "height"), pose["pixels"])) if pose.get("draft") and "pixels" in pose else {}),
            "kind": kind_of(pose["id"]), "editable": "people" in pose, "count": len(pose.get("people", [])),
            "preview": "/anomalous/poses/preview?id=" + pose["id"]}


def figure(pose):
    """What a page needs to draw a pose itself: its people, those joints not drawn and the framing."""
    people = [[point and [round(n, 4) for n in point] for point in person] for person in pose["people"]]
    return {"people": people, "hidden": pose.get("hidden") or [[] for _ in people], "view": pose.get("view") or {},
            **{key: pose[key] for key in ("ratio", "build") if key in pose}}


def listing(kind="pose", figures=False):
    """The assets of one kind, the built-in poses first: {items, skipped}. `figures`: with each skeleton to draw."""
    def row(pose):
        return {**summary(pose), **({"figure": figure(pose)} if figures and "people" in pose else {})}

    prefix = PREFIXES[kind]
    files = KINDS[prefix][2]
    rows = [row(pose) for pose in BUILTINS.values()] if kind == "pose" else []
    root = library(prefix)
    skipped = 0
    if root.is_dir():
        # Most recently imported or edited first. Keep filesystem dates out of the response.
        names = {}
        for path in root.iterdir():
            if path.suffix not in files:
                continue
            try:
                names[path.stem] = max(names.get(path.stem, 0), path.lstat().st_mtime_ns)
            except OSError:
                skipped += 1
        for name in sorted(names, key=lambda key: (-names[key], key)):
            try:
                rows.append(row(read(f"{prefix}:{slug(name)}")))
            except (ValueError, OSError, Image.DecompressionBombError):
                skipped += 1
    return {"items": rows, "skipped": skipped}


def _source(data):
    roots = {"input": folder_paths.get_input_directory, "output": folder_paths.get_output_directory,
             "temp": folder_paths.get_temp_directory}
    kind, rel = data.get("type", "input"), data.get("image")
    if not isinstance(kind, str) or kind not in roots or not isinstance(rel, str):
        raise ValueError("Expected type input/output/temp and a relative PNG name.")
    rel = rel.replace("\\", "/")
    if (any(part in ("", ".", "..") or ":" in part for part in rel.split("/"))
            or not rel.lower().endswith(".png")):
        raise ValueError("Invalid relative PNG name.")
    path = Path(resolve_within(roots[kind](), rel))
    if path.stat().st_size > 32 << 20:
        raise ValueError("PNG exceeds 32 MiB.")
    return path


def _veiled(data):
    """`data` with the veil of the output picture it was read from ("from": {type, image}), and then a plain title: the
    file's name may say what the user covers. A copy of an asset ("from": {id}) keeps that asset's veil."""
    source = data.get("from")
    if source is None:
        return data
    if isinstance(source, dict) and "id" in source:
        veil = read(source["id"]).get("veil")
        return {**data, "veil": veil} if veil else data
    if not isinstance(source, dict) or not isinstance(source.get("image"), str):
        raise ValueError("Expected the picture it was read from.")
    if source.get("type") != "output":
        return data
    rel = source["image"].replace("\\", "/")
    veil = media_veils.output_veil(rel, resolve_within(folder_paths.get_output_directory(), rel))
    if not veil:
        return data
    title = PLAIN_TITLES.get(data.get("kind"), PLAIN_TITLES["pose"])
    return {**data, "veil": "hide" if veil == "hide" else "blur", "title": title}


def save(data, *, ai_copy=False):
    data = _veiled(data)
    name = slug(data.get("name"))
    if ("image" in data) == ("people" in data):
        raise ValueError("Give exactly one of image or people.")
    prefix = PREFIXES.get(data.get("kind", "pose"))
    if not prefix or (prefix != "user" and "people" in data):
        raise ValueError("Expected a pose, or a depth or draft picture.")
    meta = {**metadata(name, data, prefix), **({"draft": draft_notes.check({})} if prefix == "draft" else {})}
    with sandbox.store_switch_lock, LOCK:
        if ai_copy and (sandbox.is_on() or "revision" in data or "people" not in data):
            raise PermissionError("Only a new editable copy may be saved.")
        root = library(prefix)
        file_creation.ensure_directory(root)
        if "revision" in data:
            if "people" not in data or not isinstance(data["revision"], str):
                raise ValueError("Only editable poses can be updated.")
            current = read("user:" + name)
            if current.get("revision") != data["revision"]:
                raise FileExistsError("Pose has changed. Save a copy or reopen it.")
            named = {"title": data["title"]} if "title" in data else {}
            updated = {**metadata(name, {**current, **named}), **skeleton(data)}
            atomic_write_json(_file(name, ".json"), updated, max_bytes=64 << 10)
            return _detail(read(updated["id"]))
        if any(_file(name, ext, prefix).exists() for ext in KINDS[prefix][2]):
            raise FileExistsError("Pose name already in use.")
        if "people" in data:
            atomic_write_json(_file(name, ".json"), {**meta, **skeleton(data)}, max_bytes=64 << 10, create_only=True)
            return _detail(read(meta["id"]))
        else:
            with Image.open(_source(data)) as pic:
                check_png(pic)
                if "aspect" not in data:
                    meta["aspect"] = closest_aspect(pic.width / pic.height)
                _write_png(pic, meta, _file(name, ".png", prefix))
    return summary(meta)


def _write_png(pic, meta, target):
    info = PngImagePlugin.PngInfo()
    info.add_text("amb_pose", json.dumps(meta, ensure_ascii=False))
    fd, temp = file_creation.mkstemp(dir=target.parent, suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as out:
            rgb(pic).save(out, "PNG", pnginfo=info)
        rename_new(temp, target)
    finally:
        Path(temp).unlink(missing_ok=True)


def keep(kind, name, title, pic, notes=None, veil=None):
    """A picture AMB itself was handed (drawn by an AI, sent by Anomalous Stage) as a new asset: its summary. Never over another."""
    prefix = PREFIXES[kind]
    data = {"title": {"zh": title, "en": title}, "aspect": closest_aspect(pic.width / pic.height), **({"veil": veil} if veil else {})}
    meta = {**metadata(slug(name), data, prefix), **({"draft": draft_notes.check(notes or {})} if kind == "draft" else {})}
    with sandbox.store_switch_lock, LOCK:
        file_creation.ensure_directory(library(prefix))
        target = _file(name, ".png", prefix)
        if target.exists():
            raise FileExistsError("Pose name already in use.")
        _write_png(pic, meta, target)
    return summary(meta)


def delete(pose_id):
    with sandbox.store_switch_lock, LOCK:
        path = locate(pose_id)
        if path is None:
            raise PermissionError("Built-in poses are read-only.")
        try:
            trash.move_to_trash(str(path))
        except (trash.TrashUnavailable, OSError) as exc:
            raise FileExistsError("Could not move the pose to the Recycle Bin.") from exc
    return {"id": pose_id, "deleted": True}
