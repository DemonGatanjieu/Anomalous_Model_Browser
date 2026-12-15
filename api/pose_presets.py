"""Original BODY-18 figures and the user's single-file PNG/JSON pose library."""
import json
import math
import os
import re
from pathlib import Path
from threading import RLock

import folder_paths
from PIL import Image, PngImagePlugin

from . import sandbox, trash
from .path_utils import file_creation, atomic_write_json, rename_new, resolve_within

ASPECTS = {"portrait": 2 / 3, "square": 1, "landscape": 1.5}
BUILTINS = {p["id"]: p for p in json.loads((Path(__file__).parent / "data/pose_presets.json").read_bytes())}
MAX_PIXELS = 4096 ** 2
LOCK = RLock()


def slug(value):
    if (not isinstance(value, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", value)
            or re.fullmatch(r"con|nul|prn|aux|(?:com|lpt)[1-9]", value)):
        raise ValueError("Use a safe lowercase pose name (letters, digits, hyphen or underscore).")
    return value


def library():
    return Path(resolve_within(sandbox.home(sandbox.real_user_directory()), "anomalous", "poses"))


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
                    not all(type(n) in (int, float) and 0 <= n <= 1 and math.isfinite(n) for n in point)):
                raise ValueError("Each visible point needs normalized [x,y].")
    return value


def metadata(name, data):
    aspect = data.get("aspect", "portrait")
    if not isinstance(aspect, str) or aspect not in ASPECTS:
        raise ValueError("Unknown aspect.")
    result = {"id": "user:" + name, "category": "custom", "aspect": aspect}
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


def _file(name, ext):
    path = library() / (slug(name) + ext)
    if path.is_symlink() or (hasattr(path, "is_junction") and path.is_junction()):
        raise ValueError("Linked pose files are not supported.")
    return Path(resolve_within(library(), path.name))


def locate(pose_id):
    if not isinstance(pose_id, str):
        raise ValueError("Expected a pose id.")
    if pose_id.startswith("user:"):
        name = slug(pose_id[5:])
        for ext in (".json", ".png"):
            path = _file(name, ext)
            if path.is_file():
                return path
    elif slug(pose_id) in BUILTINS:
        return None
    raise FileNotFoundError("Unknown pose.")


def _closest_aspect(pic):
    return min(ASPECTS, key=lambda key: abs(math.log(ASPECTS[key] * pic.height / pic.width)))


def check_png(pic):
    if pic.format != "PNG" or pic.width * pic.height > MAX_PIXELS:
        raise ValueError("Expected a PNG of at most 16 megapixels.")


def read(pose_id):
    path = locate(pose_id)
    if path is None:
        return BUILTINS[pose_id]
    if path.stat().st_size > (32 << 20 if path.suffix == ".png" else 64 << 10):
        raise ValueError("Pose file is too large.")
    if path.suffix == ".png":
        with Image.open(path) as pic:
            check_png(pic)
            raw = json.loads(pic.info.get("amb_pose", "{}"))
            if not isinstance(raw, dict):
                raise ValueError("Invalid PNG pose metadata.")
            raw.setdefault("aspect", _closest_aspect(pic))
            return {**metadata(path.stem, raw), "png": path}
    raw = json.loads(path.read_bytes())
    if not isinstance(raw, dict):
        raise ValueError("Expected a pose object.")
    return {**metadata(path.stem, raw), "people": validate_people(raw.get("people"))}


def summary(pose):
    return {**{key: pose[key] for key in ("id", "category", "aspect", "title", "desc")},
            "preview": "/anomalous/poses/preview?id=" + pose["id"]}


def listing():
    rows = [summary(pose) for pose in BUILTINS.values()]
    root = library()
    skipped = 0
    if root.is_dir():
        names = {path.stem for path in root.iterdir() if path.suffix in (".json", ".png")}
        for name in sorted(names):
            try:
                rows.append(summary(read("user:" + slug(name))))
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


def save(data):
    name = slug(data.get("name"))
    if ("image" in data) == ("people" in data):
        raise ValueError("Give exactly one of image or people.")
    meta = metadata(name, data)
    with sandbox.store_switch_lock, LOCK:
        root = library()
        file_creation.ensure_directory(root)
        if any(_file(name, ext).exists() for ext in (".json", ".png")):
            raise FileExistsError("Pose name already in use.")
        if "people" in data:
            atomic_write_json(_file(name, ".json"), {**meta, "people": validate_people(data["people"])}, create_only=True)
        else:
            with Image.open(_source(data)) as pic:
                check_png(pic)
                if "aspect" not in data:
                    meta["aspect"] = _closest_aspect(pic)
                info = PngImagePlugin.PngInfo()
                info.add_text("amb_pose", json.dumps(meta, ensure_ascii=False))
                fd, temp = file_creation.mkstemp(dir=root, suffix=".tmp")
                try:
                    with os.fdopen(fd, "wb") as out:
                        pic.convert("RGB").save(out, "PNG", pnginfo=info)
                    rename_new(temp, _file(name, ".png"))
                finally:
                    Path(temp).unlink(missing_ok=True)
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
