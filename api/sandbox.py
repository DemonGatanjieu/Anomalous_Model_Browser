"""The sandbox: try AMB on a copy of what it keeps, then throw the copy away.

Entering copies AMB's own folders in ComfyUI's user folder (COPIED: the prompt library, recipes,
combos, parameter notes, saved workflows, and user/anomalous with AI tasks, job sheets and the
activity log, its thumbnail cache left out) to user/anomalous_sandbox. From then on every store
reads and writes there: each asks home() for the user folder. Leaving throws the copy away, so the
real folders are as they were on entering. The state is a file in the copy: a restart stays in the
sandbox until it is left (load, as ComfyUI starts).

What would change things outside the copy (model files and the notes beside them, scans, downloads,
moving or importing models, AMB's settings, version switches, backups, caches, deleting pictures
from the output folder) is refused while the sandbox is on: middleware() lets a change through only
when its route is in ALLOWED or under ALLOWED_UNDER, routes that write in the copy only. A run
still saves its pictures in ComfyUI's output folder, as any run does, so switching waits until the
queue is empty. Switching saves what waits to be saved and forgets what was read from the folders
left (_settle), so nothing read in one place is written in the other.
"""

from collections import deque
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
import json
import logging
import os
from pathlib import Path
import re
import shutil
import threading
import time
import uuid

import folder_paths
from aiohttp import web

from . import local_guard
from .path_utils import atomic_write_json

FOLDER = "anomalous_sandbox"
STATE = "sandbox.json"
COPIED = (("workflows", "anomalous_materials"), ("workflows", "anomalous_recipes"), ("workflows", "anomalous_notebooks"),
          ("workflows", "anomalous_parameters"), ("workflows", "anomalous_saves"), ("anomalous",))
LEFT_OUT = {("anomalous",): {"cache", "amb-next"}}  # remade when needed

# Changes allowed in the sandbox: each writes only in the user folder (home()), or nowhere.
ALLOWED = frozenset({
    "/anomalous/media_marks", "/anomalous/media_veils", "/anomalous/rating_rules", "/anomalous/gallery_tags",
    "/anomalous/sandbox", "/anomalous/poses/save", "/anomalous/drafts/import",
    # the getting-started list's ticks (first_steps.py; the cards it would add are refused by skill_pack_install.py)
    "/anomalous/first_steps",
    # reading a skeleton or a depth map from a picture: previews in temp, the asset in the copy (control_extract.py, extract_ways.py)
    "/anomalous/extract", "/anomalous/extract/cancel", "/anomalous/extract/ways",
    # the prompt library (material_store.py, materials.py, node_material.py)
    "/anomalous/save_prompt_plan", "/anomalous/save_image_material", "/anomalous/save_node_material",
    "/anomalous/update_material", "/anomalous/delete_material", "/anomalous/mark_material_moved",
    # recipes (recipes.py, recipe_packages.py)
    "/anomalous/save_recipe", "/anomalous/update_recipe", "/anomalous/delete_recipe", "/anomalous/restore_recipe_version", "/anomalous/recipe_history_tidy",
    "/anomalous/recipe_focus", "/anomalous/recipe_reading_view", "/anomalous/recipe_model_fix", "/anomalous/recipe_stale_presets", "/anomalous/refresh_recipe_identity", "/anomalous/set_recipe_gallery_cover",
    "/anomalous/export_recipe_package", "/anomalous/import_recipe_package_inspect", "/anomalous/import_recipe_package_commit",
    # combos and parameter notes (notebooks.py, parameters.py)
    "/anomalous/save_notebook", "/anomalous/delete_notebook", "/anomalous/card_picture",
    "/anomalous/save_parameter", "/anomalous/delete_parameter", "/anomalous/rename_parameter", "/anomalous/update_parameter",
    # saved workflows (workflow_saves.py) and the job sheet (job_sheets.py)
    "/anomalous/saves/add", "/anomalous/saves/ran", "/anomalous/saves/remove", "/anomalous/saves/remove_group",
    "/anomalous/saves/update",
    "/anomalous/job_sheet/ask", "/anomalous/job_sheet/final", "/anomalous/job_sheet/more",
    "/anomalous/job_sheet/report", "/anomalous/job_sheet/start",
    # the activity log, what opened workflows hold and which wires are drawn by hand (activity_log.py, usage_ledger.py, wire_habits.py)
    "/anomalous/activity", "/anomalous/activity/clear", "/anomalous/usage/opened", "/anomalous/wire_habits",
    # AI tasks and their lists (ai_*.py: user/anomalous; pictures in ComfyUI's input and output, as runs make)
    "/anomalous/ai_darkroom", "/anomalous/ai_gates", "/anomalous/ai_plans/auto",
    "/anomalous/ai_blocks", "/anomalous/ai_tool_sets", "/anomalous/ai_toolbox/favorites", "/anomalous/ai_pictures/upload",
    "/anomalous/mcp/bridge",
    # reads sent as POST, and opening a folder window
    "/anomalous/lllite_fit", "/anomalous/prompt_language", "/anomalous/snapshot_check", "/anomalous/output_models/verify",
    "/anomalous/inspect_workflow_file", "/anomalous/download/lookup", "/anomalous/translate",
    "/anomalous/translate_description", "/anomalous/open_model_folder",
})
ALLOWED_UNDER = ("/anomalous/ai_tasks",)
MESSAGE = ("沙盒里不做这件事：它会改到沙盒外面的东西（模型文件、模型资料、下载、设置、版本、备份）。退出沙盒再做。"
           " Not in the sandbox: this would change things outside it (model files and notes, downloads, settings,"
           " versions, backups). Leave the sandbox to do it.")

