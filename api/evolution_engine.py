"""One request per native process. Only the host constructs executable and filesystem paths."""
import asyncio
import hashlib
import folder_paths
import json
import os
from pathlib import Path
import subprocess

from aiohttp import web

ENGINE = Path(__file__).resolve().parents[1] / "engine" / "target" / "release" / (
    "amb-engine.exe" if os.name == "nt" else "amb-engine"
)


def index_db(namespace, root):
    key = hashlib.sha256(os.path.normcase(str(root)).encode()).hexdigest()
    cache = Path(folder_paths.get_user_directory()) / "amb-next" / namespace
    cache.mkdir(parents=True, exist_ok=True)
    return str(cache / (key + ".sqlite"))


def invoke(payload, timeout=120):
    completed = subprocess.run(
        [str(ENGINE)], input=json.dumps(payload).encode(), capture_output=True, timeout=timeout,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if completed.returncode:
        raise RuntimeError(completed.stderr.decode("utf-8", "replace").strip() or
                           f"engine exited with status {completed.returncode}")
    return json.loads(completed.stdout)


async def api_health(request):
    try:
        health = await asyncio.to_thread(invoke, {"op": "health"}, 5)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        return web.json_response({"message": f"AMB engine unavailable: {error}"}, status=503)
    return web.json_response(health)
