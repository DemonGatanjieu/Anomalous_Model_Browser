"""Endpoints of drafts beyond the control library's own (pose_routes.py): Anomalous Stage's handover and the library button's
two ways onto the canvas. Both change things here, so local_guard keeps them to this computer."""
from . import draft_canvas, drafts, pose_presets, pose_routes, reference_blocks


def handover(data):
    return drafts.take_scene(data)


def block(data):
    """{uses, use} for the canvas model when `check`; else the group with its picture: {nodes, roles, use, image, width, height}."""
    line = {"model": data.get("model") or "", "words": data.get("words") or "", **{side: data.get("canvas_" + side) for side in ("width", "height")}}
    if not isinstance(line["model"], str) or len(line["model"]) > 1024 or any(
            n is not None and (type(n) is not int or not 16 <= n <= 4096) for n in (line["width"], line["height"])):
        raise ValueError("Expected the canvas's model name and size.")
    if not isinstance(line["words"], str):
        raise ValueError("Expected the canvas's prompt as text.")
    info = node_types()
    if data.get("check") is True:
        pose_presets.read(data.get("id"))  # a draft that is gone is said now, not when the button is pressed
        ways = draft_canvas.uses(info, line["model"])
        return {"uses": ways, "use": draft_canvas.default_use(ways)}
    try:
        return draft_canvas.build(data.get("id"), info, line, data.get("use"), width=data.get("width"), height=data.get("height"))
    except reference_blocks.BlockError as error:
        return pose_routes.Refused("blocked", str(error))


def node_types():
    import nodes

    return {name: {} for name in nodes.NODE_CLASS_MAPPINGS}


async def api_import(request):
    return await pose_routes.mutate(request, handover)


async def api_block(request):
    return await pose_routes.mutate(request, block)


def register_routes(app):
    app.router.add_post("/anomalous/drafts/import", api_import)
    app.router.add_post("/anomalous/drafts/block", api_block)
