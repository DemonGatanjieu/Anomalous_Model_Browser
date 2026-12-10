"""What an AI reads to write a saved workflow's reading view (reading_view.py), through read_guide: the
guide (topic "reading_view": how to write one, the blocks and their limits, how it is saved) and, with
workflow=its name, that workflow's material in plain lines: its notes, its route and stages (with the
sampler ids a step binds to), its models and every node's named values (with the node ids and widget
names the blocks take), and the view saved now and who wrote it. Read from the recipe at each call; the
widget names come from ComfyUI's node types (workflow_route.widget_names, `names` in tests)."""

import json

from . import workflow_route
from .reading_view import AI_KEY
from .reading_view_ai import find_workflow, page_state
from .workflow_graph import flatten_workflow

MAX_VALUE = 160  # characters of a value shown (a prompt is cut there)
MAX_NOTE = 400
SKIP = {"Reroute", "PrimitiveNode"}
NOTES = {"Note", "MarkdownNote"}

GUIDE = """A saved workflow's reading page (阅读视图): what a person reads on its page before using it. You write it as plain JSON blocks; Anomalous checks every field and draws it in its own style. First read the workflow: read_guide(topic='reading_view', workflow=its name) gives its material (in parts).

How to write it well:
- In the user's language, in plain words for someone who did not build it. Say why, not only what: why these steps in this order, why each model.
- idea: what it is for and what kind of picture it makes, in 2-4 sentences.
- flow: 3-6 steps as a person thinks of them ("make the base picture", "enlarge and redraw the details"), not one per node. Bind a step to its sampler with stage (a sampler id from Stages) so a click jumps to its values.
- models: the models that shape the picture, each with why it is used (its style, speed, what it does well). Leave out VAEs and text encoders unless they matter.
- params: only the 4-6 values really worth changing, each with what it does and a sensible range. Never a seed, a file name or plumbing.
- pictures: only if a picture is listed in the material.
- No node ids, class names or machine words in the text; no markup or links.

The blocks (version 1, up to 12, any order; a title "" uses the page's own words):
- {type: 'idea', title, text}: text up to 1200 characters, line breaks allowed.
- {type: 'flow', title, steps: [{title (40), text (200), stage: a sampler id or ''}]}: 1-8 steps.
- {type: 'models', title, items: [{node, value: the model value as listed, why (300)}]}: 1-8.
- {type: 'params', title, items: [{node, widget, note (200)}]}: 1-6, node and widget exactly as listed.
- {type: 'pictures', title, items: [{filename, subfolder, caption (120)}]}: 1-2, from the output folder.
Titles up to 80 characters. Nothing else is taken: an unknown key, a value too long or anything like markup refuses the whole page, with the reason.

Saving it: show_panel(title, blocks: [{type: 'reading_view', workflow: its name, view: {version: 1, blocks: [...]}}], with a text block if you like). Over a draft or a page an AI wrote, Anomalous saves it at once and keeps the one before (the user can go back to it). Over a page the user saved, it does not touch theirs: yours waits beside it on the workflow's page until they take it or not; say so in report."""


def _short(value, limit=MAX_VALUE):
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    text = " ".join(text.split())
    return text if len(text) <= limit else text[:limit] + "…"


def _values(node, names):
    """[(widget, value)] of a node's saved widget values, by name; unnamed ones (a pack not loaded) by place."""
    values = node.get("widgets_values")
    if isinstance(values, dict):
        return [(str(key), value) for key, value in values.items()]
    if not isinstance(values, list):
        return []
    named = names(str(node.get("type") or ""))
    return [(named[at] if at < len(named) else f"#{at}", value) for at, value in enumerate(values)
            if (named[at] if at < len(named) else "") != "control_after_generate"]


def _stage_line(stage):
    words = [f"#{stage['sampler']} {stage['job']}" + (" (does not run)" if stage.get("state") != "run" else "")]
    if stage.get("model"):
        words.append(f"model {stage['model']}")
    if stage.get("loras"):
        words.append("LoRAs " + ", ".join(stage["loras"]))
    if stage.get("controls"):
        words.append("controls " + ", ".join(stage["controls"]))
    if isinstance(stage.get("steps"), int):
        words.append(f"{stage['steps']} steps")
    if isinstance(stage.get("denoise"), (int, float)) and stage["denoise"] < 1:
        words.append(f"denoise {round(stage['denoise'], 2):g}")
    if stage.get("upscale"):
        words.append("after an enlargement")
    return " · ".join(words)


def material(name, names=workflow_route.widget_names, recipes_dir=None):
    """The material of saved workflow `name` as text, paragraphs apart (read_guide cuts it into parts)."""
    filename, recipe = find_workflow(name, recipes_dir)
    workflow = recipe.get("workflow") if isinstance(recipe.get("workflow"), dict) else {}
    head = [f"Workflow: {recipe.get('name') or filename}"]
    if recipe.get("notes"):
        head.append(f"Its notes: {_short(recipe['notes'], MAX_NOTE)}")
    if recipe.get("tags"):
        head.append("Tags: " + ", ".join(str(tag) for tag in recipe["tags"][:12]))
    route = workflow_route.line(workflow, names)
    if route:
        head.append(f"Route: {route}")
    stages, _after, _flow = workflow_route.route(workflow, names)
    parts = ["\n".join(head)]
    if stages:
        parts.append("Stages (#sampler id: what it does):\n" + "\n".join(_stage_line(stage) for stage in stages))
    models, nodes, notes = [], [], []
    for node in (flatten_workflow(workflow).get("nodes") or []):
        if not isinstance(node, dict) or node.get("mode") in (2, 4) or node.get("type") in SKIP:
            continue
        values = _values(node, names)
        if node.get("type") in NOTES:
            notes.extend(_short(value, MAX_NOTE) for _widget, value in values if isinstance(value, str) and value.strip())
            continue
        models.extend(f"node {node.get('id')} · {value}" for _widget, value in values
                      if isinstance(value, str) and workflow_route.LOADER_VALUE.search(value))
        if values:
            title = f" \"{_short(node['title'], 60)}\"" if isinstance(node.get("title"), str) and node["title"].strip() else ""
            nodes.append(f"node {node.get('id')} {node.get('type')}{title}: " + "; ".join(f"{widget}={_short(value)}" for widget, value in values))
    if models:
        parts.append("Models (node · value, as a models item takes them):\n" + "\n".join(models))
    if notes:
        parts.append("Notes on its canvas:\n" + "\n".join(notes))
    if nodes:
        parts.append("Values (node id · type: widget=value, as a params item takes them):\n" + "\n".join(nodes))
    view = recipe.get("reading_view") if isinstance(recipe.get("reading_view"), dict) else None
    state = page_state(recipe)
    if not view:
        parts.append("Its page now: none saved, the page shows an automatic draft. Yours is saved at once.")
    else:
        who = "an AI wrote it; yours replaces it" if state["by_ai"] else "the user saved it; yours waits beside it for them"
        parts.append(f"Its page now ({who}):\n" + json.dumps(view, ensure_ascii=False, separators=(",", ":")))
    if state["proposal"] and isinstance(recipe.get(AI_KEY), dict):
        parts.append("A page an AI wrote earlier already waits for the user; yours takes its place.")
    return "\n\n".join(parts)
