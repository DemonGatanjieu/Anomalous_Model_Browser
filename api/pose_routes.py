"""Control library endpoints (poses, depth maps and drafts). local_guard and sandbox protect mutations at route registration."""
import asyncio

from aiohttp import web
from PIL import Image

from . import model_advice, pose_modules, pose_presets, pose_render, pose_wiring, reference_blocks

MODEL_FILE = (".safetensors", ".ckpt", ".pt", ".pth", ".bin", ".gguf", ".sft")


class Refused(dict):
    """A pose block this canvas cannot take (HTTP 409): why, as a code the page words, and the base family."""
    def __init__(self, reason, error, family=""):
        super().__init__(reason=reason, error=error, family=family)


def control_info():
    """ComfyUI's input lists for the loaders a pose block can use, in object_info's shape."""
    import nodes

    classes = nodes.NODE_CLASS_MAPPINGS
    return {kind: {"input": classes[kind].INPUT_TYPES()}
            for kind in ("ControlNetLoader", "AnimaLLLiteApply_sdscripts", "SetUnionControlNetType") if kind in classes}


def availability(kind="pose"):
    info = control_info()
    result = {}
    for label in ("SDXL", "SD 1.5", "Anima"):
        try:
            model, _ = pose_wiring.verified_control(info, label, kind)
            result[label] = {"available": True, "model": model}
        except reference_blocks.BlockError as exc:
            result[label] = {"available": False, "reason": str(exc)}
    return result


def listing(kind="pose"):
    if kind not in pose_presets.PREFIXES:
        raise ValueError("Expected kind pose, depth or draft.")
    return {**pose_presets.listing(kind, figures=True), "control": {} if kind == "draft" else availability(kind)}


async def handle(fn, *args, **kwargs):
    try:
        result = await asyncio.to_thread(fn, *args, **kwargs)
    except PermissionError as exc:
        return web.json_response({"error": pose_render.file_error(exc)}, status=403)
    except FileNotFoundError:
        return web.json_response({"error": "Pose or source image not found."}, status=404)
    except FileExistsError as exc:
        return web.json_response({"error": pose_render.file_error(exc)}, status=409)
    except Image.UnidentifiedImageError:
        return web.json_response({"error": "Expected a readable PNG."}, status=400)
    except (ValueError, Image.DecompressionBombError) as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except OSError:
        return web.json_response({"error": "Could not read or write the pose file."}, status=500)
    if isinstance(result, bytes):
        return web.Response(body=result, content_type="image/png")
    return web.json_response(result, status=409 if isinstance(result, Refused) else 200)


async def api_list(request):
    return await handle(listing, request.query.get("kind", "pose"))


async def api_detail(request):
    return await handle(pose_presets.detail, request.query.get("id"))


async def api_placed(request):
    return await handle(pose_render.placed, request.query.get("image"))


async def api_preview(request):
    q = request.query
    def read():
        flip = q.get("flip", "0")
        if flip not in ("0", "1"):
            raise ValueError("flip must be 0 or 1.")
        return pose_render.preview(q.get("id"), int(q.get("w", 256)), int(q.get("h", 384)), flip == "1")
    return await handle(read)


async def mutate(request, fn):
    try:
        data = await request.json()
        if not isinstance(data, dict):
            raise ValueError
    except (ValueError, UnicodeError):
        return web.json_response({"error": "Expected a JSON object."}, status=400)
    return await handle(fn, data)


def render_fields(data):
    return {k: data[k] for k in ("width", "height", "flip", "scale", "offset_x", "offset_y", "draft") if k in data}


async def api_render(request):
    def render(data):
        fields = render_fields(data)
        return pose_render.render(data.get("id"), **fields)
    return await mutate(request, render)


