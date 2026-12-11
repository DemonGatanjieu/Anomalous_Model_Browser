"""Live canary check against real Civitai and ModelScope endpoints.

Runs AMB's own network clients (civitai_client, link_civitai, link_modelscope,
link_guard) using Python stdlib only — no ComfyUI or third-party packages
required — so it runs identically on GitHub Actions and local machines.

Kept separate from offline unit tests (tools/run_tests.mjs). Use locally before
a release, or on a weekly GitHub Actions schedule to detect upstream API/CDN
rule changes early (e.g. image.civitai.com auth header regressions).
"""

import argparse
import datetime
import json
import os
import re
import sys
import tempfile
import time
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MODELSCOPE_URL = "https://www.modelscope.cn/aigc/models/muse/Wan2.2-TI2V-5B-FP8"
CIVITAI_LIST_PATH = "/api/v1/models?limit=5&sort=Most%20Downloaded&nsfw=false"
_SHA256 = re.compile(r"^[0-9a-fA-F]{64}$")
_WIDTH_SEGMENT = re.compile(r"/width=\d+[^/]*/")


def load_modules():
    """Import AMB's real network modules without requiring ComfyUI or aiohttp."""
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    if "folder_paths" not in sys.modules:
        try:
            import folder_paths  # noqa: F401
        except ImportError:
            stub = types.ModuleType("folder_paths")
            stub.get_folder_paths = lambda _kind="": []
            sys.modules["folder_paths"] = stub
    if "api" not in sys.modules:
        pkg = types.ModuleType("api")
        pkg.__path__ = [str(ROOT / "api")]
        sys.modules["api"] = pkg
    import civitai_client
    from api import link_civitai, link_guard, link_modelscope, link_sources
    return {
        "civitai_client": civitai_client,
        "link_civitai": link_civitai,
        "link_guard": link_guard,
        "link_modelscope": link_modelscope,
        "link_sources": link_sources,
    }


def to_original_civitai_url(url: str) -> str:
    """Convert a resized image.civitai.com URL into its original=true form."""
    text = str(url or "").strip()
    if not text or "/original=true/" in text:
        return text
    return _WIDTH_SEGMENT.sub("/original=true/", text, count=1)


def _first_civitai_image(images) -> str:
    for item in images or []:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("type") or "image").lower()
        url = str(item.get("url") or "").strip()
        if kind == "image" and url.startswith("https://image.civitai.com/"):
            return url
    return ""


def pick_civitai_sample(listing: dict):
    """Pick one live SFW model version with a SHA-256 hash and Civitai image URL."""
    for model in (listing or {}).get("items") or []:
        if not isinstance(model, dict) or model.get("nsfw"):
            continue
        model_id = model.get("id")
        if not isinstance(model_id, int):
            continue
        for version in model.get("modelVersions") or []:
            if not isinstance(version, dict) or not isinstance(version.get("id"), int):
                continue
            sha = ""
            for item in version.get("files") or []:
                if not isinstance(item, dict) or str(item.get("type") or "Model") != "Model":
                    continue
                candidate = str((item.get("hashes") or {}).get("SHA256") or "").strip()
                if _SHA256.fullmatch(candidate):
                    sha = candidate.upper()
                    break
            image_url = _first_civitai_image(version.get("images"))
            if sha and image_url:
                return {
                    "model_id": model_id,
                    "version_id": version["id"],
                    "name": str(model.get("name") or "")[:80],
                    "sha256": sha,
                    "image_url": image_url,
                }
    return None


def _timed(name: str, required: bool, fn):
    started = time.monotonic()
    try:
        detail, payload = fn()
        status = "PASS"
    except Exception as exc:
        detail = f"{type(exc).__name__}: {exc}"
        payload = None
        status = "FAIL" if required else "WARN"
    ms = round((time.monotonic() - started) * 1000)
    return {"name": name, "status": status, "ms": ms, "detail": str(detail), "required": required}, payload


