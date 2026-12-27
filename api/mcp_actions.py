"""The MCP tools that act: on the open canvas, through the page (mcp_bridge.py and
web/modules/mcp_bridge.js, which use Anomalous's own canvas code, so every change is one
Ctrl+Z step and lands in the activity log marked as the AI's), and on this ComfyUI server
through its own routes (scans, Anomalous TTS speech), so they behave exactly as from the UI.

Nothing here deletes or renames files. Tools that overwrite something on the canvas say so
(destructiveHint); AI apps ask the user before calling tools that are not read-only.
"""

import json
import os
import re
import ssl
import time
import urllib.error
import urllib.request

from . import ai_bases, ai_darkroom, ai_gates, ai_plans, ai_run_wake, job_sheets, mcp_fill, model_advice, model_guide, run_refusal
from .lora_info import trains_text_encoder
from .mcp_bridge import PageRefused, PageUnavailable, ask_page
from .mcp_tools import MAX_LIMIT, ToolError, _resolve_model, _schema

SPEAK_WAIT_SECONDS = 120
HISTORY_POLL_SECONDS = 1.5


def _page(action, args=None, timeout=30):
    try:
        return ask_page(action, args, timeout)
    except (PageUnavailable, PageRefused) as error:
        raise ToolError(str(error))


def _rel(base_dir, file_path):
    return os.path.relpath(file_path, base_dir).replace(os.sep, "/")


def _local(ctx, method, path, body=None, timeout=20):
    """(status, JSON) of one request to this ComfyUI server's own routes."""
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(ctx["base_url"] + path, data=data, method=method,
                                     headers={"Content-Type": "application/json"})
    # Loopback only (mcp_server checked the host); a self-signed certificate is the user's own.
    context = ssl._create_unverified_context() if ctx["base_url"].startswith("https:") else None
    try:
        with urllib.request.urlopen(request, timeout=timeout, context=context) as response:
            return response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b"null")
        except ValueError:
            return error.code, None
    except (urllib.error.URLError, OSError) as error:
        raise ToolError(f"Could not reach ComfyUI's own server: {error}")


# ---------------------------------------------------------------- canvas (through the page)

def describe_canvas(ctx):
    return _page("describe_canvas")


def set_prompt(ctx, prompt, role="positive", node_id=None, mode="replace", rewrite="", find=None):
    if role not in ("positive", "negative") or mode not in ("replace", "append"):
        raise ToolError("role is positive or negative; mode is replace or append.")
    if find is not None and (not isinstance(find, str) or not find or mode != "replace" or not isinstance(prompt, str)):
        raise ToolError('Use find="old text", prompt="new text" (empty to delete), with mode=replace.')
    if rewrite:  # the user's local helper writes it, where the AI app may not read the text (ai_darkroom.py)
        prompt = ai_darkroom.write(str(prompt), str(rewrite))
    return _page("set_prompt", {"text": str(prompt), "role": role, "node_id": node_id, "mode": mode, **({"find": find} if find is not None else {})})


def _base_note(result, folder_type, file_path):
    """The page's answer without the model line it reports, and base_model_note when a LoRA on that
    line does not suit its main model (model_advice.py)."""
    if not isinstance(result, dict):
        return result
    line = result.pop("line", None) or {}
    if folder_type == "loras":
        note = model_advice.lora_note(file_path, line)
    else:
        notes = (model_advice.lora_note(path, {"model": line.get("model")}) for path in model_advice.lora_paths(line.get("loras")))
        note = next((item for item in notes if item), None)
    if note:
        result["base_model_note"] = note
    return result


def set_model(ctx, node_id, model_id):
    folder_type, _idx, base_dir, file_path = _resolve_model(model_id)
    result = _page("set_model", {"node_id": node_id, "model": {"type": folder_type, "path": _rel(base_dir, file_path)}})
    return _base_note(result, folder_type, file_path)


