"""Model preview lookup and bounded custom-cover operations."""

import asyncio
import os
import shutil
import threading
import urllib.parse

from aiohttp import web
import folder_paths

from .model_constants import MEDIA_EXTENSIONS, PREVIEW_SUFFIXES
try:
    from ..model_sidecars import backups, is_civitai_cover, note_cover_hash, target as sidecar_target
except ImportError:
    from model_sidecars import backups, is_civitai_cover, note_cover_hash, target as sidecar_target
from .path_utils import file_creation, rename_new
from .utils import model_file_within, require_filename, resolve_folder_subdir, resolve_within

def _cache_token(file_path):
    try:
        return os.stat(file_path).st_mtime_ns
    except OSError:
        return 0


_cover_publish = threading.Lock()


def _publish_cover(base, dest, staged, *, from_site=False, replace_custom=False, rating=None):
    """Preserve each active preview before claiming its name; competing saves serialize here."""
    folder = os.path.dirname(base)
    with _cover_publish:
        if from_site and not replace_custom:
            shown = next((base + s for s in PREVIEW_SUFFIXES + MEDIA_EXTENSIONS if os.path.isfile(base + s)), None)
            if shown and not is_civitai_cover(shown, base):
                return False
        covers = [base + suffix for suffix in PREVIEW_SUFFIXES if os.path.lexists(base + suffix)]
        if any(os.path.islink(path) or not os.path.isfile(path) for path in covers):
            raise ValueError("Cannot replace a linked or non-file cover")
        civitai = None if backups(base) else next((p for p in covers if is_civitai_cover(p, base, [])), None)
        recovery = None
        moved = []
        try:
            for old in covers:
                if old == civitai:
                    saved = sidecar_target(base, '.civitai_bak' + os.path.splitext(old)[1])
                    saved = resolve_within(folder, os.path.relpath(saved, folder))
                else:
                    if recovery is None:
                        store = resolve_within(folder, '.amb', 'amb-next-covers')
                        file_creation.ensure_directory(store)
                        recovery = file_creation.mkdtemp(prefix='previous-', dir=store)
                    saved = os.path.join(recovery, os.path.basename(old))
                rename_new(old, saved)
                moved.append((old, saved))
            rename_new(staged, dest)
            if from_site:
                try:
                    note_cover_hash(base, dest)
                except (ValueError, OSError):
                    os.replace(dest, staged)
                    raise
            if rating:
                from .media_ratings import remember_cover
                remember_cover(dest, rating)
        except (OSError, ValueError):
            for old, saved in reversed(moved):
                rename_new(saved, old)
            raise
        finally:
            if recovery and not os.listdir(recovery):
                os.rmdir(recovery)
        return True


async def _handle_custom_cover(target_dir, filename, save_func, source_ext='.png'):
    base = os.path.join(target_dir, os.path.splitext(filename)[0])
    dest = base + (source_ext if source_ext.startswith('.preview.') else '.preview' + source_ext)
    fd, staged = file_creation.mkstemp(prefix='.amb-next-cover-', suffix='.part', dir=target_dir)
    os.close(fd)
    try:
        rating = await save_func(staged)
        await asyncio.to_thread(_publish_cover, base, dest, staged, rating=rating)
    finally:
        if os.path.exists(staged):
            os.remove(staged)


def _cover_target(data):
    index = data.get('path_idx', 0)
    if isinstance(index, str) and index.isascii() and index.isdecimal():
        index = int(index)
    if type(index) is not int:
        raise ValueError("Invalid model root")
    _, directory = resolve_folder_subdir(data.get('type', 'checkpoints'), index, data.get('subfolder', '/'))
    filename = require_filename(data.get('filename'))
    if not os.path.isfile(model_file_within(directory, filename)):
        raise FileNotFoundError(filename)
    return directory, filename


