"""Read-only template browser and compatibility with the canvas's recipe_full reader."""
import asyncio

from aiohttp import web

from . import official_templates as templates


def _bool(query, key, default):
    value = query.get(key, default)
    if value not in ("0", "1"):
        raise ValueError(f"{key} must be 0 or 1.")
    return value == "1"


async def _read(fn, *args, file=False, **kwargs):
    try:
        data = await asyncio.to_thread(fn, *args, **kwargs)
        return web.FileResponse(data) if file else web.json_response(data)
    except FileNotFoundError:
        return web.json_response({"error": "Official template or asset not found."}, status=404)
    except OSError:
        return web.json_response({"error": "Could not read the official template."}, status=500)
    except (ValueError, KeyError, TypeError, AttributeError):
        return web.json_response({"error": "Invalid template or query."}, status=400)


async def api_list(request):
    q = request.query
    def listing():
        return templates.listing(category=q.get("category", ""), q=q.get("q", ""), lang=q.get("lang", "en"),
                                 hide_paid=_bool(q, "hide_paid", "1"), only_runnable=_bool(q, "only_runnable", "0"),
                                 offset=int(q.get("offset", 0)), limit=int(q.get("limit", 30)))
    return await _read(listing)


async def api_detail(request):
    return await _read(templates.detail, request.query.get("name"))


async def api_thumb(request):
    return await _read(templates.thumbnail, request.query.get("name"), file=True)


async def canvas(name):
    return await _read(lambda: {"status": "success", "data": {"workflow": templates.workflow(name)}})


def register_routes(app):
    base = "/anomalous/official_templates"
    app.router.add_get(base, api_list)
    app.router.add_get(base + "/detail", api_detail)
    app.router.add_get(base + "/thumb", api_thumb)
