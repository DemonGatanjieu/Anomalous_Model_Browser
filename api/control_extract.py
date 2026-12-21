"""Reads a skeleton or a depth map out of a picture for the control library, without touching the canvas.

One picture goes through one small workflow in ComfyUI's own queue: the built-in block (blocks/extract_pose.json,
extract_depth.json) or a saved workflow the user set as their own way (extract_ways.py), compiled by the page. The
prompt is posted under a client id of its own, so nothing it makes lands on the open canvas, and its history entry is
removed once it is read. The page polls job(), turns the answer into a library asset and saves it through the pose
routes, which keep the source picture's veil (pose_presets.save, "from").

A workflow of the user's own needs one LoadImage (of several, the one titled "AMB 输入" or "AMB input") and one result
(of several, the one titled "AMB 输出" or "AMB output"): a skeleton is read from the openpose_json a pose node
reports, else from the result picture; a depth map from the result picture.
"""
import asyncio
import os
import threading
import time
import uuid

import folder_paths
from aiohttp import web

from . import local_guard, reference_blocks
from .path_utils import resolve_within

BLOCK_OF = {"pose": "extract_pose", "depth": "extract_depth"}
CLIENT = "anomalous-extract"
PICTURES = (".png", ".jpg", ".jpeg", ".webp", ".bmp")
INPUT_MARKS = ("amb 输入", "amb input")
OUTPUT_MARKS = ("amb 输出", "amb output")
VIEWS = {"PreviewImage": "images", "SaveImage": "images"}
POSE_NODES = ("DWPreprocessor", "OpenposePreprocessor")
DEPTH_NODES = ("DepthAnythingV2Preprocessor", "DepthAnythingPreprocessor", "Zoe_DepthAnythingPreprocessor",
               "MiDaS-DepthMapPreprocessor", "Zoe-DepthMapPreprocessor", "LeReS-DepthMapPreprocessor",
               "Metric3D-DepthMapPreprocessor")
READERS = {"pose": POSE_NODES, "depth": DEPTH_NODES}
MAX_NODES = 300
MAX_JOBS = 40
# What the pack fetches by itself the first time, to say so before the user waits for it.
FIRST_FILES = {"DWPreprocessor": ("dw-ll_ucoco_384_bs5.torchscript.pt", "yolox_l.torchscript.pt"),
               "OpenposePreprocessor": ("body_pose_model.pth",), "DepthAnythingV2Preprocessor": ("depth_anything_v2_vitl.pth",)}
_jobs = {}
_lock = threading.Lock()


class ExtractError(ValueError):
    """Why a picture cannot be read: `reason` is a code the page words, `detail` what it names."""
    def __init__(self, reason, detail=""):
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason, self.detail = reason, detail


def installed():
    """The node types ComfyUI has, in object_info's shape as far as a block asks."""
    import nodes

    return {kind: {} for kind in nodes.NODE_CLASS_MAPPINGS}


def _downloaded(node):
    """Whether the files `node` fetches on its first run are here; None when that cannot be told."""
    root, wanted = os.environ.get("AUX_ANNOTATOR_CKPTS_PATH"), FIRST_FILES.get(node)
    if not wanted or not root or not os.path.isdir(root):
        return None
    found = {name for _folder, _dirs, files in os.walk(root, followlinks=True) for name in files}
    return all(name in found for name in wanted)


def builtin(kind, info=None):
    """The built-in way here: {block, node, pack, usable, on, downloaded}."""
    info = installed() if info is None else info
    name = BLOCK_OF[kind]
    block = reference_blocks.stand_in(reference_blocks.BLOCKS[name], info)
    node, pack = next(iter(block["packs"].items()))
    usable = node in info
    return {"block": name, "node": node, "pack": pack, "usable": usable, "on": name not in reference_blocks.turned_off(),
            "downloaded": _downloaded(node) if usable else None}


