"""The getting-started checklist (起步清单): the one guide for someone new, on Home, on the co-pilot's start and
over its own task (web/modules/ui_first_steps.js). A list is data (STEPS: a step's id and what its fact is read
from), and a step is ticked by what really happened, never by hand: the card was read, a scan ran, a workflow was
opened, the experience cards for the models here are in, a picture was made. So it does not matter who did it, the
user button by button or an AI, or in which order, and someone who drew pictures before AMB finds most of it done.

An AI does it through the tools it has: the user's press makes an ordinary task and names it here (`task`);
begin_task and get_situation then carry the step that is next and how to do it (for_ai), nothing for other tasks.
All ticked, the list is over (`ended`) and shows no more; "again" starts it anew, counting only what happens from
then on (`since`). Kept in user/anomalous/first_steps.json, made as ComfyUI starts (begin): someone who used AMB
before it had this list never sees it unasked.
"""

import asyncio
import os
import threading
import time

import folder_paths
from aiohttp import web

from . import activity_log, ai_callers, ai_run_watch, ai_starters, ai_tasks, example_workflows, scan_summary, skill_card_edit, skill_pack_install, skill_packs
from .path_utils import atomic_write_json
from .scan_report import last_scan_path

try:
    from ..model_identity import read_json
except ImportError:  # loaded outside the package (tests)
    from model_identity import read_json

PICTURES = (".png", ".jpg", ".jpeg", ".webp")
RECENT_RUNS = 20  # of ComfyUI's history, looked through for a picture made since the list began
OPENS = ("open_workflow", "run_workflow", "new_workflow", "add_nodes")  # an AI's calls that put a workflow on the canvas
RULE = ("This task is the user's getting-started checklist in Anomalous. Do `now`, then call get_situation for the next step; "
        "Anomalous ticks each by itself. Do not ask before a step unless it says to (ask_user). After each, one short, plain "
        "sentence to the user with report.")
OVER = "Every step of the checklist is done: report(done=true) with one or two plain sentences and the picture."
_lock = threading.Lock()


# What is kept ----------------------------------------------------------------------------------------

def _path():
    return os.path.join(os.path.dirname(activity_log.log_path()), "first_steps.json")


def _fresh(since=0, ended=None):
    return {"since": since, "done": {}, "ended": ended, "hidden": False, "task": ""}


def _state():
    return {**_fresh(), **(read_json(_path()) or {})}


def begin():
    """As ComfyUI starts: the list for someone new; over from the first for someone who scanned with AMB before."""
    if not os.path.isfile(_path()):
        atomic_write_json(_path(), _fresh(ended=time.time() if os.path.isfile(last_scan_path()) else None))


# What is so ------------------------------------------------------------------------------------------

def _machine(_state):
    memory = ai_run_watch.vram()
    name = ""
    if memory:
        import torch

        name = torch.cuda.get_device_name() if torch.cuda.is_available() else ""
    return {"done": True, "gpu": name, "vram_gb": round(memory["total_mb"] / 1024) if memory else 0}


def _models(state):
    """The models AMB knows, from the scan page's summary, worked out anew when a scan ended after it."""
    last = read_json(last_scan_path()) or {}
    kept = scan_summary._kept()
    summary = kept["summary"] if kept and kept["at"] >= last.get("finished", 0) else scan_summary._work_out()
    known = summary["matched"] + summary["unmatched"]  # each has its information beside it already
    scanned = last.get("kind") != "one" and last.get("finished", 0) > state["since"] or not state["since"] and known > 0 and not summary["new"]
    counts = last.get("counts") or {}
    return {"done": scanned, "total": summary["total"], "known": summary["matched"],
            "covers": counts.get("covers", 0), "covers_missed": counts.get("covers_missed", 0)}


def _ready():
    """The first of AMB's example workflows this ComfyUI can run as it is, or None."""
    return next((item for item in example_workflows.listing() if not item["lacks"]), None)


def _task(state):
    """The task an AI does the list in, or None: none yet, or the user removed it."""
    return ai_tasks.get_task(state["task"]) if state["task"] else None