def add_lora(ctx, model_id, after_node_id=None, strength_model=1.0, strength_clip=1.0, fill_trigger=False):
    folder_type, _idx, base_dir, file_path = _resolve_model(model_id)
    if folder_type != "loras":
        raise ToolError("add_lora takes a model from the loras folder.")
    if not isinstance(fill_trigger, bool):
        raise ToolError("fill_trigger takes true or false.")
    meta = model_guide.get_metadata(file_path)
    source, tags, core = model_guide.trigger_guide(file_path, meta)
    examples = model_advice.author_examples(file_path, "loras", meta.get("hash", "")).get("lora_weight")
    advice = {"model_id": model_id}
    if tags:
        advice.update(trigger_words=tags[:4], trigger_source=source)
        if len(tags) > 4:
            advice["more_words"] = len(tags) - 4
    if note := meta.get("ai_note"):
        advice["user_notes"] = note[:240]
    if isinstance(meta.get("prompt_weight"), float):
        advice["user_weight"] = meta["prompt_weight"]
    if examples:
        weights = [float(w) for w in examples.split("–")]
        advice["example_weight"] = examples
        if not min(weights) <= float(strength_model) <= max(weights):
            advice["outside_example_weight"] = True
    result = _page("add_lora", {"model": {"type": folder_type, "path": _rel(base_dir, file_path)},
                                "triggers": tags[:4], "core": core, "fill_trigger": fill_trigger,
                                "text_encoder": trains_text_encoder(file_path), "after_node_id": after_node_id,
                                "strength_model": float(strength_model), "strength_clip": float(strength_clip)})
    result["guidance"] = advice
    return _base_note(result, folder_type, file_path)


def place_combo(ctx, name):
    return _page("place_combo", {"name": str(name)})


def check_workflow_models(ctx, brief=False):
    if not isinstance(brief, bool):
        raise ToolError("brief takes JSON true or false.")
    result = _page("check_models", {"brief": brief}, timeout=90)
    positive = result.pop("_positive", [])
    warnings = []
    for node, name in result.pop("_loras", []):
        for path in model_advice.lora_paths([name]):
            _, _, core = model_guide.trigger_guide(path, model_guide.get_metadata(path), header=False)
            if core and not any(re.search(r"(?<!\w)" + re.escape(core) + r"(?!\w)", text, re.I) for text in positive):
                warnings.append(node)
    if warnings:
        result["missing_core_trigger_at"] = warnings
    return result


def fix_workflow_models(ctx):
    return _page("fix_models", timeout=90)


def download_missing_models(ctx, names=None):
    return _page("download_missing", {"names": [str(name) for name in names or []]}, timeout=120)


def download_model(ctx, type, url="", hash="", folder=None, name=""):
    if not (url or hash):
        raise ToolError("Give url (a Civitai, Hugging Face or GitHub link to the file or model version) or hash.")
    return _page("download_model", {"url": str(url), "hash": str(hash), "type": str(type),
                                    "folder": None if folder is None else str(folder), "name": str(name or "")}, timeout=90)


def downloads(ctx):
    """How the model downloads of this ComfyUI run are going (run_status(downloads=true))."""
    status, data = _local(ctx, "GET", "/anomalous/download/status")
    if status != 200:
        raise ToolError(f"Download status unavailable ({status}).")
    jobs = []
    for job in (data or {}).get("jobs", []):
        total = job.get("total") or 0
        jobs.append({"file": job.get("rel"), "type": job.get("type"), "state": job.get("state"), "error": job.get("error") or None,
                     "percent": round(job["received"] * 100 / total) if total else None, "size": total or None,
                     "checked": job.get("verified"), "for_model": job.get("value") or None})
    return {"downloads": jobs, "meaning": "state: queued, running, verifying, done (checked: its fingerprint matched), "
                                          "failed (error says why; starting it again continues it), cancelled."}


MAX_PROMPTS = 8
MAX_TRIES = 16  # prompts x batch in one call


