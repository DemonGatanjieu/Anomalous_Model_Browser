"""Shared MCP tool schema, dispatch, result encoding, and read-tool registry helpers."""

import json
import logging

from .mcp_arguments import prepare_arguments, renaming_note

MAX_LIMIT = 50


class ToolError(Exception):
    """A problem the AI can fix (bad id, nothing there); shown to it as the tool's result."""


def _schema(properties=None, required=()):
    schema = {"type": "object", "properties": properties or {}, "additionalProperties": False}
    if required:
        schema["required"] = list(required)
    return schema


_QUERY = {"type": "string", "description": "Match all words; empty lists all."}
_LIMIT = {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "default": 20}


def _tool(name, title, description, run, properties=None, required=()):
    return name, {"run": run, "spec": {
        "name": name, "title": title, "description": description,
        "inputSchema": _schema(properties, required),
        "annotations": {"title": title, "readOnlyHint": True, "destructiveHint": False,
                        "idempotentHint": True, "openWorldHint": False},
    }}


def build_read_tools(handlers):
    """Build the read-only MCP tool registry from handler callables."""
    return dict([
        _tool("library_overview", "Library overview",
              "Explore inventory: top drawing families by component, model/scan counts and saved assets. For a name, search_models.",
              handlers["library_overview"]),
        _tool("scan_report", "Scan status",
              "Civitai matches, unmatched reasons, unscanned models and last scan results.",
              handlers["scan_report"]),
        _tool("search_images", "Search output images",
              "Prompt/model/seed:123, newest first. No kept_as = unkept; skip get_image_info for keeps. "
              "model_id: get_model(recent_outputs=true). with_pictures: 6 previews.",
              handlers["search_images"], {"query": _QUERY, "limit": _LIMIT, "page": {"type": "integer", "minimum": 1, "default": 1},
                                          "with_pictures": {"type": "boolean", "default": False},
                                          "kept_only": {"type": "boolean", "default": False}}),
        _tool("get_image_info", "Image generation settings",
              "Output prompts, models, seed, sampler and keeps. "
              "folder=input: a picture LoadImage reads; folder=temp: a run's preview; both with their size and MASK "
              "area. include_image attaches a 512 px copy; zoom_image shows a part larger.",
              handlers["get_image_info"], {"image": {"type": "string", "description": "From search_images; for folder=input, the name LoadImage takes."},
                                           "include_image": {"type": "boolean", "default": False},
                                           "folder": {"type": "string", "enum": ["output", "input", "temp"], "default": "output"}}, ["image"]),
        _tool("list_combos", "Combos",
              "Browse without query to choose by model/prompt. Exact name reads slots and recorded LoRA weights/switches.",
              handlers["list_combos"], {"query": _QUERY, "limit": _LIMIT}),
        _tool("list_workflows", "Workflow recipes",
              "Saved routes/plans; search adds official templates (official: ready; not_ready: what others lack). official: lists all ready.",
              handlers["list_workflows"], {"query": _QUERY, "limit": _LIMIT}),
        _tool("list_saved_prompts", "Saved prompts",
              "Saved positive/negative prompts. Exact name wins.", handlers["list_saved_prompts"],
              {"query": _QUERY, "limit": _LIMIT}),
        _tool("search_audio", "Generated audio",
              "Generated speech, newest first, with text, voice and seed.", handlers["search_audio"],
              {"query": _QUERY, "limit": _LIMIT}),
        _tool("recent_activity", "Activity log",
              "Recent canvas edits and saved, scanned or deleted files, newest first.",
              handlers["recent_activity"], {"limit": {**_LIMIT, "default": 10}, "source": {"type": "string", "enum": ["canvas", "file"]}}),
    ])


def tool_text(data):
    """A result as the AI reads it: JSON without spaces. Apps keep a long one out of the chat and
    have the AI open it as a file (Antigravity past about 4,000 characters), so every character counts."""
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def call_tool(tools, name, arguments, ctx=None):
    """An MCP tools/call result for tool `name` of `tools` (run in a worker thread). Tools marked
    `context` get `ctx` ({base_url} of this server) first."""
    tool = tools[name]
    spec = tool["spec"]["inputSchema"]
    arguments, renamed = prepare_arguments(spec, arguments)
    unknown = set(arguments) - set(spec["properties"])
    missing = [key for key in spec.get("required", []) if key not in arguments]
    if unknown or missing:
        wrong = "; ".join(part for part in (unknown and f"Unknown arguments {sorted(unknown)}", missing and f"missing {missing}") if part)
        takes = ", ".join(key + (" (needed)" if key in spec.get("required", []) else "") for key in spec["properties"] if key != "task")
        if name == "search_images" and unknown.intersection({"model_id", "model"}):
            return _failure(f"{wrong}. Use get_model(model_id=…, recent_outputs=true) for that model's count and latest paths. "
                            "For text search use search_images(query=…, limit=…).")
        if name == "set_prompt" and unknown.intersection({"positive", "negative"}):
            return _failure(f'{wrong}. Set one box per call: set_prompt(prompt="...", role="negative"); use role="positive" for the other box.')
        return _failure(f"{wrong}. {name} takes: {takes or 'nothing'}.")
    try:
        value = tool["run"](ctx, **arguments) if tool.get("context") else tool["run"](**arguments)
    except ToolError as error:
        return _failure(str(error))
    except Exception as error:  # noqa: BLE001 - an AI app gets a readable failure, never a dropped request
        logging.getLogger(__name__).warning("Anomalous MCP tool %s failed", name, exc_info=True)
        return _failure(f"{name} failed: {error}")
    data, extra = value if isinstance(value, tuple) else (value, [])
    if renamed and isinstance(data, dict):
        data = {**data, "arguments_note": renaming_note(name, renamed)}
    return {"content": [{"type": "text", "text": tool_text(data)}, *extra],
            "structuredContent": data, "isError": False}


def retext(result, data):
    """A tool result with `data` as its structured content and as its text (the rest of its content kept)."""
    result["structuredContent"] = data
    content = list(result.get("content") or [])
    text = {"type": "text", "text": tool_text(data)}
    if content and isinstance(content[0], dict) and content[0].get("type") == "text":
        content[0] = text
    else:
        content.insert(0, text)
    result["content"] = content


def _failure(message):
    return {"content": [{"type": "text", "text": message}], "isError": True}
