"""Bringing an AI back when its run ends (the Gates' "runs" on "wake", ai_gates.run_wait). Nothing here can wake an AI
whose turn is over, but its own app can: it keeps a command running in the background and calls the AI again when the
command ends. So the answers about a run still going carry such a command (`command`), which waits on GET
/anomalous/ai_run_wait: answered only once the run is over, with one line saying what to do next. While it waits, or a
call of the AI's does, the run's step is "listening"; the run over, it is "woken" (`ended`), and an AI that does not come
within GRACE_SECONDS leaves the user the line to paste, as "call" does (`call_ai`). An app that cannot run commands is
told to end its turn as with "call" (`applies`). What the AI then spends is why the user turns this on themselves."""

import asyncio
import os
import re
import threading
import time

from aiohttp import web

from . import ai_callers, ai_gates, ai_tasks
from .mcp_tools import retext

ROUTE = "/anomalous/ai_run_wait"
POLL_SECONDS = 2.0
GRACE_SECONDS = 90  # from the command's end to the AI's first call: its app starts a turn, the model reads
GOING = ("running", "asking", "allowed")
_address = {"scheme": "http", "host": "127.0.0.1", "port": 8188}

START = ("start wait_command in the background with your own shell tool (Claude Code: Bash with run_in_background), say it "
         "is running and end your turn; the command ends when the run does and your app brings you back: call run_status "
         "then. If your app does not bring you back (Codex), keep your turn and wait on that command with the longest poll "
         "your tool has")
SHORT = "leave wait_command running in the background of your own shell tool (it ends when the run does) and end your turn"
LISTENING = "the command you left in the background ends when the run does: say it is running and end your turn"


def seen(request):
    """An AI app just reached this server (mcp_server.api_mcp, this computer only): its command gets there the same way."""
    url = request.url
    if url.host and re.fullmatch(r"[\w.:-]+", url.host):
        _address.update(scheme=request.scheme, host=url.host, port=url.port)


def applies(client):
    """Whether AI app `client` is to leave a command waiting: the user chose it, and the app runs commands."""
    return ai_gates.run_wait() == "wake" and ai_callers.reads_disk(client)


def command(step_id):
    """The line for the AI's shell that ends when run `step_id` does. curl.exe: in PowerShell plain curl is another
    command. Never through a proxy, which the user's environment may name."""
    host = _address["host"]
    inside = f"[{host}]" if ":" in host else host
    curl = "curl.exe" if os.name == "nt" else "curl"
    own = " -k" if _address["scheme"] == "https" else ""  # this computer's own certificate
    return f'{curl} -sSg{own} --noproxy {host} "{_address["scheme"]}://{inside}:{_address["port"]}{ROUTE}?step={step_id}"'


def tell_sheet(result, client, step_id):
    """A job sheet's receipt: the command that ends with the whole sheet (a run's answers carry their own)."""
    if applies(client):
        retext(result, {**result["structuredContent"], "wait_command": command(step_id), "next": f"{START}."})


def words(run, short=False):
    """What the AI does while `run` (a run step) goes, for an app that `applies`; `short`: in a sentence."""
    return LISTENING if run.get("listening") else SHORT if short else START


def _find(step_id):
    """(task, step) of run `step_id`, or (None, None). Under ai_tasks._lock."""
    return next(((task, step) for task in ai_tasks._load().values() for step in task.get("steps") or []
                 if step.get("id") == step_id and step.get("tool") == "run_workflow"), (None, None))


def ended(task_id, step):
    """Run `step` just ended (under ai_tasks._lock, before it is saved): how its AI comes to know of it."""
    listening = step.pop("listening", 0)
    if step["state"] not in ("done", "error") or step.get("told"):
        return
    if listening:
        step["woken"] = time.time()
        timer = threading.Timer(GRACE_SECONDS, _unanswered, (task_id, step["id"]))
        timer.daemon = True
        timer.start()
    elif ai_gates.run_wait() != "wait":
        step["call_ai"] = True  # the user tells the AI


def _unanswered(task_id, step_id):
    """The command ended and nobody came: the user is to tell the AI after all."""
    with ai_tasks._lock:
        task = ai_tasks._load().get(task_id)
        runs = [step for step in (task or {}).get("steps", []) if step.get("tool") == "run_workflow"]
        if not runs or runs[-1]["id"] != step_id or runs[-1].get("told"):
            return
        runs[-1].pop("woken", None)
        runs[-1]["call_ai"] = True
        ai_tasks._save(task)
        state = runs[-1]["state"]
    ai_tasks._notify(task_id, {"ran": state})


def listen(step_id, change):
    """One more or one fewer waiting on run `step_id`: a command, or a call of the AI's (ai_task_runs.status)."""
    with ai_tasks._lock:
        task, step = _find(step_id)
        if step is None:
            return
        count = max(0, step.get("listening", 0) + change)
        if count:
            step["listening"] = count
        else:
            step.pop("listening", None)
    ai_tasks._notify(task["id"])


def _line(step_id):
    """The one line the command prints (plain ASCII, for any console), or None while the run goes."""
    with ai_tasks._lock:
        task, step = _find(step_id)
        if step is None:
            return "Anomalous has no such run any more: call get_situation."
        if step.get("state") in GOING:
            return None
        if step.get("told"):
            return "You have this run's result already: nothing more to do for it."
        if step.get("state") == "cancelled":
            return ("The user stopped this run: say so in a line and end your turn." if step.get("stop") == "user"
                    else "This run was stopped: nothing more comes of it.")
        what = "The run is done" if step.get("state") == "done" else "The run did not finish"
        return f'{what}. Call run_status with task="{task["id"]}" now: it has what came of it.'


async def api_wait(request):
    """GET /anomalous/ai_run_wait?step=ID - answers when that run of an AI's is over, with a line for the AI."""
    step_id = request.query.get("step", "")
    await asyncio.to_thread(listen, step_id, 1)
    try:
        line = await asyncio.to_thread(_line, step_id)
        while line is None and request.transport is not None:  # the app ended its command: nobody to answer
            await asyncio.sleep(POLL_SECONDS)
            line = await asyncio.to_thread(_line, step_id)
    finally:
        await asyncio.to_thread(listen, step_id, -1)
    return web.Response(text=f"{line}\n")