store_switch_lock = threading.Lock()
_on = [False]  # read from the state file once, as ComfyUI starts (load)


def real_user_directory():
    user_dir = folder_paths.get_user_directory() if hasattr(folder_paths, "get_user_directory") else None
    return user_dir or os.path.join(folder_paths.base_path, "user")


def root():
    return os.path.join(real_user_directory(), FOLDER)


def _state_path():
    return os.path.join(root(), STATE)


def load():
    """Whether the sandbox was left on, from its state file: once, as ComfyUI starts (setup_routes), before
    any store is asked for its folder. Code loaded without it (tests) works on the real folders."""
    _on[0] = os.path.isfile(_state_path())


def is_on():
    return _on[0]


def home(user_dir):
    """`user_dir`, where a store keeps what the user makes; its copy while the sandbox is on."""
    return root() if is_on() else user_dir


def holds(path):
    """Whether `path` is in the sandbox's copy."""
    try:
        return os.path.commonpath([os.path.realpath(path), os.path.realpath(root())]) == os.path.realpath(root())
    except ValueError:
        return False


def status():
    since = None
    if is_on():
        try:
            with open(_state_path(), encoding="utf-8") as source:
                since = json.load(source).get("since")
        except (OSError, ValueError, AttributeError):
            pass
    return {"on": is_on(), "since": since}


def refuse_outside():
    """Raises ValueError while the sandbox is on: for code that writes beside a model."""
    if is_on():
        raise ValueError(MESSAGE)


def _queue_busy():
    try:
        from server import PromptServer
        return PromptServer.instance.prompt_queue.get_tasks_remaining() > 0
    except Exception:  # noqa: BLE001 - no queue to ask (tests): nothing runs
        return False


def _check_directory(target):
    expected = os.path.join(os.path.realpath(os.path.dirname(target)), os.path.basename(target))
    if os.path.islink(target) or os.path.normcase(os.path.realpath(target)) != os.path.normcase(expected):
        raise OSError(f"{target} points somewhere else")


_discard_name = re.compile(FOLDER + r"_discard_[0-9a-f]{32}")
_cleaners = {}
_cleanup_lock = threading.Lock()


def _schedule_discard(target):
    """Only detached copies with our generated name, never the current sandbox."""
    if not _discard_name.fullmatch(os.path.basename(target)):
        raise ValueError("Invalid sandbox discard name")

    def clean():
        try:
            _check_directory(target)
            shutil.rmtree(target)
        except OSError as error:
            logging.getLogger(__name__).warning("Sandbox discard left for next entry: %s", error)
        finally:
            with _cleanup_lock:
                del _cleaners[target]

    with _cleanup_lock:
        if target not in _cleaners:
            thread = threading.Thread(target=clean, daemon=True, name="AMB sandbox cleanup")
            _cleaners[target] = thread
            thread.start()


def _clear(target):
    """Removes the sandbox folder `target` (never anything else). Returns whether it is gone."""
    if os.path.basename(os.path.normpath(target)) != FOLDER or not os.path.lexists(target):
        return not os.path.lexists(target)
    _check_directory(target)
    shutil.rmtree(target, ignore_errors=True)
    return not os.path.lexists(target)


def _copy_store(source, target, excluded, pool):
    pending = deque()
    directories = []
    def visit(folder, dest, ancestors):
        real = os.path.realpath(folder)
        if real in ancestors or not Path(real).is_relative_to(source):
            raise OSError(f"Sandbox copy cannot follow {folder}")
        os.makedirs(dest)
        with os.scandir(folder) as entries:
            for entry in entries:
                if folder == source and entry.name in excluded:
                    continue
                out = os.path.join(dest, entry.name)
                if entry.is_dir():
                    visit(entry.path, out, ancestors | {real})
                else:
                    path = entry.path
                    if entry.is_symlink():
                        path = os.path.realpath(path)
                        if not Path(path).is_relative_to(source):
                            raise OSError(f"Sandbox file leaves its store: {entry.path}")
                    pending.append(pool.submit(shutil.copy2, path, out))
                    if len(pending) >= 16:
                        pending.popleft().result()
        directories.append((folder, dest))

    visit(source, target, set())
    for future in pending:
        future.result()
    for folder, dest in directories:
        shutil.copystat(folder, dest)