def builtin_prompt(kind, info=None):
    """The built-in way as an API prompt; the picture is filled in by prepared()."""
    info = installed() if info is None else info
    way = builtin(kind, info)
    if not way["usable"]:
        raise ExtractError("pack", way["pack"])
    if not way["on"]:
        raise ExtractError("off", way["block"])
    return reference_blocks.nodes_of(way["block"], info, "picture.png")


def source_value(source):
    """LoadImage's value for a picture in ComfyUI's input, output or temp folder ({type, image}), checked to be there."""
    roots = {"input": folder_paths.get_input_directory, "output": folder_paths.get_output_directory,
             "temp": folder_paths.get_temp_directory}
    if not isinstance(source, dict):
        raise ExtractError("source")
    kind, rel = source.get("type", "input"), source.get("image")
    if not isinstance(kind, str) or kind not in roots or not isinstance(rel, str) or len(rel) > 1024:
        raise ExtractError("source")
    rel = rel.replace("\\", "/")
    if any(part in ("", ".", "..") or ":" in part or "\x00" in part for part in rel.split("/")) or not rel.lower().endswith(PICTURES):
        raise ExtractError("source")
    try:
        path = resolve_within(roots[kind](), rel)
    except ValueError:
        raise ExtractError("source") from None
    if not os.path.isfile(path):
        raise ExtractError("gone")
    return f"{rel} [{kind}]"


def _title(spec):
    meta = spec.get("_meta")
    return str((meta if isinstance(meta, dict) else {}).get("title") or "").strip().casefold()


def _links(spec):
    return [(name, value) for name, value in spec["inputs"].items()
            if isinstance(value, list) and len(value) == 2 and isinstance(value[0], (str, int)) and type(value[1]) is int]


def _ancestors(nodes, start):
    found, waiting = set(), [start]
    while waiting:
        key = waiting.pop()
        if key in found or key not in nodes:
            continue
        found.add(key)
        waiting.extend(str(value[0]) for _name, value in _links(nodes[key]))
    return found


def _one(keys, nodes, marks, none, several):
    """The only one of `keys`, or the one whose title says it is meant."""
    marked = [key for key in keys if _title(nodes[key]) in marks]
    chosen = marked or keys
    if len(chosen) != 1:
        raise ExtractError(several if chosen else none)
    return chosen[0]


def _checked(prompt):
    if not isinstance(prompt, dict) or not 1 <= len(prompt) <= MAX_NODES:
        raise ExtractError("workflow")
    nodes = {}
    for key, spec in prompt.items():
        if not isinstance(spec, dict) or not isinstance(spec.get("class_type"), str) or not isinstance(spec.get("inputs"), dict):
            raise ExtractError("workflow")
        nodes[str(key)] = {"class_type": spec["class_type"], "inputs": dict(spec["inputs"]),
                           **({"_meta": spec["_meta"]} if isinstance(spec.get("_meta"), dict) else {})}
    return nodes