def _submit(batch, base_only=False, hold=None):
    """Queues what the canvas holds `batch` times (its first pass alone with `base_only`; `hold`: the base the
    user picked, ai_bases.py): (receipt IDs, the page's answer); IDs are None when no valid receipt came."""
    try:
        answer = ask_page("run_workflow", {"batch": batch, **({"base_only": True} if base_only else {}),
                                           **({"hold": hold} if hold else {})}, required_capability="prompt_ids")
    except (PageUnavailable, PageRefused) as error:
        raise ToolError(str(error))
    page = answer if isinstance(answer, dict) else {}
    ids = page.get("prompt_ids")
    if (not isinstance(ids, list) or not ids or len(ids) > batch
            or any(not isinstance(pid, str) or not pid or len(pid) > 128 for pid in ids) or len(set(ids)) != len(ids)):
        return None, page
    return ids, page


def _refused(page):
    return (run_refusal.say(page.get("refusal")) or page.get("submission_error")
            or "No valid submission receipts. Check ComfyUI's queue before retrying; do not repeat automatically.")


def _base_words(answer, page, base_only, hold):
    """What run_workflow says of the base: the bases to pick from coming, or the picked one held (ai_bases.py)."""
    if base_only and page.get("base"):
        answer["base_only"] = page["base"]  # the run's step keeps it: its previews become the user's picks
        answer["note"] += (" Only the first pass runs, as previews: when it ends Anomalous shows the user these bases to "
                           "pick one; the picked one is kept and its seed held for your next run_workflow.")
    held = page.get("held") or {}
    if hold and held.get("kept"):
        answer["held"] = f"The rest grows from the base the user picked ({hold['kept']}); it is not drawn again."
    elif hold and held.get("held"):
        answer["held"] = f"The base the user picked: seed {hold['seed']} on node {hold['node']}, held for every try."
        if hold.get("show"):
            answer["base_check"] = {"show": hold["show"], "kept": hold["kept"]}  # compared when the run ends
    elif hold:
        answer["held"] = (f"The base the user picked was not held: {held.get('reason') or 'the page did not hold it'}; "
                          "this run draws its own base.")


def _sheet(ctx, sheet, batch, workflow, slots):
    """run_workflow(sheet=...): the job sheet the user's page runs one run after another (job_sheets.py)."""
    task = ctx.get("task")
    if ai_plans.due(task, ai_plans.PREVIEWS) or (ai_plans.due(task, ai_plans.PICK) and ai_bases.hold_of(task) is None):
        raise ToolError("Nothing was run: the plan's bases come first, for the user to pick one (their rule). "
                        "run_workflow() shows them; the sheet after.")
    if not isinstance(sheet, dict) or set(sheet) - {"rows", "count", "pause", "same_seeds"}:
        raise ToolError("sheet is {rows: [prompt or {prompt, negative, values, count}], count, pause, same_seeds}.")
    prompt = slots.pop("prompt", None)  # with a sheet: the prompt of each row that has none
    given = sheet.get("rows")
    if prompt and isinstance(given, list):
        given = [{"prompt": prompt, **row} if isinstance(row, dict) and row.get("prompt") is None else row for row in given]
    try:
        rows = job_sheets.rows_of(given, sheet.get("count", batch))
        pause = job_sheets.pause_of(sheet.get("pause", 0))
    except job_sheets.SheetError as error:
        raise ToolError(str(error))
    filled = mcp_fill.fill(ctx, workflow, **slots)
    try:
        started = ask_page("job_sheet", {"rows": rows, "pause": pause, "same_seeds": bool(sheet.get("same_seeds")), "task": task})
    except (PageUnavailable, PageRefused) as error:
        raise ToolError(str(error))
    answer = {**(started or {}), "note": "Anomalous runs the sheet on the user's ComfyUI page, one run after another; "
              "it shows there and as this step. It takes a while: tell the user and end your turn. run_status says "
              "where it stands, stop_run stops it."}
    if filled:
        answer["filled"] = filled
    return answer


