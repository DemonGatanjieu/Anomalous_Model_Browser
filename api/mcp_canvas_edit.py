"""The MCP tools that build a workflow on the canvas the user sees: add_node, connect_nodes,
set_values, remove_nodes and new_workflow (a new tab, blank or built from a workflow in
ComfyUI's API form) run in the open page like mcp_actions.py's canvas tools
(web/modules/mcp_canvas_edit.js: each one Ctrl+Z step, in the activity log as the AI's, so the
AI workbench shows what it changed), and find_nodes reads the node types this ComfyUI has
from its own /object_info. Arguments are checked here for shape and size; the page checks
them against the nodes themselves before anything changes. The node list is read by ComfyUI's
own node_info in the calling worker thread: its /object_info route walks every node on the server's
event loop, so asking it stalled the whole ComfyUI for as long (seconds with many node packs)."""

import json
import os
import threading
import time

from . import ai_gates, ai_pictures, ai_tasks, ai_toolbox, fit_tips, mcp_fill, mcp_plans, mcp_routes, model_advice, model_download, pose_wiring, reference_blocks
from .mcp_actions import _action, _local, _page
from .media_routes import picture_size
from .mcp_tools import ToolError, _resolve_model

MAX_FOUND = 20
MAX_SEARCH = 5
MAX_CHOICES_NAMED = 60
MAX_REMOVE = 30
MAX_WORKFLOW_NODES = 200
MAX_WORKFLOW_BYTES = 1_000_000
INFO_SECONDS = 120

_info = {"at": 0.0, "data": None}
_info_lock = threading.Lock()


def _node_info():
    """The function ComfyUI's GET /object_info builds each node's entry with (inside its route), or None
    where ComfyUI is laid out otherwise."""
    try:
        from server import PromptServer
        for route in PromptServer.instance.app.router.routes():
            code = getattr(route.handler, "__code__", None)
            if route.method == "GET" and getattr(route.resource, "canonical", "") == "/object_info" and code and "node_info" in code.co_freevars:
                return route.handler.__closure__[code.co_freevars.index("node_info")].cell_contents
    except (ImportError, AttributeError):
        pass
    return None


def _read_object_info(ctx):
    """Every node's entry as /object_info gives it, built here (off the server's event loop) where it can be."""
    node_info = _node_info()
    if node_info is None:
        status, data = _local(ctx, "GET", "/object_info", timeout=60)
        if status != 200 or not isinstance(data, dict):
            raise ToolError(f"ComfyUI's node list is unavailable ({status}).")
        return data
    import nodes  # ComfyUI's own, there whenever its server is
    data = {}
    for name in list(nodes.NODE_CLASS_MAPPINGS):
        try:
            data[name] = json.loads(json.dumps(node_info(name)))  # as the page reads it: lists, not tuples
        except Exception:  # noqa: BLE001 - a node pack's broken definition leaves that node out, as ComfyUI does
            continue
    return data


def object_info(ctx):
    """ComfyUI's node definitions, as its own page reads them (kept a little while)."""
    with _info_lock:
        if _info["data"] is None or time.monotonic() - _info["at"] > INFO_SECONDS:
            _info.update(at=time.monotonic(), data=_read_object_info(ctx))
        return _info["data"]


def forget_object_info():
    """After a model moved: the next look reads ComfyUI's lists anew."""
    with _info_lock:
        _info["data"] = None


def _input(name, conf, required, choices):
    kind, options = (conf + [None, None])[:2] if isinstance(conf, list) else (conf, None)
    options = options if isinstance(options, dict) else {}
    out = {"name": name, "required": required}
    listed = kind if isinstance(kind, list) else options.get("options") if kind == "COMBO" else None
    if isinstance(listed, list):
        out["type"] = "choice"
        out["choices"] = [str(item) for item in listed[:choices]]
        if len(listed) > choices:
            out["choices_count"] = len(listed)
    else:
        out["type"] = str(kind)
    for key in ("default", "min", "max", "multiline"):
        if key in options and isinstance(options[key], (str, int, float, bool)):
            out[key] = options[key] if not isinstance(options[key], str) else options[key][:200]
    if options.get("forceInput"):
        out["socket_only"] = True
    return out