def prepared(prompt, kind, value, info=None):
    """`prompt` cut down to what reads `kind` from the picture `value`: one picture in, one preview out, nothing saved.
    Returns (nodes, the id of the preview)."""
    nodes = _checked(prompt)
    info = installed() if info is None else info
    source = _one([key for key, spec in nodes.items() if spec["class_type"] == "LoadImage"], nodes, INPUT_MARKS, "no_input", "inputs")
    reached = [key for key in nodes if key != source and source in _ancestors(nodes, key)]
    marked = [key for key in reached if _title(nodes[key]) in OUTPUT_MARKS]
    views = [key for key in reached if nodes[key]["class_type"] in VIEWS]
    readers = [key for key in reached if nodes[key]["class_type"] in READERS[kind]]
    if not marked and len(views) > 1 and len(readers) == 1:  # a comparison beside the result: the view right after the reader
        direct = [key for key in views if any(str(link[0]) == readers[0] for _name, link in _links(nodes[key]))]
        views = direct or views
    if marked or views:
        result = _one(marked or views, nodes, OUTPUT_MARKS, "no_output", "outputs")
    else:
        result = _one(readers, nodes, OUTPUT_MARKS, "no_output", "outputs")
    if nodes[result]["class_type"] in VIEWS:
        link = nodes[result]["inputs"].get("images")
        if not isinstance(link, list):
            raise ExtractError("no_output")
    else:
        link = [result, 0]
    kept = _ancestors(nodes, str(link[0]))
    missing = sorted({nodes[key]["class_type"] for key in kept if nodes[key]["class_type"] not in info})
    if missing:
        raise ExtractError("nodes", ", ".join(missing[:5]))
    cut = {key: {field: part for field, part in nodes[key].items() if field != "_meta"} for key in nodes if key in kept}
    cut[source]["inputs"] = {**cut[source]["inputs"], "image": value}
    cut[source]["inputs"].pop("upload", None)
    cut["amb_result"] = {"class_type": "PreviewImage", "inputs": {"images": [str(link[0]), link[1]]}}
    return cut, "amb_result"


def _comfy(base_url, method, path, body=None):
    from .mcp_actions import _local
    from .mcp_tools import ToolError

    try:
        return _local({"base_url": base_url}, method, path, body)
    except ToolError:
        raise ExtractError("unreachable") from None


def _why(data):
    """ComfyUI's reason for refusing a prompt, short."""
    errors = [error for entry in ((data or {}).get("node_errors") or {}).values() for error in entry.get("errors") or []]
    words = "; ".join(str(error.get("details") or error.get("message") or "") for error in errors[:3])
    return (words or str(((data or {}).get("error") or {}).get("message") if isinstance((data or {}).get("error"), dict) else ""))[:300]


def start(data, base_url):
    """Queues one picture: {job, state}."""
    kind = data.get("kind")
    if not isinstance(kind, str) or kind not in BLOCK_OF:
        raise ExtractError("workflow")
    value = source_value(data.get("source"))
    own = data.get("prompt") is not None
    nodes, result = prepared(data["prompt"] if own else builtin_prompt(kind), kind, value)
    status, answer = _comfy(base_url, "POST", "/prompt", {"prompt": nodes, "client_id": CLIENT})
    prompt_id = (answer or {}).get("prompt_id")
    if status != 200 or not prompt_id:
        raise ExtractError("refused", _why(answer))
    with _lock:
        for old in sorted(_jobs, key=lambda key: _jobs[key]["at"])[:max(0, len(_jobs) - MAX_JOBS + 1)]:
            del _jobs[old]
        job_id = uuid.uuid4().hex
        _jobs[job_id] = {"prompt": prompt_id, "kind": kind, "result": result, "at": time.time(), "own": own, "answer": None}
    return {"job": job_id, "state": "queued"}


def _read(entry, record):
    """What a finished run gives the page: {state: done, openpose_json?, image?} or why it failed."""
    state = record.get("status") or {}
    if state.get("status_str") == "error":
        messages = [item for item in state.get("messages") or [] if isinstance(item, (list, tuple)) and len(item) == 2]
        if any(name == "execution_interrupted" for name, _body in messages):
            return {"state": "cancelled"}
        words = next((str((body or {}).get("exception_message") or "") for name, body in messages if name == "execution_error"), "")
        return {"state": "failed", "reason": "memory" if "out of memory" in words.lower() else "failed", "detail": words.strip()[:300]}
    outputs = record.get("outputs") or {}
    answer = {"state": "done", "kind": entry["kind"]}
    if entry["kind"] == "pose":
        poses = next((output["openpose_json"] for output in outputs.values() if output.get("openpose_json")), None)
        if poses and isinstance(poses[0], str):
            answer["openpose_json"] = poses[0]
    pictures = (outputs.get(entry["result"]) or {}).get("images") or []
    if pictures:
        answer["image"] = {"type": pictures[0].get("type", "temp"),
                           "image": "/".join(part for part in (pictures[0].get("subfolder"), pictures[0]["filename"]) if part)}
    return answer if len(answer) > 2 else {"state": "failed", "reason": "empty", "detail": ""}


