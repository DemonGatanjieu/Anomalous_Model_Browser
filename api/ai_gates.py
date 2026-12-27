"""Gates: what the user lets AI apps do through Anomalous's MCP endpoint without asking first.

Each acting tool has a gate in action_catalog.py (canvas, gpu, download, network, files) and each gate
a policy the user sets on the AI workbench: "auto" (go ahead), "ask" (wait for the user's OK)
or "never". mcp_server.py asks check() before running a tool. With "ask" the tool's step waits
in state "asking", showing what it would do, for up to WAIT_SECONDS: the user's Allow lets the
call go on, No answers the AI with the user's reason. When the user has not answered by then,
the AI is told to wait (get_answers) and call the same tool again; the user's later answer
reaches it as a message (ai_panels._collect), and an allowed call made again with the same
arguments goes ahead without asking twice. Policies are kept in the ComfyUI user folder
(anomalous/ai_gates.json); changing one is a write (local_guard.py keeps it to this computer).
The same window sets (anomalous/ai_tools.json) how an AI waits for a run (run_wait): "call", it
ends its turn and the user tells it when the run is done (the AI workbench gives them a line to
paste), "wake", its own app brings it back then (ai_run_wake.py), or "wait", it waits with
run_status; how long in all an AI waits for the user's answer to its question (answer_wait, ai_answer_wait.py), and what happens
when that time runs out (no_answer): "stop", the AI ends its turn and waits for the user, or
"recommended", a choice the AI marked a recommended option for takes it (never a gate's question);
which custom nodes the AI may add itself (node_rule): any, or only those of the ready-made ways;
a new route (route_rule): an AI placing nodes by itself rather than through a way, card or route
builds something nobody tried. "allow" goes on with one reminder in the task that a stronger model
suits that better; "ask" waits for the user's OK, once a task. A halt the user called on the task
(ai_run_control.halt) comes before every gate: the first acting call after it does nothing and
carries the halt to the AI. Three safety levels (LEVELS:
"careful", "balanced", "free") set those gates, rules, plan_auto and no_answer together.
"""

import json
import os
import threading
import time
import uuid

from . import action_catalog, ai_plans, ai_tasks
from .path_utils import atomic_write_json

POLICIES = ("auto", "ask", "never")
RUN_WAITS = ("call", "wake", "wait")
NODE_RULES = ("any", "ways")
ROUTE_RULES = ("allow", "ask")
NEW_ROUTE_NOTE = ("AI 在自己搭一条新路线：现成的卡、做法里没有，还没验证过。跑完看看效果，好的话存成卡，以后日常用；也可以让它用最接近的现成路线。 / "
                  "The AI is building a new route of its own: no card or way has it, so it is untried. See how the run turns out; "
                  "if you like it, save it as a card for daily use. Or have it use the nearest route there is.")
ANSWER_WAITS = (60, 180, 600)  # seconds; the first call waits 30-55 s, get_answers the rest
NO_ANSWERS = ("stop", "recommended")
DEFAULTS = {"canvas": "auto", "gpu": "auto", "download": "ask", "network": "auto", "files": "ask"}
LEVELS = {
    "careful": {
        "policies": {"canvas": "ask", "gpu": "ask", "download": "ask", "network": "ask", "files": "ask"},
        "nodes": "ways",
        "routes": "ask",
        "plan_auto": False,
        "no_answer": "stop",
    },
    "balanced": {
        "policies": dict(DEFAULTS),
        "nodes": "any",
        "routes": "allow",
        "plan_auto": False,
        "no_answer": "stop",
    },
    "free": {
        "policies": {"canvas": "auto", "gpu": "auto", "download": "auto", "network": "auto", "files": "ask"},
        "nodes": "any",
        "routes": "allow",
        "plan_auto": True,
        "no_answer": "recommended",
    },
}
WAIT_SECONDS = 50  # below the minute many AI apps give a tool call
ALLOWED_SECONDS = 30 * 60  # an Allow the AI did not wait for holds this long for the same call
MAX_ARGS = 8
QUIET_ARGS = ("task", "wait_seconds")  # a call's own plumbing: never a line on the card the user answers