def run_workflow(ctx, batch=1, wait_seconds=55, workflow=None, prompts=None, base_only=False, sheet=None, **slots):
    from .ai_run_tracking import checked_wait
    checked_wait(wait_seconds)  # Reject a wait that is no number before anything can be submitted.
    batch = max(1, min(8, int(batch)))
    if sheet is not None:
        if prompts is not None or base_only:
            raise ToolError("A sheet's prompts are its rows: give no prompts or base_only with it.")
        return _sheet(ctx, sheet, batch, workflow, slots)
    task = ctx.get("task")
    first_of_plan = not base_only and prompts is None and ai_plans.due(task, ai_plans.PREVIEWS)
    if first_of_plan:  # the user's rule: a plan of several steps shows its bases to pick from before it all runs
        base_only, batch = True, 3
    elif not base_only and ai_plans.due(task, ai_plans.PICK) and ai_bases.hold_of(task) is None:
        ai_plans.mark(task, ai_plans.PICK, False)  # said once: "go on without one" is the user's to say
        raise ToolError("Nothing was run: the user picks one of the plan's bases first (their rule). Anomalous shows them "
                        "on that run when it ends: wait with get_answers, then run_workflow. If they say to go on without "
                        "one, call run_workflow again.")
    if prompts is not None:  # several prompts, queued in order as one run, each with the call's other blanks
        if slots.get("prompt") or not isinstance(prompts, list) or not 1 <= len(prompts) <= MAX_PROMPTS                 or any(not isinstance(text, str) or not text.strip() for text in prompts):
            raise ToolError(f"prompts is a list of 1 to {MAX_PROMPTS} prompts, given instead of prompt.")
        if len(prompts) * batch > MAX_TRIES:
            raise ToolError(f"{len(prompts)} prompts x batch {batch} is over {MAX_TRIES} tries in one call.")
    ids, groups, filled, page, stopped = [], [], None, {}, None
    hold = None if base_only else ai_bases.hold_of(ctx.get("task"))
    if base_only:
        ai_bases.forget(ctx.get("task"))  # new bases: the earlier pick no longer holds
    for index, text in enumerate(prompts or [None]):
        try:
            done = mcp_fill.fill(ctx, workflow, **(slots if text is None else {**slots, "prompt": text}))
        except ToolError as error:
            if not ids:
                raise
            stopped = f"Prompt {index + 1} was not filled in: {error}"
            break
        filled = filled or done
        got, page = _submit(batch, base_only, hold)
        if got is None:
            if not ids:
                raise ToolError(_refused(page))
            stopped = f"Prompt {index + 1} was not queued: {_refused(page)}"
            break
        ids += got
        groups.append({"prompt": index + 1, "prompt_ids": got})
        if len(got) < batch:
            stopped = f"Only {len(got)} of {batch} tries of prompt {index + 1} were accepted. {run_refusal.say(page.get('refusal')) or ''}".strip()
            break
    requested = batch * len(prompts or [None])
    answer = {"prompt_ids": ids, "queued": len(ids), "requested": requested,
              "note": ("Follow these runs with run_status (wait_seconds up to 55)." if ai_gates.run_wait() == "wait" else
                       "If this answer does not say it is done, do as its next says." if ai_run_wake.applies(ctx.get("client")) else
                       "If this answer does not say it is done, the user tells you when it is: say it is running and end "
                       "your turn; run_status then brings its pictures.")
              + " Do not repeat the batch; accepted prompts are already queued."}
    _base_words(answer, page, base_only, hold)
    if base_only and ids:
        ai_plans.mark(task, ai_plans.PREVIEWS, False)
        ai_plans.mark(task, ai_plans.PICK, first_of_plan)
    elif ids:
        ai_plans.mark(task, ai_plans.PICK, False)
    if first_of_plan and ids:
        answer["plan_note"] = ("Ran the first pass alone, three bases: the user picks one before the whole plan runs (their "
                               "rule for plans). Show them to pick from as said here, then run_workflow again for the rest.")
    if prompts is not None:
        answer["by_prompt"] = groups  # which receipts are which prompt; the canvas keeps the last prompt
    if filled:
        answer["filled"] = filled
    # Some prompts may have been accepted before validation or a transport failure stopped the batch.
    if stopped:
        answer["submission_error"] = stopped
    return answer


