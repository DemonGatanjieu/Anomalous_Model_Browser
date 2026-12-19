"""HTTP route handlers for Settings -> Backup (api/backup.py)."""

import asyncio
import os
import uuid

from aiohttp import web

from . import backup
from .path_utils import require_filename, resolve_within


def _error(message, status=400):
    return web.json_response({"status": "error", "error": str(message)}, status=status)


async def api_export(request):
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001 - no body: the defaults
        body = {}
    path, manifest = await asyncio.to_thread(
        backup.build_backup,
        body.get("models", True) is not False,
        body.get("comfy_workflows", True) is not False,
        body.get("library", True) is not False,
        body.get("scan", True) is not False,
        body.get("civitai_covers") is True,
    )
    counts = {**manifest["parts"], "models": len(manifest["models"]), "library": len(manifest.get("library") or [])}
    await asyncio.to_thread(backup.add_entry, "file", "backup_export", os.path.basename(path), {"backup": counts})
    return web.json_response({"status": "success", "name": os.path.basename(path), "size": os.path.getsize(path), "counts": counts})


async def api_file(request):
    try:
        name = require_filename(request.query.get("name", ""))
        if not name.startswith("AMB-backup-") or not name.endswith(".zip"):
            raise ValueError("not a backup")
        path = resolve_within(backup.work_dir(), name)
    except ValueError as error:
        return _error(error)
    if not os.path.isfile(path):
        return _error("This backup is gone; export it again.", 404)
    return web.FileResponse(path, headers={"Content-Disposition": f'attachment; filename="{name}"'})


async def api_inspect(request):
    """Receives the chosen .zip, keeps it in the temp folder and says what putting it back would do."""
    try:
        reader = await request.multipart()
        field = await reader.next()
    except (AssertionError, ValueError):  # not a file upload at all
        return _error("no file")
    if field is None or field.name != "file":
        return _error("no file")
    token = uuid.uuid4().hex
    path = os.path.join(backup.work_dir(), f"incoming-{token}.zip")
    size = 0
    with open(path, "wb") as output:
        while chunk := await field.read_chunk(backup.CHUNK):
            size += len(chunk)
            if size > backup.MAX_BACKUP_BYTES:
                output.close()
                os.remove(path)
                return _error("the backup is too large")
            output.write(chunk)
    try:
        summary = await asyncio.to_thread(backup.inspect_backup, path)
    except backup.BackupError as error:
        os.remove(path)
        return _error(error)
    return web.json_response({"status": "success", "token": token, **summary})


async def api_apply(request):
    try:
        body = await request.json()
        token = str(body.get("token") or "")
        if not token.isalnum():
            raise ValueError("bad token")
        path = resolve_within(backup.work_dir(), f"incoming-{token}.zip")
    except Exception as error:  # noqa: BLE001
        return _error(error)
    if not os.path.isfile(path):
        return _error("This backup is gone; choose the file again.", 404)
    parts = [part for part in body.get("parts") or [] if part in backup.PART_ORDER]
    try:
        result = await asyncio.to_thread(
            backup.apply_backup,
            path,
            parts,
            body.get("models") is not False,
            body.get("settings") is True,
            body.get("replace") is True,
        )
    except backup.BackupError as error:
        return _error(error)
    os.remove(path)
    await asyncio.to_thread(
        backup.add_entry, "file", "backup_import", str(body.get("name") or ""),
        {"backup": {**result, "failed": result["failed"][:20]}},
    )
    return web.json_response({"status": "success", **result})


def register_routes(app):
    app.router.add_post("/anomalous/backup/export", api_export)
    app.router.add_get("/anomalous/backup/file", api_file)
    app.router.add_post("/anomalous/backup/inspect", api_inspect)
    app.router.add_post("/anomalous/backup/apply", api_apply)