async def api_set_custom_cover(request):
    try:
        data = await request.json()
        if not isinstance(data, dict):
            return web.json_response({"status": "error", "message": "Expected a cover request"}, status=400)
        try:
            target_dir, filename = await asyncio.to_thread(_cover_target, data)
            source_image = data.get('source_image', '')
            output_dir = folder_paths.get_output_directory()
            src_path = resolve_within(output_dir, source_image)
        except FileNotFoundError:
            return web.json_response({"status": "error", "message": "Model not found"}, status=404)
        except (ValueError, KeyError, TypeError):
            return web.json_response({"status": "error", "message": "Invalid request parameters"}, status=400)
        if not os.path.isfile(src_path):
            return web.json_response({"status": "error", "message": "Source image not found in output directory"}, status=404)
            
        source_ext = os.path.splitext(src_path)[1].lower()
        if source_ext not in {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.mp4', '.webm', '.mov', '.avi'}:
            return web.json_response({"status": "error", "message": "Unsupported cover format"}, status=415)
            
        def copy_marked(dest_path):
            from .media_ratings import source_rating, stamp
            before = stamp(os.stat(src_path))
            rating = source_rating(src_path)
            shutil.copy2(src_path, dest_path)
            if before != stamp(os.stat(src_path)):
                raise ValueError("Source changed during cover copy")
            return rating

        async def save_copy(dest_path):
            return await asyncio.to_thread(copy_marked, dest_path)

        await _handle_custom_cover(target_dir, filename, save_copy, source_ext)
        
        return web.json_response({"status": "success"})
    except Exception as e:
        return web.json_response({"status": "error", "message": str(e)})


async def api_upload_custom_cover(request):
    try:
        data = await request.post()
        image_field = data.get('image')
        try:
            target_dir, filename = await asyncio.to_thread(_cover_target, data)
        except FileNotFoundError:
            return web.json_response({"status": "error", "message": "Model not found"}, status=404)
        except (ValueError, KeyError, TypeError):
            return web.json_response({"status": "error", "message": "Invalid model location"}, status=400)
        if image_field is None:
            return web.json_response({"status": "error", "message": "Image is required"}, status=400)
        
        image_data = image_field.file.read()
        if len(image_data) > 100 * 1024 * 1024:
            return web.json_response({"status": "error", "message": "Cover file is too large"}, status=413)
        
        upload_filename = image_field.filename
        source_ext = os.path.splitext(upload_filename)[1].lower()
        if source_ext not in {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.mp4', '.webm', '.mov', '.avi'}:
            return web.json_response({"status": "error", "message": "Unsupported cover format"}, status=415)
        
        async def save_upload(dest_path):
            def write_file():
                with open(dest_path, 'wb') as f:
                    f.write(image_data)
            import asyncio
            await asyncio.to_thread(write_file)
            
        await _handle_custom_cover(target_dir, filename, save_upload, source_ext)
        
        return web.json_response({"status": "success"})
    except Exception as e:
        return web.json_response({"status": "error", "message": str(e)})


def _preview_url_for_model(folder_type, path_idx, base_dir, file_path):
    root = os.path.dirname(file_path)
    filename = os.path.basename(file_path)
    base_name = os.path.splitext(filename)[0]
    preview_file = next(
        (
            base_name + suffix
            for suffix in PREVIEW_SUFFIXES + MEDIA_EXTENSIONS
            if os.path.isfile(os.path.join(root, base_name + suffix))
        ),
        None,
    )
    if not preview_file:
        return ""
    return _media_url(folder_type, path_idx, base_dir, os.path.join(root, preview_file))


def _media_url(folder_type, path_idx, base_dir, media_path):
    """The /anomalous/image URL of a file beside a model, with a token that changes with it."""
    rel_subfolder = os.path.relpath(os.path.dirname(media_path), base_dir)
    if rel_subfolder == '.':
        rel_subfolder = '/'
    q_type = urllib.parse.quote(folder_type)
    q_idx = str(path_idx)
    q_sub = urllib.parse.quote(rel_subfolder)
    q_file = urllib.parse.quote(os.path.basename(media_path))
    version = _cache_token(media_path)
    return f"/anomalous/image?type={q_type}&path_idx={q_idx}&subfolder={q_sub}&filename={q_file}&t={version}"


def _model_covers(folder_type, path_idx, base_dir, file_path):
    """Civitai's own image kept aside (<model>.civitai_bak.*, beside or in .amb) as a URL, or "",
    and whether the cover shown is another picture (the user's), not Civitai's (model_sidecars)."""
    base = os.path.splitext(file_path)[0]
    kept = backups(base)
    saved = kept[0] if kept else ""
    shown = next((base + suffix for suffix in PREVIEW_SUFFIXES + MEDIA_EXTENSIONS if os.path.isfile(base + suffix)), "")
    custom = bool(shown) and not is_civitai_cover(shown, base, kept)
    return {"civitai": _media_url(folder_type, path_idx, base_dir, saved) if saved else "", "custom": custom}


async def api_model_covers(request):
    """GET /anomalous/model_covers?type&path_idx&subfolder&filename - for the model editor: the
    Civitai cover it can bring back, and whether the one shown is the user's."""
    try:
        folder_type = request.query.get('type', '')
        path_idx = int(request.query.get('path_idx', 0))
        filename = require_filename(request.query.get('filename', ''))
        base_dir, target_dir = await asyncio.to_thread(resolve_folder_subdir, folder_type, path_idx, request.query.get('subfolder', '/'))
        file_path = model_file_within(target_dir, filename)
    except (ValueError, KeyError, TypeError):
        return web.json_response({"error": "Invalid model location"}, status=400)
    if not os.path.isfile(file_path):
        return web.json_response({"error": "Model not found"}, status=404)
    return web.json_response(await asyncio.to_thread(_model_covers, folder_type, path_idx, base_dir, file_path))