def _picked(ctx):
    """What the user picked for this task (ai_toolbox.py): its node types and packs come first in every search."""
    return ai_toolbox.effective(ai_tasks.get_task(ctx["task"])) if ctx.get("task") else None


def _allowed(ctx, types):
    """Refuses node types the user's "only" picks leave out, and, while the user lets custom nodes in only
    by the ways (ai_gates.node_rule), those of no way the task did not pick either, before the page is asked."""
    ways_only = ai_gates.node_rule() == "ways"
    if not ctx.get("task") and not ways_only:
        return
    info = object_info(ctx)
    if ways_only:
        box = ai_toolbox.effective(ai_tasks.get_task(ctx["task"])) if ctx.get("task") else None
        ways = reference_blocks.node_types()
        outside = sorted({name for name in types if name in info and not ai_toolbox.builtin(info[name])
                          and name not in ways and not ai_toolbox.chosen(box, name, info[name])})
        if outside:
            raise ToolError(f"The user lets custom nodes in only by the ready-made ways (add_nodes use=…): not {', '.join(outside)}. "
                            "Use a way or ComfyUI's built-in nodes, or ask the user in the AI workbench (show_panel).")
    if not ctx.get("task"):
        return
    refused = ai_toolbox.refused(ctx["task"], types, info)
    if refused:
        box = ai_toolbox.effective(ai_tasks.get_task(ctx["task"])) or {}
        allowed = [*(box.get("nodes") or []), *(f"every node of the pack {pack}" for pack in box.get("packs") or [])]
        raise ToolError(f"For this task the user allowed only these node types (and ComfyUI's built-in ones): "
                        f"{', '.join(allowed) or 'none'}. Not allowed: {', '.join(refused)}. "
                        "If you need one, ask the user in the AI workbench (show_panel) instead.")


def _node(type_name, info, choices):
    inputs = []
    for section, required in (("required", True), ("optional", False)):
        for name, conf in ((info.get("input") or {}).get(section) or {}).items():
            inputs.append(_input(name, conf, required, choices))
    names = info.get("output_name") or info.get("output") or []
    outputs = [{"slot": slot, "name": str(name), "type": str(kind)}
               for slot, (name, kind) in enumerate(zip(names, info.get("output") or []))]
    source = ai_toolbox.source_of(info)
    return {"type": type_name, "display_name": info.get("display_name") or type_name, "category": info.get("category") or "",
            "source": source, "description": str(info.get("description") or "")[:300], "inputs": inputs, "outputs": outputs,
            **({"paid": True} if source == "api" else {}), **({"deprecated": True} if info.get("deprecated") else {})}


def find_nodes(ctx, query="", types=None):
    info = object_info(ctx)
    if types:
        missing = [name for name in types if name not in info]
        found = [_node(name, info[name], MAX_CHOICES_NAMED) for name in types if name in info][:MAX_FOUND]
        return {"nodes": found, **({"not_found": missing} if missing else {})}
    words = str(query or "").lower().split()
    if not words:
        raise ToolError("Give query (words in a node's name, category or description) or types.")
    picked = _picked(ctx)
    scored = []
    for name, item in info.items():
        haystack = " ".join(str(part or "") for part in (name, item.get("display_name"), item.get("category"), item.get("description"))).lower()
        if all(word in haystack for word in words):
            label = f"{name} {item.get('display_name') or ''}".lower()
            scored.append((not ai_toolbox.chosen(picked, name, item), 0 if name.lower() == " ".join(words) else 1 if all(w in label for w in words) else 2,
                           bool(item.get("deprecated")), ai_toolbox.source_of(item) == "api", len(name), name))
    scored.sort()
    # Searching identifies candidates; don't repeat hundreds of model choices/settings for each.
    nodes = []
    for *_rest, name in scored[:MAX_SEARCH]:
        detail = _node(name, info[name], 0)
        nodes.append({"type": name, "display_name": str(detail["display_name"])[:80],
                      "source": str(detail["source"])[:80],
                      "description": detail["description"][:96],
                      "inputs": [f"{i['name'][:48]}:{i['type'][:48]}" for i in detail["inputs"][:8]],
                      "outputs": [f"{i['name'][:48]}:{i['type'][:48]}" for i in detail["outputs"][:8]],
                      **{k: detail[k] for k in ("paid", "deprecated") if k in detail},
                      **({"more_inputs": len(detail["inputs"]) - 8} if len(detail["inputs"]) > 8 else {})})
    for node in nodes:
        if ai_toolbox.chosen(picked, node["type"], info[node["type"]]):
            node["picked_by_user"] = True
    while len(nodes) > 1 and len(json.dumps(nodes, ensure_ascii=False)) > 3000:
        nodes.pop()
    return {"nodes": nodes, "total_matches": len(scored),
            "note": "Brief candidates; types=[chosen type] gives settings/choices and output slots when needed. "
                    "Narrow query for other matches. picked_by_user: preferred; paid: spends credits, use only when asked."}