@contextmanager
def _settle():
    """Saves what waits to be saved and forgets what was read from the folders being left."""
    from . import activity_log, ai_outside, ai_sent, ai_tasks, ai_toolbox_catalog, mcp_directory, mcp_tool_sets
    from . import engine_worker, kept_images, notebooks, parameters, scan_summary, usage_ledger
    from .metadata import clear_metadata_cache
    clear_metadata_cache()
    kept_images.forget_full_response()
    notebooks.forget_notebooks()
    usage_ledger.flush_and_forget()
    with activity_log._lock:
        activity_log._entries = None
    with ai_tasks._lock:
        ai_tasks._tasks = None
        ai_tasks._current.clear()
        ai_tasks._waiting[0] = None
    with ai_sent._lock:
        ai_sent._counts.clear()
    with ai_outside._lock:
        ai_outside._watched.clear()
    ai_toolbox_catalog.forget()
    mcp_directory._lists = None
    mcp_tool_sets._mine = None
    parameters._invalidate_parameter_notebooks_cache()
    scan_summary._last.clear()
    # Take the pipe lock after releasing the domain locks (combo reads take them in this order).
    with engine_worker.stopped():
        yield


def enter():
    """Copies AMB's folders and works on the copy from now on."""
    with store_switch_lock:
        if is_on():
            return status()
        if _queue_busy():
            raise RuntimeError("busy")
        target = root()
        parent = os.path.dirname(target)
        if os.path.isdir(parent):
            with os.scandir(parent) as entries:
                for entry in entries:
                    if _discard_name.fullmatch(entry.name) and entry.is_dir(follow_symlinks=False):
                        _schedule_discard(entry.path)
        if not _clear(target):
            raise OSError(f"{target} could not be emptied")
        try:
            with _settle():
                user = os.path.realpath(real_user_directory())
                with ThreadPoolExecutor(max_workers=12, thread_name_prefix="AMB sandbox copy") as pool:
                    for parts in COPIED:
                        source = os.path.join(user, *parts)
                        if os.path.isdir(source):
                            if os.path.normcase(os.path.realpath(source)) != os.path.normcase(source):
                                raise OSError(f"Sandbox store is redirected: {source}")
                            _copy_store(source, os.path.join(target, *parts), LEFT_OUT.get(parts, ()), pool)
                os.makedirs(target, exist_ok=True)
                atomic_write_json(_state_path(), {"since": time.time()})
                _on[0] = True
        except BaseException:
            _clear(target)
            raise
    logging.getLogger(__name__).info("[Anomalous Browser] Sandbox on: AMB works on a copy in %s", target)
    return status()


def leave():
    """Works on the real folders again and throws the copy away. Returns whether all of it is gone."""
    with store_switch_lock:
        if not is_on():
            return True
        if _queue_busy():
            raise RuntimeError("busy")
        with _settle():
            target = root()
            _check_directory(target)
            discarded = target + "_discard_" + uuid.uuid4().hex
            os.rename(target, discarded)  # detaches sandbox.json too; failure leaves the sandbox active
            _on[0] = False
        _schedule_discard(discarded)
    logging.getLogger(__name__).info("[Anomalous Browser] Sandbox off")
    return True


def needs_check(method, path):
    """A change refused in the sandbox: one local_guard counts as a change, not allowed here."""
    if not local_guard.needs_local(method, path) or method.upper() in local_guard.READS:
        return False
    if method.upper() == "DELETE" and path.startswith("/anomalous/poses/"):
        return False  # custom poses live under home(user_dir)
    return path not in ALLOWED and not any(path == prefix or path.startswith(prefix + "/") for prefix in ALLOWED_UNDER)


def refusal():
    return web.json_response({"status": "error", "success": False, "error": "sandbox", "code": "sandbox",
                              "message": MESSAGE}, status=403)


@web.middleware
async def middleware(request, handler):
    if is_on() and needs_check(request.method, request.path):
        return refusal()
    return await handler(request)


async def api_status(request):
    return web.json_response(status())


async def api_switch(request):
    """POST {"on": bool}: enters or leaves. 409 while the queue has pictures to make."""
    import asyncio
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict) or not isinstance(body.get("on"), bool):
        return web.json_response({"error": "bad_request"}, status=400)
    try:
        if body["on"]:
            return web.json_response(await asyncio.to_thread(enter))
        gone = await asyncio.to_thread(leave)
        return web.json_response({**status(), "gone": gone})
    except RuntimeError:
        return web.json_response({"error": "busy"}, status=409)
    except OSError as error:
        logging.getLogger(__name__).warning("[Anomalous Browser] Sandbox switch failed: %s", error)
        return web.json_response({"error": "failed", "message": str(error)}, status=500)


def register_routes(app):
    app.router.add_get("/anomalous/sandbox", api_status)
    app.router.add_post("/anomalous/sandbox", api_switch)