def _opened(state):
    """Whether the AI on the list's task put a workflow on the canvas."""
    steps = (_task(state) or {}).get("steps") or []
    return any(step.get("tool") in OPENS and step.get("ok") and step.get("state") != "running" for step in steps)


def _workflow(state):
    ready = _ready()
    return {"done": _opened(state), "bases": ai_starters.base_models(),
            "ready": {key: ready[key] for key in ("id", "title", "version")} if ready else None}


def _lacking_cards():
    """AMB's experience cards for a model family that is here, and not there yet."""
    from .mcp_routes import main_models

    offers = [offer for offer in skill_pack_install.offers() if offer["kind"] == "card"]
    if not offers:
        return []
    bases = {model["base"] for model in main_models() if model["base"]}
    made_for = {offer["name"]: skill_packs._card(os.path.join(skill_card_edit.CARDS, offer["name"][len(skill_packs.CARD):] + ".md"), "")["models"]
                for offer in offers}
    return [offer for offer in offers if made_for[offer["name"]] and any(skill_packs.suits(made_for[offer["name"]], base) for base in bases)]


def _cards(_state):
    lacking = _lacking_cards()
    return {"done": not lacking, "cards": [card["title"] for card in lacking]}


def _drawn_before():
    """Whether ComfyUI's output folder holds a picture; stops at the first."""
    return any(name.lower().endswith(PICTURES) for _root, _dirs, names in os.walk(folder_paths.get_output_directory()) for name in names)


def _drawn_since(since):
    """Whether one of ComfyUI's latest runs made a picture after `since`."""
    try:
        from server import PromptServer

        runs = PromptServer.instance.prompt_queue.get_history(max_items=RECENT_RUNS)
    except (ImportError, AttributeError):  # no ComfyUI around it (tests)
        return False
    for run in runs.values():
        ended = max((message[1].get("timestamp", 0) for message in (run.get("status") or {}).get("messages") or [] if len(message) > 1), default=0) / 1000
        if ended > since and any(output.get("images") for output in (run.get("outputs") or {}).values()):
            return True
    return False


def _picture(state):
    return {"done": _drawn_since(state["since"]) or (not state["since"] and _drawn_before())}


# In order. `do`: what an AI is told, from the step's own facts; None: AMB does it itself when an AI gets there.
STEPS = (
    {"id": "machine", "look": _machine, "do": None},
    {"id": "models", "look": _models, "do": lambda facts: (
        "scan_models(what=\"new\"), then scan_report after a minute, again until it ended: names, covers and trigger words from Civitai; "
        "files are only read. If Civitai cannot be reached say so in a report and go on." if facts["total"] else
        "No model file is here yet. ask_user: they have some elsewhere (the + Import models button on Anomalous's Home takes them), or one is to be "
        "downloaded (download_model takes a Civitai link; name one that suits this card's memory).")},
    {"id": "workflow", "look": _workflow, "do": lambda facts: (
        f"open_workflow(workflow=\"{example_workflows.EXAMPLES[facts['ready']['id']]['name']}\"): it can run here as it is." if facts["ready"] else
        "list_workflows(search=\"official:\") lists ComfyUI's own templates that can run here: open_workflow the simplest text-to-picture one. "
        "With none, open one that suits this card's memory, check_workflow_models(brief=true), and ask_user before download_missing_models.")},
    {"id": "cards", "look": _cards, "do": None},
    {"id": "picture", "look": _picture, "do": lambda _facts: (
        "set_prompt with something simple and pleasant in the way the model reads best, then run_workflow once, one picture at the "
        "workflow's own size. If it fails, fix what the error names and run again. Then report the picture.")},
)


