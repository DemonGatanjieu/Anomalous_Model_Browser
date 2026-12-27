"""Pure record repair, formatting, media lookup, and step-result helpers for api/ai_tasks.py."""

import json
import os

import folder_paths

MAX_TEXT = 300
MAX_RESULTS = 40
MEDIA_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".webm"}
ABOUT_TYPES = {"model": "model_id", "image": "image", "combo": "name", "workflow": "name", "reading_view": "name", "canvas": "tab"}  # what a user's task is about


def _mend(task):
    """A record damaged by hand or by an older version, made readable in memory (one bad file must not stop the
    others loading, nor every AI's get_answers): steps that are not objects dropped, a panel, its blocks, results
    and answers of the wrong shape emptied. Saved like that only when the task changes."""
    task["steps"] = [step for step in task.get("steps") or [] if isinstance(step, dict)] if isinstance(task.get("steps"), list) else []
    for step in task["steps"]:
        if "panel" in step:
            panel = step["panel"] if isinstance(step["panel"], dict) else {}
            panel["blocks"] = [block for block in panel.get("blocks") or [] if isinstance(block, dict)] if isinstance(panel.get("blocks"), list) else []
            step["panel"] = panel
        for key, shape in (("results", list), ("answers", dict)):
            if key in step and not isinstance(step[key], shape):
                step[key] = shape()


def _stop_running(task):
    """Steps a call or a run left "running" when ComfyUI stopped: nothing watches them any more."""
    stopped = False
    for step in task.get("steps") or []:
        if step.get("state") == "asking" and step.get("gate") and not step["gate"].get("timed_out"):
            step["gate"]["timed_out"] = True  # no old process is still waiting for this decision
            stopped = True
        if step.get("state") == "running":
            step.update(state="stopped", ok=False, error="ComfyUI 重启时这一步还没结束 / ComfyUI restarted before this step ended")
            step.pop("listening", None)  # nor waits (ai_run_wake.py)
            stopped = True
    return stopped


def _short(value, limit=MAX_TEXT):
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text if len(text) <= limit else text[:limit] + "…"


def _about(items):
    """What the user handed to the AI with a task (a model, an output image, a combo), checked: plain strings only."""
    out = []
    for item in items if isinstance(items, list) else []:
        key = ABOUT_TYPES.get(item.get("type")) if isinstance(item, dict) else None
        if key and isinstance(item.get(key), str) and item[key].strip():
            out.append({"type": item["type"], key: _short(item[key].strip(), 300),
                        **({"label": _short(item["label"], 120)} if isinstance(item.get("label"), str) else {})})
    return out[:5]


def summary_of(tool, arguments):
    """A few words on what a call asked for: its main argument."""
    for key in ("title", "query", "text", "name", "workflow", "character", "model_id", "url", "what", "names", "type", "types"):
        if arguments.get(key) not in (None, "", []):
            value = arguments[key]
            if key == "model_id":  # "type:0:folder/file.safetensors": the file, and where it moves to
                value = str(value).split(":", 2)[-1].rsplit("/", 1)[-1] + (f" → {arguments['to_type']}" if arguments.get("to_type") else "")
            return _short(f"{tool}: {_short(value, 120)}", 160)
    return tool


def _model_result(model_id):
    from .mcp_tools import _resolve_model
    try:
        folder_type, path_idx, base_dir, file_path = _resolve_model(model_id)
    except Exception:  # noqa: BLE001 - a model that went away is still worth its id
        return {"type": "model", "model_id": str(model_id)}
    rel = os.path.relpath(file_path, base_dir).replace(os.sep, "/")
    return {"type": "model", "model_id": str(model_id), "folder": folder_type, "path_idx": path_idx, "rel": rel,
            "name": os.path.basename(file_path)}


def _download_result(started):
    """A download the AI started (mcp_actions' answer): the file it makes, and its size when the site said."""
    size = started.get("size")
    return {"type": "download", "file": _short(str(started.get("to") or "").rsplit("/", 1)[-1], 200),
            "size": size if isinstance(size, int) and size > 0 else None}


def results_of(tool, arguments, data, *, model_result=_model_result):
    """What came out of a call, for the page to show and lead to."""
    data = data if isinstance(data, dict) else {}
    out = []
    if tool in ("set_model", "add_lora", "open_in_anomalous") and arguments.get("model_id"):
        out.append(model_result(arguments["model_id"]))
    if tool in ("open_workflow", "run_workflow"):  # one of ComfyUI's templates: which, for the page to name
        from .official_templates import used
        out.extend(item for item in [used(arguments.get("workflow"))] if item)
    if tool == "place_combo" and arguments.get("name"):
        out.append({"type": "combo", "name": _short(arguments["name"], 120)})
    if isinstance(data.get("_activity"), str):
        out.append({"type": "canvas", "activity": data["_activity"]})
    if tool == "speak":
        out.extend({"type": "audio", "file": _short(f, 200)} for f in data.get("files") or [] if isinstance(f, str))
    if tool == "scan_models" and data.get("started"):
        out.append({"type": "scan"})
    if tool == "download_model" and data.get("started"):
        out.append({**_download_result(data), "name": _short(str(data.get("model") or ""), 160)})
    if tool == "download_missing_models":
        out.extend(_download_result(item) for item in data.get("started") or [] if isinstance(item, dict))
    return out[:MAX_RESULTS]


def _count_of(data):
    """How many things a read found: the length of its first list."""
    if isinstance(data, dict):
        for value in data.values():
            if isinstance(value, list):
                return len(value)
    return None


def _output_media(path, folder="output"):
    """An output-folder file the AI names ("subfolder/name.png"), as an image result, or None; with
    `folder` "temp", a run's preview there (gone when ComfyUI restarts)."""
    root = os.path.realpath(folder_paths.get_temp_directory() if folder == "temp" else folder_paths.get_output_directory())
    full = os.path.realpath(os.path.join(root, str(path).replace("\\", "/").lstrip("/")))
    if os.path.commonpath((root, full)) != root or not os.path.isfile(full):
        return None
    if os.path.splitext(full)[1].lower() not in MEDIA_EXTS:
        return None
    rel = os.path.relpath(full, root).replace(os.sep, "/")
    subfolder, _, filename = rel.rpartition("/")
    return {"type": "image", "filename": filename, "subfolder": subfolder, "folder": "temp" if folder == "temp" else "output"}