_decided = threading.Condition(ai_tasks._lock)


def _path():
    return os.path.join(os.path.dirname(ai_tasks.tasks_dir()), "ai_gates.json")


def policies():
    try:
        with open(_path(), encoding="utf-8") as source:
            stored = json.load(source)
    except (OSError, ValueError):
        stored = {}
    stored = stored if isinstance(stored, dict) else {}
    return {gate: stored.get(gate) if stored.get(gate) in POLICIES else default for gate, default in DEFAULTS.items()}


def set_policy(gate, policy):
    if gate not in DEFAULTS or policy not in POLICIES:
        raise ValueError("Unknown gate or policy")
    with _decided:
        current = policies()
        current[gate] = policy
        atomic_write_json(_path(), current)
    return current


def _tools_path():
    return os.path.join(os.path.dirname(ai_tasks.tasks_dir()), "ai_tools.json")


def _tool_settings():
    try:
        with open(_tools_path(), encoding="utf-8") as source:
            stored = json.load(source)
    except (OSError, ValueError):
        stored = {}
    return stored if isinstance(stored, dict) else {}


def _set_tool_setting(key, value):
    with _decided:
        atomic_write_json(_tools_path(), {**_tool_settings(), key: value})
    return value


def run_wait():
    """How an AI waits for its run: "call" (the user tells it when it is done), "wake" (its app does) or "wait" (run_status)."""
    chosen = _tool_settings().get("runs")
    return chosen if chosen in RUN_WAITS else "call"


def set_run_wait(mode):
    if mode not in RUN_WAITS:
        raise ValueError("runs is call, wake or wait")
    return _set_tool_setting("runs", mode)


def node_rule():
    """Which custom nodes an AI adds itself: "any", or "ways": only those the ready-made ways build
    (reference_blocks.node_types) and those the user picked for the task (mcp_canvas_edit._allowed)."""
    chosen = _tool_settings().get("nodes")
    return chosen if chosen in NODE_RULES else "any"


def set_node_rule(mode):
    if mode not in NODE_RULES:
        raise ValueError("nodes is any or ways")
    return _set_tool_setting("nodes", mode)


def route_rule():
    """An AI placing nodes by itself: "allow" (with a reminder) or "ask" (the user's OK, once a task)."""
    chosen = _tool_settings().get("routes")
    return chosen if chosen in ROUTE_RULES else "allow"


def set_route_rule(mode):
    if mode not in ROUTE_RULES:
        raise ValueError("routes is allow or ask")
    return _set_tool_setting("routes", mode)


def _new_route(tool, arguments):
    """Whether this call places nodes the AI chose itself: not a way, a card or a route."""
    return tool == "add_node" or (tool in ("add_nodes", "new_workflow") and bool((arguments or {}).get("nodes")))


def _route_gate(tool, arguments, step_ref, now):
    """True when this call must wait for the user's OK on a new route; else the task's one reminder is left there."""
    if not _new_route(tool, arguments):
        return False
    with _decided:
        task, _step_now = _step(step_ref)
        steps = (task or {}).get("steps") or []
        if route_rule() == "ask":
            return not any((step.get("gate") or {}).get("gate") == "route" and (step.get("gate") or {}).get("decision") == "allow" for step in steps)
        if task and not any(step.get("tool") == "new_route" for step in steps):
            ai_tasks._add_step(task, {"id": uuid.uuid4().hex[:10], "at": now, "ms": 0, "tool": "new_route", "kind": "note", "ok": True,
                                      "state": "done", "summary": "new_route", "text": NEW_ROUTE_NOTE, "results": []})
            ai_tasks._save(task)
    return False


