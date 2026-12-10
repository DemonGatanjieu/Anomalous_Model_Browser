"""A reading view (reading_view.py) an AI writes, and the user's say over it. The AI sends it with show_panel
as a block {type: "reading_view", workflow, view} (take_blocks): it is checked whole by the same rules as
the page's, then
  - over no saved view (the page shows a draft) or one an AI wrote, it is saved at once and the view it
    replaced is kept (the one from before any AI wrote: "换回原来的" goes back to it, a draft when none);
  - over a view the user saved, it is not saved: it waits beside theirs in the recipe until they take it
    ("换上") or drop it ("不要了") on the workflow's page.
What is kept, under reading_view.AI_KEY: {by_ai, previous: {view}, proposal: {view, at}}. The page reads it
with the recipe. Each write is in the activity log: recipe_reading (the user's), recipe_reading_ai (an AI's
saved) and recipe_reading_ai_wait (an AI's waiting).

POST /anomalous/recipe_reading_view (from this computer only): {filename, reading_view} saves the user's;
{filename, ai: "accept" | "drop" | "undo"} decides on the AI's. Answers {status, reading_view, reading_view_ai}.
"""

import asyncio
import json
import re
import time

from aiohttp import web

from . import activity_log
from .local_guard import may_change
from .reading_view import AI_KEY, normalise_reading_view, set_reading_view, update_recipe
from .recipe_store import _list_recipes, _read_recipe, get_recipes_dir
from .utils import require_filename, resolve_within

OUTCOMES = ("saved", "waiting")
ACTIONS = ("accept", "drop", "undo")
FILENAME = re.compile(r"^[^\\/:*?\"<>|\x00-\x1f]{1,200}\.json$")


class ReadingError(ValueError):
    """What the AI sent or asked for, refused: the message says why."""


def find_workflow(name, recipes_dir=None):
    """(filename, recipe) of the saved workflow called `name` (its card name, or its file name)."""
    name = str(name or "").strip()
    recipes = _list_recipes(recipes_dir or get_recipes_dir(), with_workflow=True)
    found = [r for r in recipes if (r["data"].get("name") or r["filename"]) == name] or [r for r in recipes if r["filename"] == name]
    if not found:
        raise ReadingError(f"No saved workflow called {name!r}: list_workflows gives their names.")
    return found[0]["filename"], found[0]["data"]


def page_state(recipe):
    """What the page needs to know of the AI's part: {by_ai, previous, proposal} (previous: whether one is kept)."""
    kept = recipe.get(AI_KEY) if isinstance(recipe.get(AI_KEY), dict) else {}
    proposal = kept.get("proposal") if isinstance(kept.get("proposal"), dict) else None
    return {"by_ai": bool(kept.get("by_ai")) and isinstance(recipe.get("reading_view"), dict),
            "previous": isinstance(kept.get("previous"), dict), "proposal": proposal}


def state_of(filename, recipes_dir=None):
    """{reading_view, reading_view_ai} of recipe `filename` as saved now."""
    recipe = _read_recipe(resolve_within(recipes_dir or get_recipes_dir(), filename))
    return {"reading_view": recipe.get("reading_view"), "reading_view_ai": page_state(recipe)}


def offer(filename, value, recipes_dir=None):
    """Saves or sets aside the view `value` an AI wrote for recipe `filename` (see above): "saved" or "waiting"."""
    try:
        view = normalise_reading_view(value)
    except ValueError as error:
        raise ReadingError(f"{error}. read_guide(topic='reading_view') has the blocks and their limits.") from error
    if view is None:
        raise ReadingError("The reading view has no blocks.")

    def change(recipe):
        kept = recipe.get(AI_KEY) if isinstance(recipe.get(AI_KEY), dict) else {}
        current = recipe.get("reading_view") if isinstance(recipe.get("reading_view"), dict) else None
        if current and not kept.get("by_ai"):
            recipe[AI_KEY] = {**kept, "proposal": {"view": view, "at": int(time.time())}}
            return "waiting"
        previous = kept.get("previous") if kept.get("by_ai") and isinstance(kept.get("previous"), dict) else {"view": current}
        recipe["reading_view"] = view
        recipe[AI_KEY] = {"by_ai": True, "previous": previous}
        return "saved"

    outcome = update_recipe(recipes_dir or get_recipes_dir(), filename, change)
    activity_log.add_entry("file", "recipe_reading_ai" if outcome == "saved" else "recipe_reading_ai_wait", filename)
    return outcome