def block(data):
    """The pose block for the canvas's model (`main_base`: its loader value or a base model name), checked
    before the skeleton is rendered: {id, image, width, height, nodes, roles, after}."""
    from .model_download import forget_file_lists

    fields = render_fields(data)
    pose_render.options(**{"width": 832, "height": 1216, **{k: v for k, v in fields.items() if k != "draft"}})
    pose_presets.locate(data.get("id"))
    kind = pose_presets.kind_of(data["id"])
    if kind not in pose_wiring.BLOCK_OF:
        raise ValueError("Expected a pose or a depth map.")
    main = data.get("main_base")
    if not isinstance(main, str) or len(main) > 1024:
        raise ValueError("main_base takes the canvas model's loader value or a base model name.")
    is_file = "/" in main or "\\" in main or main.lower().endswith(MODEL_FILE)
    if is_file and any(part in ("", ".", "..") or ":" in part or "\x00" in part
                       for part in main.replace("\\", "/").split("/")):
        raise ValueError("main_base takes a relative loader name.")
    if "loader" in data:
        base = pose_wiring.loader_base(main, data["loader"])
    else:  # older callers request a detached block by base name
        base = model_advice._main_base(main) if is_file else main.strip()
    family = pose_wiring.family(base)
    if not family:
        return Refused("unknown_base", f"{kind.capitalize()} control needs a confirmed base model family. Select a known checkpoint first.")
    control = None
    if "key" in data:  # the library's chosen model, by its catalogue key; never a file name
        row = next((row for row in pose_modules.catalogue(control_info(), kind) if row["key"] == data["key"]), None)
        if not row:
            return Refused("module_missing", f"Select an installed {kind} control model again.", family)
        if row["family"] != family:
            return Refused("module_family", f"That control model is for {row['family'] or 'another base'}, the canvas model is {family}.", family)
        control = (row["model"], row["kind"] == "union")

    def build():
        return reference_blocks.build(pose_wiring.BLOCK_OF[kind], control_info(), "$preset", lambda: base, control=control)
    try:
        try:
            built = build()
        except reference_blocks.MissingModel:  # refresh only on explicit insertion
            if data.get("check") is True:
                raise
            forget_file_lists()
            built = build()
    except reference_blocks.MissingModel as exc:
        return Refused("missing_model", str(exc), family)
    except reference_blocks.BlockError as exc:
        return Refused("blocked", str(exc), family)
    if data.get("check") is True:
        return {"family": family, "nodes": built["nodes"]}
    picture = pose_render.render(data["id"], **fields)
    built["nodes"]["reference"]["inputs"]["image"] = pose_render.load_image_value(picture["image"])
    return {**picture, "family": family, "nodes": built["nodes"], "roles": built["roles"], "after": built["after"]}


async def api_block(request):
    def request_block(data):
        result = block(data)
        if data.get("check") is True and isinstance(result, Refused):
            return dict(result)  # an unavailable action is a normal preflight result
        return result
    return await mutate(request, request_block)


def module(data):
    """Catalogue and insertion are local human actions. Recheck the exact choice before any render."""
    kind = data.get("kind", "pose") if data.get("list") is True or data.get("id") is None else pose_presets.kind_of(data["id"])
    if kind not in pose_wiring.BLOCK_OF:
        raise ValueError("Expected kind pose or depth.")
    if pose_wiring.BLOCK_OF[kind] in reference_blocks.turned_off():
        return Refused("blocked", f"The user turned block {pose_wiring.BLOCK_OF[kind]} off.")
    if data.get("list") is True:
        base = pose_wiring.loader_base(data.get("model"), data.get("loader"))
        return {"choices": pose_modules.catalogue(control_info(), kind, base or ""), "family": pose_wiring.family(base)}
    choice = next((row for row in pose_modules.catalogue(control_info(), kind) if row["key"] == data.get("key")), None)
    if not choice:
        return Refused("module_missing", f"Select an installed {kind} control model again.")
    picture = pose_render.render(data.get("id"), **render_fields(data))
    return {**picture, "nodes": pose_modules.detached(choice, pose_render.load_image_value(picture["image"]), kind)}


async def api_module(request):
    return await mutate(request, module)


async def api_save(request):
    return await mutate(request, pose_presets.save)


async def api_delete(request):
    return await handle(pose_presets.delete, request.match_info["id"])


def register_routes(app):
    root = "/anomalous/poses"
    app.router.add_get(root, api_list)
    app.router.add_get(root + "/detail", api_detail)
    app.router.add_get(root + "/placed", api_placed)
    app.router.add_get(root + "/preview", api_preview)
    app.router.add_post(root + "/render", api_render)
    app.router.add_post(root + "/block", api_block)
    app.router.add_post(root + "/module", api_module)
    app.router.add_post(root + "/save", api_save)
    app.router.add_delete(root + "/{id}", api_delete)