def check_civitai_discover(mods):
    civitai_client = mods["civitai_client"]
    link_guard = mods["link_guard"]
    last_err = None
    for attempt in range(2):
        for host in civitai_client.api_hosts():
            try:
                data = link_guard.get_json(f"https://{host}{CIVITAI_LIST_PATH}")
            except Exception as exc:
                last_err = exc
                continue
            civitai_client.answered(host)
            sample = pick_civitai_sample(data)
            if not sample:
                raise RuntimeError(f"{host} returned no public SFW model with SHA-256 and image URL")
            sample["host"] = host
            return f"host={host} model={sample['model_id']} version={sample['version_id']}", sample
        if attempt == 0:
            time.sleep(2)
    raise last_err or RuntimeError("No Civitai API host answered")


def check_civitai_by_hash(mods, sample):
    info = mods["civitai_client"].fetch_civitai_info(sample["sha256"], max_retries=2)
    if not isinstance(info, dict):
        raise RuntimeError(f"by-hash returned {type(info).__name__} for {sample['sha256'][:12]}")
    if info.get("id") != sample["version_id"] and info.get("modelId") != sample["model_id"]:
        raise RuntimeError(f"unexpected version/model id: {info.get('id')}/{info.get('modelId')}")
    img = _first_civitai_image(info.get("images")) or sample["image_url"]
    return f"version={info.get('id')} images={len(info.get('images') or [])}", img


def check_civitai_link_fetch(mods, sample):
    url = f"https://civitai.com/models/{sample['model_id']}?modelVersionId={sample['version_id']}"
    link = mods["link_sources"].parse_link(url)
    found = mods["link_civitai"].fetch(link)
    if found.get("site") != "civitai" or not found.get("name"):
        raise RuntimeError("link_civitai returned incomplete record")
    if str(sample["version_id"]) not in (found.get("records") or {}):
        raise RuntimeError(f"version {sample['version_id']} missing from records")
    preview_url = ""
    for ver in found.get("versions") or []:
        images = ver.get("images") or []
        non_video = next((u for u in images if not str(u).lower().endswith((".mp4", ".webm"))), "")
        if non_video or images:
            preview_url = non_video or images[0]
            break
    if not preview_url:
        raise RuntimeError("no preview image URLs returned by link_civitai")
    desc = mods["civitai_client"].fetch_model_description(sample["model_id"])
    if not isinstance(desc, str):
        raise RuntimeError("fetch_model_description did not return str")
    return f"name={found['name'][:40]} versions={len(found.get('versions') or [])}", preview_url


def check_civitai_media(mods, raw_url: str, preview_url: str):
    """Download an original=true Civitai image with an API key set, plus a link_guard preview."""
    civitai_client = mods["civitai_client"]
    link_guard = mods["link_guard"]
    original_url = to_original_civitai_url(raw_url)
    prior_key = civitai_client.CIVITAI_API_KEY
    # Always keep a non-empty API key active during download_media() so any
    # regression that forwards Authorization to image.civitai.com / B2 fails with HTTP 401.
    civitai_client.CIVITAI_API_KEY = prior_key or "amb-canary-dummy-key"
    try:
        with tempfile.TemporaryDirectory(prefix="amb-live-civitai-") as tmp:
            saved = civitai_client.download_media(original_url, os.path.join(tmp, "cover"), max_retries=2)
            data = Path(saved).read_bytes()
    except Exception as exc:
        if "http:401" in str(exc):
            raise RuntimeError(f"{exc} (Authorization header may have leaked to media CDN)") from exc
        raise
    finally:
        civitai_client.CIVITAI_API_KEY = prior_key
    ext = link_guard.picture_type(data)
    if not ext or not data:
        raise RuntimeError(f"downloaded Civitai cover not recognized as media ({len(data)} B)")
    pic_bytes, pic_ext = link_guard.get_picture(preview_url or raw_url)
    if not pic_ext or not pic_bytes:
        raise RuntimeError("link_guard.get_picture returned empty media")
    return f"original={ext} ({len(data):,} B), preview={pic_ext} ({len(pic_bytes):,} B)", None