def answer_wait():
    """How long in all an AI waits for the user's answer, in seconds (one of ANSWER_WAITS)."""
    chosen = _tool_settings().get("answer_wait")
    return chosen if chosen in ANSWER_WAITS else 180


def set_answer_wait(seconds):
    if seconds not in ANSWER_WAITS or isinstance(seconds, bool):
        raise ValueError("answer_wait is 60, 180 or 600")
    return _set_tool_setting("answer_wait", seconds)


def no_answer():
    """When the user's time runs out unanswered: "stop" (the AI waits for them) or "recommended"."""
    chosen = _tool_settings().get("no_answer")
    return chosen if chosen in NO_ANSWERS else "stop"


def set_no_answer(mode):
    if mode not in NO_ANSWERS:
        raise ValueError("no_answer is stop or recommended")
    return _set_tool_setting("no_answer", mode)


def level():
    """Which safety level the current settings match (careful / balanced / free), or "custom"."""
    with _decided:
        current = {
            "policies": policies(),
            "nodes": node_rule(),
            "routes": route_rule(),
            "plan_auto": ai_plans.auto(),
            "no_answer": no_answer(),
        }
    for name, spec in LEVELS.items():
        if current == spec:
            return name
    return "custom"


def set_level(name):
    """Apply all settings of safety level `name`, leaving unrelated settings alone."""
    if not isinstance(name, str) or name not in LEVELS:
        raise ValueError("level is careful, balanced or free")
    spec = LEVELS[name]
    with _decided:
        atomic_write_json(_path(), dict(spec["policies"]))
        atomic_write_json(_tools_path(), {
            **_tool_settings(),
            "nodes": spec["nodes"],
            "routes": spec["routes"],
            "no_answer": spec["no_answer"],
        })
        ai_plans.set_auto(spec["plan_auto"])
    return name


def describe(tool, arguments):
    """What a call would do, as [{label, value}] for the card the user answers; how long the call itself
    waits (wait_seconds) is the AI's business, not part of what it would do, so it is left out."""
    out = []
    for key, value in [(key, value) for key, value in (arguments or {}).items() if key not in QUIET_ARGS][:MAX_ARGS]:
        if key == "model_id":  # its name, and the folder it is in
            value = " · ".join(filter(None, (ai_tasks._model_result(value).get("name") or value, str(value).split(":")[0])))
        out.append({"label": key, "value": ai_tasks._short(value, 400)})
    return out


def _signature(tool, arguments):
    return json.dumps([tool, {k: v for k, v in (arguments or {}).items() if k != "task"}], sort_keys=True, ensure_ascii=False)


def _blocked(text):
    return {"content": [{"type": "text", "text": text}], "isError": True}


def _step(step_ref):
    task = ai_tasks._load().get(step_ref[0]) if step_ref else None
    step = next((item for item in (task or {}).get("steps", []) if item.get("id") == step_ref[1]), None) if task else None
    return task, step


def _halt(step_ref):
    """The words of a halt (or pause) on the call's task its AI has not got yet (ai_run_control.halt), now given; else None."""
    with _decided:
        task, _ = _step(step_ref)
        halt = next((item for item in (task or {}).get("steps", []) if item.get("tool") == "user_halt" and not item.get("delivered")), None)
        if not halt:
            return None
        halt.update(delivered=True, delivered_at=time.time())
        ai_tasks._save(task)
    return f"{'你暂停了任务' if halt.get('pause') else '你叫停了任务'} / {halt['text']}"