def open_in_anomalous(ctx, model_id):
    folder_type, path_idx, base_dir, file_path = _resolve_model(model_id)
    return _page("open_model", {"type": folder_type, "path_idx": path_idx, "rel": _rel(base_dir, file_path)})


# ---------------------------------------------------------------- this server

def scan_models(ctx, what="new", model_ids=None):
    body = {"offline_only": False, "skip_rename": False, "virtual_rename": True, "physical_rename": False,
            "force_overwrite": False, "retry_unmatched": what == "retry_unmatched"}
    if what == "models":
        folders = {}
        for model_id in model_ids or []:
            folder_type, path_idx, base_dir, file_path = _resolve_model(model_id)
            subfolder, _, filename = _rel(base_dir, file_path).rpartition("/")
            folders.setdefault((folder_type, path_idx, "/" + subfolder), []).append(filename)
        if not folders:
            raise ToolError("what=models needs model_ids from search_models.")
        body["targets"] = [{"type": t, "path_idx": i, "subfolder": s, "files": files} for (t, i, s), files in folders.items()]
    elif what not in ("new", "retry_unmatched"):
        raise ToolError("what is new, retry_unmatched or models.")
    status, data = _local(ctx, "POST", "/anomalous/scan_all", body)
    if status == 409:
        raise ToolError("A scan is already running; call scan_report later to see it.")
    if status != 200 or (data or {}).get("status") != "ok":
        raise ToolError(f"The scan did not start: {(data or {}).get('message') or status}")
    return {"started": True, "note": "Scans run in the background and only read .safetensors files. "
                                     "Call scan_report in a minute or two for what it found."}


def _tts_characters(ctx):
    status, data = _local(ctx, "GET", "/anomalous_tts/characters")
    if status == 404:
        raise ToolError("Anomalous TTS is not installed, so there are no voices.")
    if status != 200 or not isinstance(data, dict):
        raise ToolError(f"Could not read the voices ({status}).")
    return data.get("characters") or []


def list_voices(ctx):
    return {"voices": [{"character": item.get("name"), "language": item.get("language") or "",
                        "emotions": sorted((item.get("emotions") or {}).keys()),
                        **({"problem": item.get("error") or item.get("settings_error")}
                           if item.get("error") or item.get("settings_error") else {})}
                       for item in _tts_characters(ctx)]}


def _output_prefix(character):
    """Where the audio page saves a character's lines (audio_script.js ttsOutputPrefix)."""
    parts = [re.sub(r'[<>:"\\|?*\x00-\x1f]', "_", part).strip() or "_" for part in str(character).split("/")]
    parts = ["_" if re.fullmatch(r"\.+", part) else part for part in parts]
    return f"audio/{'/'.join(parts)}/{parts[-1]}"


def speak(ctx, character, text, seed=None, language="auto"):
    names = {item.get("name") for item in _tts_characters(ctx)}
    if character not in names:
        raise ToolError(f"No voice called {character!r}; list_voices names them.")
    if not str(text).strip():
        raise ToolError("text is empty.")
    seed = int(seed) if seed is not None else int(time.time() * 1000) % 2**31
    prompt = {"1": {"class_type": "AnomalousTTS_CharacterSpeech",
                    "inputs": {"character": character, "text": str(text), "seed": seed, "language": language}},
              "2": {"class_type": "SaveAudio", "inputs": {"audio": ["1", 0], "filename_prefix": _output_prefix(character)}}}
    status, data = _local(ctx, "POST", "/prompt", {"prompt": prompt, "client_id": "anomalous-mcp"})
    prompt_id = (data or {}).get("prompt_id")
    if status != 200 or not prompt_id:
        errors = (data or {}).get("node_errors") or (data or {}).get("error") or status
        raise ToolError(f"ComfyUI refused the speech job: {json.dumps(errors, ensure_ascii=False)[:500]}")
    deadline = time.monotonic() + SPEAK_WAIT_SECONDS
    while time.monotonic() < deadline:
        time.sleep(HISTORY_POLL_SECONDS)
        _status, history = _local(ctx, "GET", f"/history/{prompt_id}")
        record = (history or {}).get(prompt_id) or {}
        state = record.get("status") or {}
        if state.get("status_str") == "error":
            messages = [m[1].get("exception_message") for m in state.get("messages") or [] if m and m[0] == "execution_error"]
            raise ToolError(f"Speech failed: {messages[0] if messages else 'see the ComfyUI console'}")
        if state.get("completed"):
            files = [f"{item.get('subfolder')}/{item.get('filename')}".replace("\\", "/").strip("/")
                     for output in (record.get("outputs") or {}).values() for item in output.get("audio") or []]
            return {"done": True, "seed": seed, "files": files,
                    "note": "Saved under ComfyUI's output folder; it shows in Anomalous's audio gallery."}
    return {"done": False, "prompt_id": prompt_id, "seed": seed,
            "note": "Still generating (ComfyUI may be busy with other jobs); search_audio will list it when done."}


