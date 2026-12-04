"""Pose HTTP endpoints. local_guard and sandbox protect mutations at route registration."""
import asyncio

from aiohttp import web
from PIL import Image

from . import pose_presets, pose_render, reference_blocks


def availability():
    import nodes
    from .mcp_canvas_edit import _base_of

    classes = nodes.NODE_CLASS_MAPPINGS
    info = {}
    for kind in ("ControlNetLoader", "AnimaLLLiteApply_sdscripts", "SetUnionControlNetType"):
        if kind in classes:
            info[kind] = {"input": classes[kind].INPUT_TYPES()}
    result = {}
    for label in ("SDXL", "SD 1.5", "Anima"):
        try:
            if label == "Anima":
                model = reference_blocks._lllite(info, "pose", confirmed_anima=True)
            else:
                model = reference_blocks._controlnet(info, "pose", label, _base_of)
                if reference_blocks._is_union_controlnet(model) and "SetUnionControlNetType" not in info:
                    raise reference_blocks.BlockError("Union pose control requires SetUnionControlNetType.")
            result[label] = {"available": True, "model": model}
        except reference_blocks.BlockError as exc:
            result[label] = {"available": False, "reason": str(exc)}
    return result


def listing():
    return {**pose_presets.listing(), "control": availability()}


async def handle(fn, *args, **kwargs):
    try:
        result = await asyncio.to_thread(fn, *args, **kwargs)
    except PermissionError as exc:
        return web.json_response({"error": str(exc)}, status=403)
    except FileNotFoundError:
        return web.json_response({"error": "Pose or source image not found."}, status=404)
    except FileExistsError as exc:
        return web.json_response({"error": str(exc)}, status=409)
    except (ValueError, Image.DecompressionBombError, Image.UnidentifiedImageError) as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except OSError:
        return web.json_response({"error": "Could not read or write the pose file."}, status=500)
    if isinstance(result, bytes):
        return web.Response(body=result, content_type="image/png")
    return web.json_response(result)


async def api_list(request):
    return await handle(listing)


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


async def api_render(request):
    def render(data):
        fields = {k: data[k] for k in ("width", "height", "flip", "scale", "offset_y") if k in data}
        return pose_render.render(data.get("id"), **fields)
    return await mutate(request, render)


async def api_save(request):
    return await mutate(request, pose_presets.save)


async def api_delete(request):
    return await handle(pose_presets.delete, request.match_info["id"])


def register_routes(app):
    root = "/anomalous/poses"
    app.router.add_get(root, api_list)
    app.router.add_get(root + "/preview", api_preview)
    app.router.add_post(root + "/render", api_render)
    app.router.add_post(root + "/save", api_save)
    app.router.add_delete(root + "/{id}", api_delete)
