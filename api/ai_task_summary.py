"""A task's row for the task lists (ai_tasks.list_tasks, the AI page's grid, the co-pilot's switcher): its title,
state, counts, newest picture and open questions, read from its record. A record damaged by hand or by an older
version (a step that is not an object, a panel that is text, results that are not a list) still gives a row: what
cannot be read counts as nothing, so one bad file never empties the whole list."""

import time

from .ai_task_handoff import halted, unresolved

RUN_WATCH_SECONDS = 30 * 60
ASK_TYPES = ("choices", "input", "picks")


def _objects(value):
    """The dicts of `value` when it is a list, else none."""
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _open_asks(step):
    """How many of a panel step's questions nobody answered (0 for anything else, or a panel that cannot be read)."""
    panel = step.get("panel")
    if step.get("kind") != "panel" or not isinstance(panel, dict) or panel.get("closed"):
        return 0
    answers = step.get("answers") if isinstance(step.get("answers"), dict) else {}
    return sum(1 for block in _objects(panel.get("blocks"))
               if block.get("type") in ASK_TYPES and block.get("id") and block["id"] not in answers)


def recent(tasks, limit):
    return sorted(tasks.values(), key=lambda task: task.get("updated", 0), reverse=True)[:limit]


def client_name(task):
    return task.get("client") or ("" if task.get("waiting") else "AI")


def task_summary(task, now=None):
    now = time.time() if now is None else now
    steps = _objects(task.get("steps"))
    kinds = {}
    for step in steps:
        kind = str(step.get("kind") or "other")
        kinds[kind] = kinds.get(kind, 0) + 1
    images = [item for step in steps for item in _objects(step.get("results")) if item.get("type") == "image" and item.get("filename")]
    made = {(item.get("folder"), item.get("subfolder"), item.get("filename")) for step in steps if step.get("kind") == "run"
            for item in _objects(step.get("results")) if item.get("type") == "image"}  # not a picture a report only shows
    asks = sum(_open_asks(step) for step in steps) + sum(1 for step in steps if step.get("state") == "asking")
    stop = halted(steps)
    return {
        "id": task["id"], "title": task.get("title") or "", "title_from": task.get("title_from") or "",
        "client": client_name(task),
        "started": task.get("started"), "updated": task.get("updated"), "ended": task.get("ended"),
        "waiting": bool(task.get("waiting")) and not task.get("ended"),
        "live": any(step.get("state") == "running" and now - (step.get("seen") or step.get("at") or 0) < RUN_WATCH_SECONDS for step in steps),
        "steps": len(steps), "kinds": kinds, "errors": unresolved(steps), "halted": bool(stop),
        "paused": bool((stop or {}).get("pause")),
        "images": len(made), "cover": images[-1] if images else None, "asks": asks, "from": task.get("from"), "chat_only": bool(task.get("chat_only")),
    }