# ---------------------------------------------------------------- registry

_NODE = {"type": "integer", "description": "A node id."}
_MODEL = {"type": "string", "description": "model_id from search_models."}
_PROMPT = {"type": "string", "description": "Your own? First get_toolbox(skill=\"prompt_pose\")."}


def _action(name, title, description, run, properties=None, required=(), destructive=False, open_world=False,
            read_only=False):
    return name, {"run": run, "context": True, "spec": {
        "name": name, "title": title, "description": description,
        "inputSchema": _schema(properties, required),
        "annotations": {"title": title, "readOnlyHint": read_only, "destructiveHint": destructive,
                        "idempotentHint": read_only, "openWorldHint": open_world},
    }}


ACTIONS = dict([
    _action("describe_canvas", "Read the canvas",
            "Node IDs, types, settings, prompt roles and wiring. get_situation "
            "gives a shorter overview; check_workflow_models(brief=true) checks files and wiring.",
            describe_canvas, read_only=True),
    _action("set_prompt", "Write a prompt",
            'Edit one box: set_prompt(find="old",prompt="new"). Use prompt="" to delete. Omit find to replace all; mode=append adds.',
            set_prompt, {"prompt": _PROMPT, "role": {"type": "string", "enum": ["positive", "negative"], "default": "positive"},
                         "node_id": _NODE, "find": {"type": "string"}, "mode": {"type": "string", "enum": ["replace", "append"], "default": "replace"},
                         "rewrite": {"type": "string", "description": "How the user's local helper changes prompt first."}},
            ["prompt"], destructive=True),
    _action("set_model", "Swap a node's model",
            "Replace a loader’s model (checkpoint, LoRA, VAE…) by model_id. base_model_note flags a LoRA/base "
            "mismatch.",
            set_model, {"node_id": _NODE, "model_id": _MODEL}, ["node_id", "model_id"], destructive=True),
    _action("add_lora", "Add a LoRA",
            "Insert in MODEL/CLIP chain. Returns trigger presence, notes and example weight. fill_trigger adds one unambiguous core tag.",
            add_lora, {"model_id": _MODEL, "after_node_id": _NODE, "fill_trigger": {"type": "boolean"},
                       "strength_model": {"type": "number", "default": 1.0}, "strength_clip": {"type": "number", "default": 1.0}},
            ["model_id"]),
    _action("place_combo", "Place a combo",
            "Place a list_combos name as a new wired group: model, LoRAs and prompts, or its saved nodes and "
            "links. Existing nodes stay intact; connect external ports yourself.",
            place_combo, {"name": {"type": "string", "description": "Combo name from list_combos."}}, ["name"]),
    _action("check_workflow_models", "Check model files and wiring",
            "brief=true: missing models, unwired inputs, fitting outputs and missing core LoRA tags (advisory). "
            "Omit for all model states. Hash matches are certain; confirm candidates.",
            check_workflow_models, {"brief": {"type": "boolean", "default": False}}, read_only=True),
    _action("fix_workflow_models", "Fix missing models",
            "Puts back every missing model found by hash; likely ones are left to the user. One Ctrl+Z step.",
            fix_workflow_models, destructive=True),
    _action("download_missing_models", "Download missing models",
            "Download missing workflow files only from a fingerprint-matched Civitai source or embedded file "
            "link, never a filename guess. Use the user's download folders, verify fingerprints and fill nodes on "
            "completion. names limits files; track with run_status(downloads=true).",
            download_missing_models, {"names": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_LIMIT,
                                                "description": "Only these model file names (default: all missing)."}},
            open_world=True),
    _action("download_model", "Download a model",
            "Download into type (e.g. checkpoints, loras, vae). Give a Civitai version URL/hash or a Hugging "
            "Face/GitHub file URL. folder defaults to the user's download settings, name to the site's filename. "
            "Never overwrites.",
            download_model, {"type": {"type": "string"}, "url": {"type": "string"}, "hash": {"type": "string"},
                             "folder": {"type": "string"}, "name": {"type": "string"}}, ["type"], open_world=True),
    _action("run_workflow", "Run the workflow, or a job sheet",
            "Queues the workflow (uses the GPU). workflow (a saved one) opens once in the task's "
            "tab; prompt, negative, seed (every sampler), width/height (the start latent), image (its LoadImage) and "
            "values (any setting by name: {\"steps\": 30}; {\"12\": {\"denoise\": 0.5}} for one node) fill it "
            "in, else the open canvas. Then run_status, never the output folder. Many prompts or settings, or a rest "
            "between pictures: one call with sheet, Anomalous runs it one by one.",
            run_workflow, {"batch": {"type": "integer", "minimum": 1, "maximum": 8, "default": 1,
                                     "description": "Tries, each its own seed."},
                           "wait_seconds": {"type": "number", "minimum": 0, "maximum": 55, "default": 55,
                                            "description": "This call's wait for the run; a rest between pictures is sheet.pause."},
                           "workflow": {"type": "string", "description": "A name or plan from list_workflows."},
                           "prompt": _PROMPT, "negative": {"type": "string"},
                           "prompts": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_PROMPTS,
                                       "description": "Instead of prompt: several, queued in order as one run."},
                           "seed": {"type": "integer", "minimum": 0},
                           "width": {"type": "integer", "minimum": 16, "maximum": 16384},
                           "height": {"type": "integer", "minimum": 16, "maximum": 16384},
                           "image": {"type": "string", "description": "subfolder/name.png, output or input folder."},
                           "image_node": {"type": "integer", "description": "Which LoadImage, of several."},
                           "values": {"type": "object", "description": "Other settings by name, any node's."},
                           "base_only": {"type": "boolean", "description": "First pass only: previews to pick a base from."},
                           "sheet": {"type": "object", "description": (
                               "Many runs, run one after another by Anomalous: {rows: [prompt or {prompt, negative, "
                               "values, count}], count: runs of each row (default batch), pause: seconds between "
                               "pictures, same_seeds}. prompt: a row's when it has none.")}}),
    _action("open_in_anomalous", "Show a model",
            "Opens Anomalous Model Browser on this model's page, so the user sees its cover and details.",
            open_in_anomalous, {"model_id": _MODEL}, ["model_id"]),
    _action("scan_models", "Scan models",
            "Starts a scan that fetches covers, trigger words and base models from Civitai (by file hash) for "
            "models not scanned yet (new), looks unmatched ones up again (retry_unmatched), or scans model_ids.",
            scan_models, {"what": {"type": "string", "enum": ["new", "retry_unmatched", "models"], "default": "new"},
                          "model_ids": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_LIMIT}},
            open_world=True),
    _action("list_voices", "Voices",
            "The Anomalous TTS characters (GPT-SoVITS voices) with their language and emotions.", list_voices,
            read_only=True),
    _action("speak", "Speak a line",
            "Has an Anomalous TTS character read text and saves the audio. Emotion tags like {happy} switch "
            "emotion mid-text; waits up to two minutes.",
            speak, {"character": {"type": "string", "description": "From list_voices."}, "text": {"type": "string"},
                    "seed": {"type": "integer"}, "language": {"type": "string", "default": "auto"}},
            ["character", "text"]),
])
