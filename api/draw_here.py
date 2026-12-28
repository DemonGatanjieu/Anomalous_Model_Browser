"""What Home's box draws with on its own (web/modules/draw_here.js), for someone with no workflow yet: the main models of
this ComfyUI that one of AMB's one-pass examples suits, and that example on a model of the user's choice: at the picture
size its family was made for, with the steps and cfg its author's example pictures were made with, when the scan kept
them. GET /anomalous/draw_here: {models: [{value, base, family}]}, the one drawn with last first, those of an unknown
family last; ?model=<value>: {name, workflow}. A read: nothing here queues, writes or downloads."""
import asyncio

from aiohttp import web

from . import example_workflows, model_advice, reference_blocks, usage_ledger

WAYS = (("CheckpointLoaderSimple", "ckpt_name", "sd", "text_to_picture"), ("UNETLoader", "unet_name", "anima", "text_to_picture_anima"),
        ("UNETLoader", "unet_name", "moss", "text_to_picture_moss"))
LOOK_AT = 300  # files of a loader looked at
SMALL = {"SD 1.x": (512, 768)}  # a family that draws two of everything at the examples' 832x1216
MOST_STEPS = 40  # an author's patience is not the user's


def models():
    """Those that can draw here: {value, base, family, example}. A checkpoint of an unknown family comes last: most are SD."""
    info = example_workflows._here()
    fills = example_workflows._fills(info)
    known, unknown = [], []
    for kind, field, family, example in WAYS:
        others = [lack for lack in example_workflows._lacks(example_workflows.EXAMPLES[example], info, fills) if lack.get("model") != kind]
        if others:
            continue
        for value in list(reference_blocks._choices(info, kind, field))[:LOOK_AT]:
            base = model_advice._main_base(value)
            name = model_advice.family(base)
            if name in example_workflows.FAMILIES[family]:
                known.append({"value": value, "base": base, "family": name, "example": example})
            elif not name and kind == "CheckpointLoaderSimple":
                unknown.append({"value": value, "base": "", "family": "", "example": example})
    drawn = usage_ledger.read()["models"]
    known.sort(key=lambda item: -drawn.get(item["value"].replace("\\", "/").lower(), [0])[0])
    return known + unknown


def workflow(value):
    """The example on model `value`: {name, workflow}, or None when that model cannot draw here."""
    model = next((item for item in models() if item["value"] == value), None)
    if not model:
        return None
    made = example_workflows.read(model["example"], value)
    path = model_advice.main_path(value)
    usual = model_advice.usual_run(path) if path else {}
    for node in made["workflow"]["nodes"]:
        if node["type"] == "EmptyLatentImage":
            node["widgets_values"][:2] = SMALL.get(model["family"], node["widgets_values"][:2])
        elif node["type"] == "KSampler":
            _seed, _after, steps, cfg = node["widgets_values"][:4]
            node["widgets_values"][2:4] = [min(int(usual.get("steps", steps)), MOST_STEPS), usual.get("cfg", cfg)]
    return made


async def api_draw_here(request):
    if "model" not in request.query:
        listed = await asyncio.to_thread(models)
        return web.json_response({"models": [{key: item[key] for key in ("value", "base", "family")} for item in listed]})
    made = await asyncio.to_thread(workflow, request.query["model"])
    return web.json_response(made) if made else web.json_response({"error": "not_found"}, status=404)


def register_routes(app):
    app.router.add_get("/anomalous/draw_here", api_draw_here)