def _id(value, what):
    if isinstance(value, bool) or not isinstance(value, (int, str)) or not str(value).strip() or len(str(value)) > 40:
        raise ToolError(f"{what} is a node id from describe_canvas or a tool's answer.")
    return value


def _type(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 200:
        raise ToolError("type is a node type, as find_nodes gives it (e.g. KSampler).")
    return value.strip()


def _next(answer):
    """The checklist's next step after a change (the page answers with what is still unwired)."""
    if isinstance(answer, dict):
        answer["next"] = ("Connect the new branch to an output; it does not reach one yet."
                          if answer.get("reaches_output") is False else
                          "Wire unwired inputs with connect_nodes; unique types need only the two node IDs."
                          if answer.get("unwired") else "No required input is unwired; run_workflow validates and runs the graph.")
    return answer


def _ids(value, label):
    if value is None:
        return []
    items = value if isinstance(value, list) else [value]
    if not 1 <= len(items) <= 8:
        raise ToolError(f"{label} names 1 to 8 node IDs.")
    return [_id(item, label) for item in items]


def add_node(ctx, type, values=None, title="", near_node_id=None, insert_after=None, insert_type=None,
             wire_from=None, wire_to=None, replace=False):
    if not isinstance(replace, bool):
        raise ToolError("replace must be true or false.")
    if insert_type is not None and (insert_after is None or not isinstance(insert_type, str) or not 0 < len(insert_type) <= 60):
        raise ToolError("insert_type names a through type (e.g. IMAGE) and needs insert_after.")
    wiring = {"wire_from": _ids(wire_from, "wire_from"), "wire_to": _ids(wire_to, "wire_to"), "replace": replace}
    if insert_after is not None:
        wiring.update(insert_after=_id(insert_after, "insert_after"), insert_type=insert_type)
    _allowed(ctx, [_type(type)])
    answer = _next(_page("add_node", {"type": _type(type), "values": mcp_fill.flat_values(values), "title": str(title or "")[:120],
                                      "near_node_id": None if near_node_id is None else _id(near_node_id, "near_node_id"), **wiring}))
    return _heads_up(ctx, answer, [], [_type(type)], lambda: _line_base(near_node_id))


def _api_nodes(nodes, canvas_refs=False):
    """A workflow (or group) in ComfyUI's API form, checked for shape and size; the page checks the rest.
    With canvas_refs a link may name a canvas node as "#12", an output by slot or name, and a node wire_to."""
    if not isinstance(nodes, dict) or not 0 < len(nodes) <= MAX_WORKFLOW_NODES:
        raise ToolError(f"nodes is a workflow in ComfyUI's API form: {{id: {{class_type, inputs}}}}, up to {MAX_WORKFLOW_NODES} nodes.")
    if len(json.dumps(nodes, ensure_ascii=False)) > MAX_WORKFLOW_BYTES:
        raise ToolError("That workflow is too large.")
    for key, spec in nodes.items():
        if (len(key) > 40 or not isinstance(spec, dict) or not isinstance(spec.get("class_type"), str)
                or not isinstance(spec.get("inputs", {}), dict)):
            raise ToolError(f"Node {key[:40]}: each node is {{class_type, inputs: {{name: value or [node id, output slot]}}}}.")
        _type(spec["class_type"])
        mcp_fill.flat_values({name: value for name, value in spec.get("inputs", {}).items() if not isinstance(value, list)})
        if not canvas_refs:
            continue
        if key.startswith("#"):
            raise ToolError(f"Node {key[:40]}: a key of the group cannot start with #, which names canvas nodes.")
        for name, value in spec.get("inputs", {}).items():
            if isinstance(value, list) and (len(value) != 2 or not isinstance(value[0], (str, int)) or isinstance(value[1], bool)
                                            or not isinstance(value[1], (str, int)) or len(str(value[1])) > 100):
                raise ToolError(f"Node {key[:40]}, input {name[:100]}: a link is [a key of this group or \"#<canvas node id>\", output slot or name].")
            if isinstance(value, list) and isinstance(value[1], str) and value[1].strip().isdigit():
                value[1] = int(value[1])
        if spec.get("wire_to") is not None:
            spec["wire_to"] = _ids(spec["wire_to"], f"{key[:40]}.wire_to")
    return nodes


def _model_line(near_node_id, *, pose=False):
    """The selected sampler’s model line and optional latent width and height from the page."""
    return _page("block_model", {"near_node_id": None if near_node_id is None else _id(near_node_id, "near_node_id"),
                                 **({"pose": True} if pose else {})})


def _line_base(near_node_id):
    """The base model of the canvas's model line (by `near_node_id`), or "" when the page cannot say."""
    try:
        return model_advice._main_base((_model_line(near_node_id) or {}).get("model") or "")
    except ToolError:
        return ""


def _heads_up(ctx, answer, ways, types, base):
    """`answer` with the heads-ups (fit_tips.py) on ways `ways` and node types `types` just put on this canvas (`base()`: its
    base model, asked only when a tip is about one of them), when its model is one they go wrong on."""
    def node_list():  # which ways to take instead this ComfyUI can run; not known, all of them
        try:
            return object_info(ctx)
        except ToolError:
            return None
    found = fit_tips.about(ways, types, fit_tips.Facts(base), node_list) if isinstance(answer, dict) else []
    if found:
        answer["heads_up"] = found
    return answer


def _base_of(name):
    """ControlNet file `name`'s base model, as Anomalous knows it."""
    try:
        path = model_advice.folder_paths.get_full_path("controlnet", name)
    except (KeyError, TypeError):
        path = None
    return model_advice.base_of(path) if path else ""


def draws_picture(kind, base):
    """Whether use picture draws with a model of folder `kind` and base model `base`: an SDXL or SD 1.5 checkpoint,
    or an Anima diffusion model (among diffusion-model files only Anima's text encoder and VAE are known)."""
    return kind in model_advice.MAIN_TYPES and model_advice.family(base) in (("SDXL", "SD 1.x", "") if kind == "checkpoints" else ("anima",))


def _picture_model(ctx, model_id, info):
    """(loader value, base model) of the model a standalone block draws with: `model_id`, else the first main
    model the user picked for the task."""
    if not model_id:
        task = ai_tasks.get_task(ctx["task"]) if ctx.get("task") else None
        model_id = next((item for item in (ai_toolbox.effective(task) or {}).get("models") or []
                         if item.split(":", 1)[0] in model_advice.MAIN_TYPES), None)
    if not model_id:
        raise ToolError("use picture needs the model to draw with: model (a model_id from search_models; ask_user which), "
                        "or the one the user picks for the task.")
    kind, _index, root, path = _resolve_model(model_id)
    base = model_advice.base_of(path)
    loader = {"checkpoints": ("CheckpointLoaderSimple", "ckpt_name")}.get(kind, ("UNETLoader", "unet_name"))
    if not draws_picture(kind, base):
        raise ToolError(f"{model_id} is no model use picture draws with: an SDXL or SD 1.5 checkpoint, or an Anima diffusion model "
                        "(its text encoder and VAE are known). Open a saved workflow for it instead (list_workflows).")
    wanted = os.path.relpath(path, root).replace("\\", "/")
    value = next((name for name in reference_blocks._choices(info, *loader) if name.replace("\\", "/") == wanted), None)
    if value is None:
        raise ToolError(f"ComfyUI's {loader[0]} does not list {wanted}: is it in that model folder?")
    return value, base


def _empty_canvas():
    """Refuses a standalone block on a canvas that already makes a picture: it would run as a second one."""
    try:
        _page("block_model", {"near_node_id": None})
    except ToolError as error:
        if "No sampler" in str(error):
            return
    raise ToolError("The canvas already makes a picture: run it, or new_workflow (blank) first for a separate one.")


def add_nodes(ctx, nodes=None, near_node_id=None, replace=False, block=None, image=None, scene=None, use=None, want=None, model=None, route=None,
              save_node_id=None, plan=None, pose_id=None, pose_options=...):
    limited = []
    if pose_options is not ... and pose_id is None:
        raise ToolError("pose_options requires pose_id.")
    if pose_id is not None:
        from . import mcp_poses, pose_presets, pose_render
        options = {} if pose_options is ... else pose_options
        if str(pose_id).startswith("draft:"):  # a draft: drawn, shown, or put to use (mcp_drafts.py)
            from . import mcp_drafts
            return mcp_drafts.run(ctx, pose_id, options, near_node_id)
        to, pose_options, limited = mcp_poses.prepare(ctx, pose_id, options)
        if to != "block":
            if replace is not False or any(v is not None for v in (
                    nodes, near_node_id, block, image, scene, use, want, model, route, save_node_id, plan)):
                raise ToolError("Use only pose_id and pose_options for image or save.")
            if to == "save":
                answer = mcp_poses.save_copy(ctx, pose_options["draft"], options)
            else:
                target_id = _id(options["node_id"], "node_id") if "node_id" in options else None
                _allowed(ctx, ["LoadImage"])
                try:
                    picture = pose_render.render_for_canvas(pose_id, {}, pose_options)
                except (OSError, ValueError) as exc:
                    raise ToolError(pose_render.file_error(exc) if isinstance(exc, OSError) else str(exc)) from exc
                answer = _page("add_nodes", {"pose_image": picture["image"], "node_id": target_id}, timeout=60)
            if limited:
                answer["limited"] = limited
            return answer
        ready = pose_wiring.BLOCK_OF[pose_presets.kind_of(pose_id)]  # the block for a skeleton or for a depth map
        ready_want = reference_blocks.BLOCKS[ready]["want"]
        if (block not in (None, ready) or use not in (None, "follow") or want not in (None, ready_want)
                or any(v is not None for v in (nodes, image, route, plan))):
            raise ToolError("Use pose_id alone or with the follow/preset block.")
        if block is None:
            use = "follow"
        want = ready_want
    if plan is not None:
        return mcp_plans.propose(ctx, plan)
    if route is not None:
        if mcp_plans.is_card(ctx, route):
            return mcp_plans.build_answered(ctx, route)
        return mcp_routes.build(ctx, str(route), model)
    if not isinstance(replace, bool):
        raise ToolError("replace must be true or false.")
    if [nodes is not None, block is not None, use is not None].count(True) != 1:
        raise ToolError("Give one of: use (from the blocks in begin_task's or get_situation's answer, with want), block (a ready-made one by name) or nodes (a group in API form).")
    if use is not None:
        task = ai_tasks.get_task(ctx["task"]) if ctx.get("task") else None
        try:  # the way the user picked for this use, else the use's best block this ComfyUI can run
            block = reference_blocks.pick(str(use), None if want is None else str(want), object_info(ctx), bool(scene),
                                          (ai_toolbox.effective(task) or {}).get("ways") or ())
        except reference_blocks.BlockError as error:
            raise ToolError(str(error))
    follows = pose_wiring.PRESETS.get(block)  # "pose" or "depth": a ready control picture, wired only where AMB can verify it
    if block is not None:
        loader, base = None, None
        if reference_blocks.BLOCKS.get(str(block), {}).get("standalone"):  # a picture from words: the model it draws with, an empty canvas
            loader, base = _picture_model(ctx, model, object_info(ctx))
            _empty_canvas()
        if pose_id is not None:
            if block != ready:
                raise ToolError("The selected follow block cannot use a pose preset.")
            image = "$preset"  # render only after family, models and node permissions pass
        elif reference_blocks.BLOCKS.get(str(block), {}).get("takes") in ("reference", "picture") and image:
            image = ai_pictures.to_input(image)  # the picture to follow or work on, where LoadImage reads
        if reference_blocks.BLOCKS.get(str(block), {}).get("scene") and scene:
            scene = ai_pictures.to_input(scene)
        line, verified_base = None, None
        def canvas_base():
            nonlocal line, verified_base
            if line is None:
                line = _model_line(near_node_id, pose=bool(follows)) or {}
            if follows:
                if not line.get("ticket"):
                    raise ToolError("Pose auto-wiring needs a fresh canvas check. Reload AMB or use pose_options.to=image.")
                if verified_base is None:
                    verified_base = pose_wiring.loader_base(line.get("model"), line.get("loader"))
                return verified_base
            return model_advice._main_base(line.get("model") or "")

        main_base = (lambda: base) if loader else canvas_base

        def build():  # a ready-made block (reference_blocks.py): its roles are found on the canvas, what it cannot splice it replaces
            return reference_blocks.build(str(block), object_info(ctx), image, main_base,
                                          _base_of, scene, lambda name: picture_size(ai_tasks.folder_paths.get_annotated_filepath(name)), loader)
        try:
            try:
                built = build()
            except reference_blocks.MissingModel:  # a model just downloaded into a subfolder: ComfyUI's lists see it once read anew
                model_download.forget_file_lists()
                forget_object_info()
                built = build()
            nodes, replace = built["nodes"], True
        except reference_blocks.BlockError as error:
            raise ToolError(str(error))
    else:
        _api_nodes(nodes, canvas_refs=True)
        main_base = lambda: _line_base(near_node_id)  # noqa: E731
    _allowed(ctx, [spec["class_type"] for spec in nodes.values()])
    guard = {}
    if follows:
        from . import pose_render
        guard = {"pose_wire": {"ticket": line["ticket"], "model": line["model"], "family": pose_wiring.family(verified_base),
                               **({"kind": follows} if follows != "pose" else {})}}
        if pose_id is not None:
            try:
                image = pose_render.render_for_canvas(pose_id, line or {}, pose_options)["image"]
            except OSError as error:
                raise ToolError(pose_render.file_error(error)) from error
            except ValueError as error:
                raise ToolError(str(error)) from error
        nodes["reference"]["inputs"]["image"] = pose_render.load_image_value(image)
    answer = _next(_page("add_nodes", {**guard, "nodes": nodes, "replace": replace,
                                       "roles": built["roles"] if block is not None else {},
                                       "near_node_id": None if near_node_id is None else _id(near_node_id, "near_node_id"),
                                       "save_node_id": None if save_node_id is None else _id(save_node_id, "save_node_id")}, timeout=60))
    if limited and isinstance(answer, dict):
        answer["limited"] = limited
    if block is not None and isinstance(answer, dict):
        answer["block"] = str(block)  # which one this ComfyUI ran for the use (block_chain.py reads what it gives)
    if block is not None and isinstance(answer, dict) and not answer.get("unwired") and answer.get("reaches_output") is not False:
        answer["next"] = built["after"]
        if built["tested"]:
            answer["tested"] = built["tested"]  # so the AI can say how long it will take
    return _heads_up(ctx, answer, [str(block)] if block is not None else [], [spec["class_type"] for spec in nodes.values()], main_base)


def connect_nodes(ctx, from_node_id, to_node_id, input=None, output=None, replace=None):
    if output is not None and (isinstance(output, bool) or not isinstance(output, (int, str)) or len(str(output)) > 100):
        raise ToolError("output is the output's slot number or its name.")
    output = int(output) if isinstance(output, str) and output.strip().isdigit() else output
    if input is not None and (not isinstance(input, str) or not input or len(input) > 100):
        raise ToolError("input is the input's name, as add_node, find_nodes or describe_canvas give it.")
    if replace is not None and not isinstance(replace, bool):
        raise ToolError("replace must be true or false.")
    # Preserve the old explicit-input form's default output and replacement behaviour.
    if input is not None and output is None:
        output = 0
    return _next(_page("connect_nodes", {"from_node_id": _id(from_node_id, "from_node_id"), "output": output,
                                         "to_node_id": _id(to_node_id, "to_node_id"), "input": input, "replace": replace}))


def _lora_name(lora):
    if not isinstance(lora, str) or not lora.strip() or len(lora) > 1024:
        raise ToolError("lora takes the loaded filename or model_id.")
    if lora.startswith("loras:"):
        _, _, root, path = _resolve_model(lora)
        return os.path.relpath(path, root).replace(os.sep, "/")
    return lora


def set_values(ctx, node_id=None, values=None, stage=None, lora=None):
    if stage is not None or lora is not None:
        if sum(x is not None for x in (node_id, stage, lora)) != 1:
            raise ToolError("Choose one target: node_id, stage or lora.")
        if stage is not None and stage not in ("base", "upscale", "refine"):
            raise ToolError("stage takes base, upscale or refine.")
        target = {"stage": stage} if stage is not None else {"lora": _lora_name(lora)}
        if lora is not None and (not isinstance(values, dict) or set(values) - {"strength_model", "strength_clip"}):
            raise ToolError("LoRA weights are strength_model and strength_clip.")
        return _page("set_values", {**target, "values": mcp_fill.flat_values(values)})
    if node_id is None:
        return _page("set_values", {"node_id": None, "values": mcp_fill.node_values(values)})
    if not values:
        raise ToolError("values is an object {setting name: value}.")
    return _page("set_values", {"node_id": _id(node_id, "node_id"), "values": mcp_fill.flat_values(values)})


def remove_nodes(ctx, node_ids=None, mode="remove", lora=None):
    if mode not in ("remove", "bypass", "restore"):
        raise ToolError("mode takes bypass, restore or remove.")
    if lora is not None:
        if node_ids is not None:
            raise ToolError("Choose lora or node_ids.")
        return _page("remove_nodes", {"lora": _lora_name(lora), "mode": mode})
    if not isinstance(node_ids, list) or not 0 < len(node_ids) <= MAX_REMOVE:
        raise ToolError(f"node_ids lists 1 to {MAX_REMOVE} node ids.")
    ids = [_id(item, "node_ids") for item in node_ids]
    if mode != "remove":
        return _page("remove_nodes", {"node_ids": ids, "mode": mode})
    return _next(_page("remove_nodes", {"node_ids": ids}))


def new_workflow(ctx, name="", nodes=None):
    if nodes is not None:
        _api_nodes(nodes)
        _allowed(ctx, [spec["class_type"] for spec in nodes.values()])
    return _page("new_workflow", {"name": str(name or "")[:60], "nodes": nodes}, timeout=60)


def open_workflow(ctx, workflow):
    return _page("open_workflow", mcp_fill.opening(workflow)[0], timeout=60)


_NODE_ID = {"type": "integer"}
_VALUES = {"type": "object", "description": "{setting: value}; a choice exactly as listed."}
_NEIGHBOURS = {"oneOf": [_NODE_ID, {"type": "array", "items": _NODE_ID, "minItems": 1, "maxItems": 8}]}

CANVAS_TOOLS = dict([
    _action("find_nodes", "Look up node types",
            "Node types, built in and custom. query: up to 5 brief candidates; types=[...]: their inputs, "
            "choices, ranges and outputs.",
            find_nodes, {"query": {"type": "string"}, "types": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_FOUND}},
            read_only=True),
    _action("add_node", "Add a node",
            "Adds a node, wired in the same call: wire_from feeds it, wire_to takes its output (an input already "
            "fed is spliced, its old source now feeding the new node: a ControlNet or LoRA before a KSampler); "
            "insert_after=ID splices it behind a node. Same type or same socket name wires itself; anything "
            "ambiguous changes nothing and lists the choices; replace:true replaces what it cannot splice. One "
            "Ctrl+Z step. Several nodes wired to each other (an inpaint or upscale branch): add_nodes, in one call.",
            add_node, {"type": {"type": "string", "description": "A node type from find_nodes, e.g. KSampler."},
                       "values": _VALUES, "title": {"type": "string"}, "near_node_id": _NODE_ID,
                       "insert_after": _NODE_ID, "insert_type": {"type": "string", "description": "Through type, only if asked (e.g. IMAGE)."},
                       "wire_from": _NEIGHBOURS, "wire_to": _NEIGHBOURS, "replace": {"type": "boolean"}}, ["type"]),
    _action("add_nodes", "Add a group of nodes",
            'Add API nodes as one undoable group: {"a":{"class_type":"VAEEncode","inputs":{"pixels":["#12",0],'
            '"vae":["#4","VAE"]}},"b":{...,"inputs":{"samples":["a",0]},"wire_to":15}}. Links name a group key '
            'or canvas "#id" and an output slot/name; wire_to as in add_node. Returns node IDs by key. '
            "use/want picks a block; near_node_id picks its sampler. pose_id and pose_options: get_toolbox(skill='poses'), drafts (your SVG): skill='drafts'. "
            "plan builds a picture on a new tab after the user agrees.",
            add_nodes, {"nodes": {"type": "object"}, "use": {"type": "string", "enum": list(reference_blocks.JOBS)},
                        "want": {"type": "string", "description": "Kind from begin_task."},
                        "block": {"type": "string"},
                        "pose_id": {"type": "string"},
                        "pose_options": {"type": "object"},
                        "image": {"type": "string", "description": "Repaint mask, reference, or follow/preset skeleton."},
                        "scene": {"type": "string", "description": "Background for place_in_scene."},
                        "near_node_id": _NODE_ID, "replace": {"type": "boolean"},
                        "model": {"type": "string", "description": "use=picture: a model_id, else the task's picked one."},
                        "route": {"type": "string", "description": "From ask_user(routes=true) or an approved plan card. Builds on a new tab."},
                        "plan": {"type": "array", "maxItems": 6, "items": {"type": "object"},
                                 "description": "Picture first, e.g. [{use:'picture',model},{use:'refine',model},{use:'upscale'}]."}}),
    _action("connect_nodes", "Wire two nodes",
            'Use canvas IDs: connect_nodes(from_node_id=12, to_node_id=27, input="model"). Without slots, '
            "wire unique type/name matches. Ambiguous: no changes; retry with output and input. "
            "replace=true allows rewiring. One undo.",
            connect_nodes, {"from_node_id": _NODE_ID, "output": {"type": "string", "description": "Optional output slot number or name."},
                            "to_node_id": _NODE_ID, "input": {"type": "string"}, "replace": {"type": "boolean"}},
            ["from_node_id", "to_node_id"]),
    _action("set_values", "Change a node's settings",
            'Set {setting:value} by node_id, unique stage, or loaded lora filename (strength_model/strength_clip). '
            'Without a target, infer a unique widget or use {"12":{"denoise":0.5}}.',
            set_values, {"node_id": _NODE_ID, "stage": {"enum": ["base", "upscale", "refine"]},
                         "lora": {"type": "string"}, "values": _VALUES}, ["values"], destructive=True),
    _action("remove_nodes", "Remove or bypass nodes",
            "node_ids: remove with wires, or bypass/restore keeping wires. lora: loaded filename; removal reconnects its chain.",
            remove_nodes, {"node_ids": {"type": "array", "items": _NODE_ID, "maxItems": MAX_REMOVE},
                           "lora": {"type": "string"}, "mode": {"enum": ["remove", "bypass", "restore"]}},
            destructive=True),
    _action("new_workflow", "Start a new workflow",
            "Opens a new workflow tab, the user's open one untouched: blank, or built from nodes in ComfyUI's API "
            "form ({\"1\": {\"class_type\": \"CLIPTextEncode\", \"inputs\": {\"text\": \"...\", \"clip\": [\"2\", 1]}}}: a value "
            "or [node id, output slot]). Checked before it opens; the answer maps your ids to node ids.",
            new_workflow, {"name": {"type": "string"}, "nodes": {"type": "object"}}),
    _action("open_workflow", "Open a saved workflow",
            "Opens a saved workflow or a gallery picture's own in a new tab, the open one kept, "
            "to run it or build on it with add_node, connect_nodes and set_values.",
            open_workflow, {"workflow": {"type": "string", "description": "A list_workflows name or a search_images picture."}},
            ["workflow"]),
])