def look():
    """The list as it stands: {shown, ended, came (an AI app called AMB before), task: {id, taken} | null,
    steps: [{id, done, …its facts}]}, new ticks kept. One that is over or put away reads nothing. A step with nothing to do from the first (no card for the models here) is left out."""
    with _lock:
        state = _state()
        task = _task(state)
        about = {"ended": state["ended"], "task": {"id": task["id"], "taken": bool(task.get("client"))} if task and not task.get("ended") else None,
                 "came": bool(ai_callers.latest()) or any(item["client"] for item in ai_tasks.list_tasks(50))}
        if state["ended"] or state["hidden"] and not about["task"]:
            return {**about, "shown": False, "steps": []}
        steps = [{"id": step["id"], **step["look"](state)} for step in STEPS]
        by_id = {step["id"]: step for step in steps}
        by_id["workflow"]["done"] |= by_id["picture"]["done"]  # what drew it runs here
        now, done = time.time(), dict(state["done"])
        for step in steps:
            step["done"] = step["done"] or step["id"] in done
            if step["done"] and step["id"] not in done and step["id"] != "cards":
                done[step["id"]] = now
        if by_id["cards"]["done"] and "cards" not in done:
            steps.remove(by_id["cards"])
        over = all(step["done"] for step in steps)
        if done != state["done"] or over:
            atomic_write_json(_path(), {**state, "done": done, "ended": now if over else None})
        return {**about, "ended": now if over else None, "shown": not state["hidden"], "steps": steps}


def _change(tick="", **changes):
    with _lock:
        state = _state()
        atomic_write_json(_path(), {**state, **({"done": {**state["done"], tick: time.time()}} if tick else {}), **changes})


def add_cards():
    """Puts AMB's cards for the models here in the user's folder (skill_pack_install.py); in the sandbox they stay out."""
    try:
        for card in _lacking_cards():
            skill_pack_install.add(card["name"])
    except skill_pack_install.InstallError as error:
        print(f"[Anomalous Browser] Experience cards not added: {error}")
    _change(tick="cards")


# For the AI on the list's task -----------------------------------------------------------------------

def for_ai(task_id):
    """What begin_task and get_situation carry for the list's own task: {rule, done, now, after}; None for any other."""
    if not task_id or _state()["task"] != task_id:
        return None
    steps = look()["steps"]
    if any(step["id"] == "cards" and not step["done"] for step in steps):
        add_cards()
        steps = look()["steps"]
    left = [step for step in steps if not step["done"]]
    if not left:
        return {"now": OVER}
    how = {step["id"]: step["do"] for step in STEPS}
    machine = next(({key: step[key] for key in ("gpu", "vram_gb")} for step in steps if step["id"] == "machine"), {})
    return {"rule": RULE, "computer": machine, "done": [step["id"] for step in steps if step["done"]],
            "now": f"{left[0]['id']}: {how[left[0]['id']](left[0])}", "after": [step["id"] for step in left[1:]]}


# The page --------------------------------------------------------------------------------------------

def change(do, value=""):
    """What the page asks: 'opened' (a workflow is on the canvas), 'cards', 'task' (`value`: the task an AI does the list in),
    'hide', or 'show' (put away: back as it was; over: anew)."""
    if do == "opened":
        _change(tick="workflow")
    elif do == "cards":
        add_cards()
    elif do == "task":
        _change(task=str(value or "")[:80])
    elif do == "hide":
        _change(hidden=True)
    elif do == "show":
        _change(**(_fresh(since=time.time()) if _state()["ended"] else {"hidden": False}))
    else:
        return False
    return True


async def api_first_steps(request):
    """GET /anomalous/first_steps: look(). POST {do, value?}: change(), then the list as it is now."""
    if request.method == "POST":
        try:
            body = await request.json()
        except (ValueError, UnicodeDecodeError):
            body = None
        if not isinstance(body, dict) or not await asyncio.to_thread(change, body.get("do"), body.get("value")):
            return web.json_response({"error": "bad_request"}, status=400)
    return web.json_response(await asyncio.to_thread(look))


def register_routes(app):
    try:
        begin()
    except OSError as error:
        print(f"[Anomalous Browser] The getting-started list could not be kept: {error}")
    app.router.add_get("/anomalous/first_steps", api_first_steps)
    app.router.add_post("/anomalous/first_steps", api_first_steps)