def check_modelscope(mods, url: str):
    link = mods["link_sources"].parse_link(url)
    if not link or link.get("site") != "modelscope" or link.get("error"):
        raise RuntimeError(f"invalid ModelScope URL: {url}")
    found = mods["link_modelscope"].fetch(link)
    if found.get("site") != "modelscope" or not found.get("name"):
        raise RuntimeError("link_modelscope returned incomplete record")
    cover_url = ""
    for ver in found.get("versions") or []:
        if ver.get("images"):
            cover_url = ver["images"][0]
            break
    if not cover_url:
        raise RuntimeError("no cover URL found on ModelScope model")
    data, ext = mods["link_guard"].get_picture(cover_url)
    if not ext or not data:
        raise RuntimeError("ModelScope cover not recognized as media")
    return f"name={found['name'][:40]} cover={ext} ({len(data):,} B)", None


def run_checks(mods=None, *, include_modelscope=True, soft_modelscope=False, modelscope_url=DEFAULT_MODELSCOPE_URL):
    """Run all live checks and return (exit_code, results)."""
    mods = mods or load_modules()
    env_key = os.environ.get("CIVITAI_API_KEY", "").strip()
    if env_key and not mods["civitai_client"].CIVITAI_API_KEY:
        mods["civitai_client"].CIVITAI_API_KEY = env_key

    results = []
    res, sample = _timed("civitai_discover", True, lambda: check_civitai_discover(mods))
    results.append(res)
    if sample:
        res_hash, by_hash_img = _timed("civitai_by_hash", True, lambda: check_civitai_by_hash(mods, sample))
        results.append(res_hash)
        res_link, preview_img = _timed("civitai_link_fetch", True, lambda: check_civitai_link_fetch(mods, sample))
        results.append(res_link)
        media_url = by_hash_img or sample["image_url"]
        res_media, _ = _timed(
            "civitai_media_cdn",
            True,
            lambda: check_civitai_media(mods, media_url, preview_img or sample["image_url"]),
        )
        results.append(res_media)

    if include_modelscope:
        res_ms, _ = _timed(
            "modelscope_link_and_cover",
            not soft_modelscope,
            lambda: check_modelscope(mods, modelscope_url),
        )
        results.append(res_ms)

    failed = any(item["status"] == "FAIL" for item in results)
    return (1 if failed else 0), results


def render_text(results) -> str:
    lines = ["AMB Live Site Check:"]
    for item in results:
        lines.append(f"  [{item['status']:4s}] {item['name']:26s} {item['ms']:5d} ms  {item['detail']}")
    return "\n".join(lines)


def render_markdown(results) -> str:
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    icons = {"PASS": "PASS", "WARN": "WARN", "FAIL": "FAIL"}
    lines = [
        "## AMB Live Site Check",
        "",
        f"Checked at `{now}`.",
        "",
        "| Status | Check | Time | Detail |",
        "| :--- | :--- | ---: | :--- |",
    ]
    for item in results:
        detail = item["detail"].replace("|", "\\|").replace("\n", " ")
        lines.append(f"| **{icons.get(item['status'], item['status'])}** | `{item['name']}` | {item['ms']} ms | {detail} |")
    if any(item["status"] == "FAIL" for item in results):
        lines.extend(["", "> One or more required live checks failed. Upstream API or CDN rules may have changed."])
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Live canary check for Civitai and ModelScope integration.")
    parser.add_argument("--civitai-only", action="store_true", help="Skip ModelScope checks.")
    parser.add_argument("--soft-modelscope", action="store_true", help="Treat ModelScope errors as WARN (exit 0).")
    parser.add_argument("--modelscope-url", default=os.environ.get("AMB_MODELSCOPE_URL") or DEFAULT_MODELSCOPE_URL)
    parser.add_argument("--json", action="store_true", dest="as_json", help="Print JSON output.")
    parser.add_argument("--summary-md", default=os.environ.get("GITHUB_STEP_SUMMARY", ""), help="Write Markdown summary.")
    args = parser.parse_args(argv)

    code, results = run_checks(
        include_modelscope=not args.civitai_only,
        soft_modelscope=args.soft_modelscope,
        modelscope_url=args.modelscope_url,
    )
    if args.summary_md:
        with open(args.summary_md, "a", encoding="utf-8") as handle:
            handle.write(render_markdown(results))
    if args.as_json:
        print(json.dumps({"ok": code == 0, "results": results}, ensure_ascii=False, indent=2))
    else:
        print(render_text(results))
    return code


if __name__ == "__main__":
    sys.exit(main())