def job(job_id, base_url):
    """How a job is going: queued (with how many runs are ahead), running, done, failed or cancelled."""
    entry = _jobs.get(job_id)
    if not entry:
        raise FileNotFoundError
    if entry["answer"]:
        return entry["answer"]
    prompt_id = entry["prompt"]
    _status, history = _comfy(base_url, "GET", f"/history/{prompt_id}")
    record = (history or {}).get(prompt_id)
    if record:
        entry["answer"] = _read(entry, record)
        _comfy(base_url, "POST", "/history", {"delete": [prompt_id]})  # this run only: it is no picture of the user's
        return entry["answer"]
    _status, queue = _comfy(base_url, "GET", "/queue")
    running = [item[1] for item in (queue or {}).get("queue_running") or []]
    if prompt_id in running:
        return {"state": "running"}
    waiting = [item[1] for item in sorted((queue or {}).get("queue_pending") or [], key=lambda item: item[0])]
    if prompt_id in waiting:
        return {"state": "queued", "ahead": waiting.index(prompt_id) + len(running)}
    entry["lost"] = entry.get("lost", 0) + 1  # between the queue and the history for a moment; taken out of both, gone
    if entry["lost"] > 5:
        entry["answer"] = {"state": "cancelled"}
        return entry["answer"]
    return {"state": "running"}


def cancel(job_id, base_url):
    """Takes the job out of the queue, or stops it when it is the one running; never another run."""
    entry = _jobs.get(job_id)
    if not entry:
        raise FileNotFoundError
    if not entry["answer"]:
        state = job(job_id, base_url)
        if state["state"] == "queued":
            _comfy(base_url, "POST", "/queue", {"delete": [entry["prompt"]]})
        elif state["state"] == "running":
            _comfy(base_url, "POST", "/interrupt", {"prompt_id": entry["prompt"]})
        if not entry["answer"]:
            entry["answer"] = {"state": "cancelled"}
    return entry["answer"]


async def handle(fn, *args):
    try:
        return web.json_response(await asyncio.to_thread(fn, *args), headers={"Cache-Control": "no-store"})
    except ExtractError as error:
        return web.json_response({"error": str(error), "reason": error.reason, "detail": error.detail}, status=409)
    except FileNotFoundError:
        return web.json_response({"error": "Not found.", "reason": "gone"}, status=404)
    except PermissionError:
        return web.json_response({"error": "Not allowed here.", "reason": "refused"}, status=403)
    except (ValueError, OSError) as error:
        return web.json_response({"error": str(error) if isinstance(error, ValueError) else "Could not read or write.", "reason": "workflow"}, status=400)


def base_of(request):
    return f"{request.scheme}://{request.host}"


async def body_of(request):
    try:
        data = await request.json()
    except (ValueError, UnicodeError):
        data = None
    return data if isinstance(data, dict) else None


async def api_start(request):
    data = await body_of(request)
    return await handle(start, data or {}, base_of(request))


async def api_job(request):
    if not local_guard.may_change(request):  # it answers with what was read from a picture of this computer
        return local_guard.refusal()
    return await handle(job, request.query.get("id", ""), base_of(request))


async def api_cancel(request):
    data = await body_of(request)
    return await handle(cancel, str((data or {}).get("job", "")), base_of(request))


def register_routes(app):
    from . import extract_ways

    app.router.add_post("/anomalous/extract", api_start)
    app.router.add_get("/anomalous/extract/job", api_job)
    app.router.add_post("/anomalous/extract/cancel", api_cancel)
    extract_ways.register_routes(app)