def decide(filename, action, recipes_dir=None):
    """The user's word on the AI's view: accept the waiting one (theirs is kept for "换回原来的"), drop it, or
    undo (back to the view from before the AI's, a draft when there was none). Returns the recipe's state."""
    if action not in ACTIONS:
        raise ValueError("Invalid action")

    def change(recipe):
        kept = dict(recipe.get(AI_KEY)) if isinstance(recipe.get(AI_KEY), dict) else {}
        if action in ("accept", "drop"):
            proposal = kept.pop("proposal", None)
            if not isinstance(proposal, dict):
                raise ValueError("No reading view of the AI's waits")
            if action == "accept":
                kept = {"by_ai": True, "previous": {"view": recipe.get("reading_view")}}
                recipe["reading_view"] = normalise_reading_view(proposal.get("view"))
        else:
            previous = kept.pop("previous", None)
            if not kept.pop("by_ai", False) or not isinstance(previous, dict):
                raise ValueError("Nothing of the AI's to undo")
            view = normalise_reading_view(previous.get("view")) if isinstance(previous.get("view"), dict) else None
            if view:
                recipe["reading_view"] = view
            else:
                recipe.pop("reading_view", None)
        recipe.pop(AI_KEY, None)
        if kept:
            recipe[AI_KEY] = kept
        return {"reading_view": recipe.get("reading_view"), "reading_view_ai": page_state(recipe)}

    return update_recipe(recipes_dir or get_recipes_dir(), filename, change)


def take_blocks(blocks, *, update=False):
    """show_panel's blocks with each reading_view block saved (offer) and replaced by what the page draws:
    {type, workflow, filename, outcome}. Checked first, saved only then; one such block a panel.
    update_panel takes none (update=True): a reading view goes with show_panel."""
    if not isinstance(blocks, list):
        return blocks
    asked = [at for at, block in enumerate(blocks) if isinstance(block, dict) and block.get("type") == "reading_view"]
    if not asked:
        return blocks
    if update:
        raise ReadingError("A reading view goes with show_panel, not update_panel.")
    if len(asked) > 1:
        raise ReadingError("One reading_view block a panel.")
    block = blocks[asked[0]]
    if set(block) - {"type", "workflow", "view"}:
        raise ReadingError("A reading_view block is {type: 'reading_view', workflow: its name, view: {version: 1, blocks: [...]}}.")
    filename, recipe = find_workflow(block.get("workflow"))
    try:
        normalise_reading_view(block.get("view"))
    except ValueError as error:
        raise ReadingError(f"{error}. read_guide(topic='reading_view') has the blocks and their limits.") from error
    from . import ai_panels  # the panel's other blocks are checked before anything is saved
    rest = [item for at, item in enumerate(blocks) if at != asked[0]]
    if rest:
        ai_panels.clean_blocks(rest)
    outcome = offer(filename, block.get("view"))
    shown = {"type": "reading_view", "workflow": recipe.get("name") or filename, "filename": filename, "outcome": outcome}
    return [shown if at == asked[0] else item for at, item in enumerate(blocks)]


def clean_block(block, where):
    """A reading_view block as the panel keeps it (take_blocks made it)."""
    if not (isinstance(block.get("workflow"), str) and isinstance(block.get("filename"), str)
            and FILENAME.match(block["filename"]) and block.get("outcome") in OUTCOMES):
        raise ReadingError(f"{where}: a reading_view block is {{type, workflow, view}}; read_guide(topic='reading_view').")
    return {"workflow": block["workflow"][:200], "filename": block["filename"], "outcome": block["outcome"]}


async def api_set_reading_view(request):
    """Saves or clears the user's reading view, or decides on an AI's (see above). Only from this computer."""
    if not may_change(request):
        return web.json_response({"status": "error", "message": "Only from this computer"}, status=403)
    try:
        payload = await request.json()
        if not isinstance(payload, dict):
            raise ValueError("Invalid request")
        filename = require_filename(payload.get("filename", ""))
        if not filename.endswith(".json"):
            raise ValueError("Invalid filename")
        if "ai" in payload:
            state = await asyncio.to_thread(decide, filename, payload.get("ai"))
        else:
            await asyncio.to_thread(set_reading_view, get_recipes_dir(), filename, payload.get("reading_view"))
            state = await asyncio.to_thread(state_of, filename)
    except FileNotFoundError:
        return web.json_response({"status": "error", "message": "File not found"}, status=404)
    except (AttributeError, TypeError, ValueError, json.JSONDecodeError) as error:
        return web.json_response({"status": "error", "message": str(error) or "Invalid reading view"}, status=400)
    except OSError:
        return web.json_response({"status": "error", "message": "Could not update recipe"}, status=500)
    return web.json_response({"status": "success", **state})