def check(tool, arguments, step_ref, now=None):
    """None when the call may go ahead; else the result to give the AI instead of running it."""
    step_tool, what = action_catalog.for_call(tool, arguments or {})
    gate = what.gate
    halt = _halt(step_ref) if gate else None
    if halt:
        return _blocked(f"{halt} This call did nothing.")
    if gate and set(arguments or {}) & set(action_catalog.ALSO_CANVAS.get(tool, ())):
        strict = {"auto": 0, "ask": 1, "never": 2}
        gate = max((gate, "canvas"), key=lambda name: strict.get(policies().get(name, "auto"), 0))
    policy = policies().get(gate, "auto") if gate else "auto"
    now = time.time() if now is None else now
    if step_tool == "pose_save" and policy != "never":
        return None  # save_copy always asks with the actual preview, even under auto
    if policy == "auto" and _route_gate(tool, arguments, step_ref, now):
        policy, gate = "ask", "route"
    if policy == "auto":
        return None
    if policy == "never":
        return _blocked(f"The user does not let AI apps do this ({gate}) through Anomalous; tell them what you "
                        "wanted to do instead, or ask them to change it in the AI workbench (Gates).")
    signature = _signature(tool, arguments)
    with _decided:
        task, step = _step(step_ref)
        if not step:
            return _blocked("Approval could not be recorded; nothing was done. Retry after reopening the AI workbench.")
        # An Allow given after the AI stopped waiting: the same call again goes ahead.
        for earlier in task["steps"]:
            asked = earlier.get("gate") or {}
            if (asked.get("timed_out") and asked.get("signature") == signature
                    and asked.get("decision") == "allow" and not asked.get("used")
                    and now - asked.get("at", 0) < ALLOWED_SECONDS):
                asked["used"] = True
                earlier["state"] = "done"
                step["gate"] = {"gate": gate, "signature": signature, "decision": "allow", "used": True, "earlier": earlier["id"]}
                ai_tasks._save(task)
                return None
        step["state"] = "asking"
        step["gate"] = {"gate": gate, "signature": signature, "lines": describe(tool, arguments), "asked": now}
        ai_tasks._save(task)
        task_id = task["id"]
    ai_tasks._notify(task_id, {"gate": gate, "asks": True})
    with _decided:
        _decided.wait_for(lambda: "decision" in step["gate"], WAIT_SECONDS)
        asked = step["gate"]
        if asked.get("decision") == "allow":
            asked["used"] = True
            step["state"] = "running"
            ai_tasks._save(task)
            return None
        if asked.get("decision") == "deny":
            return _blocked("你没有允许 / The user said no to this in Anomalous." + (f" They said: {asked['text']}" if asked.get("text") else ""))
        asked["timed_out"] = True
        ai_tasks._save(task)
    return {"content": [{"type": "text", "text": "Waiting for the user's OK in Anomalous's AI workbench: nothing was done yet. "
                                                 "Call get_answers (wait_seconds up to 55) to hear their answer; once they allow "
                                                 "it, call this tool again with the same arguments."}],
            "structuredContent": {"waiting_for_user": True, "gate": gate}, "isError": False}


def decide(task_id, step_id, decision, text="", remember=False, now=None):
    """The user's answer to a step that asks: "allow" or "deny" (with words for the AI)."""
    if decision not in ("allow", "deny"):
        raise ValueError("decision is allow or deny")
    with _decided:
        task, step = _step((task_id, step_id))
        asked = (step or {}).get("gate")
        if not asked or step.get("state") != "asking":
            raise ValueError("Nothing waits for an answer there")
        asked.update(decision=decision, at=time.time() if now is None else now)
        if text:
            asked["text"] = ai_tasks._short(str(text).strip(), 1000)
        if asked.get("timed_out"):
            # The AI stopped waiting: it hears of the answer as a message, and an Allow waits for its call.
            asked["delivered"] = False
            step["state"] = "allowed" if decision == "allow" else "error"
        else:
            step["state"] = "running" if decision == "allow" else "error"
        if decision == "deny":
            step.update(ok=False, error="你没有允许 / You said no")
        ai_tasks._save(task)
        _decided.notify_all()
    if remember and decision == "allow":
        set_route_rule("allow") if asked["gate"] == "route" else set_policy(asked["gate"], "auto")
    ai_tasks._notify(task_id)
    from . import ai_panels
    ai_panels.wake()
    return step
