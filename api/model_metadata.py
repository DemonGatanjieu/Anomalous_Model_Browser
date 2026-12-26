"""Model metadata, physical rename, deletion, and sidecar lifecycle."""

import asyncio
import json
import os
import re
import shutil

from aiohttp import web

try:
    from ..model_policies import is_physical_rename_protected
except ImportError:
    from model_policies import is_physical_rename_protected
from .model_constants import (
    CIVITAI_BACKUP_SUFFIXES, MEDIA_EXTENSIONS, PREVIEW_SUFFIXES, SIDECAR_SUFFIXES,
)
from .link_sources import saved_links, set_links, source_links
from .activity_log import ACTIVITY_DETAIL
from .lora_packs import clean_packs, follow_single_fields, packs_of, packs_text, prompt_weight, prompt_words, store_packs
from .metadata import get_metadata, model_edit_lock
from .trash import move_to_trash, trash_failure
from .utils import atomic_write_json
try:
    from ..model_identity import USER_INFO_SUFFIX, read_json
    from ..model_sidecars import drop_empty_hidden_dir, existing, is_civitai_cover, note_cover_hash, rename_model, sharing, target
except ImportError:
    from model_identity import USER_INFO_SUFFIX, read_json
    from model_sidecars import drop_empty_hidden_dir, existing, is_civitai_cover, note_cover_hash, rename_model, sharing, target
from .utils import model_file_within, require_filename, resolve_folder_subdir

def _first_existing_sidecar(base_path, suffixes):
    for suffix in suffixes:
        candidate = f"{base_path}{suffix}"
        if os.path.isfile(candidate):
            return candidate, suffix
    return None, None


def _reset_model_cover(base_path):
    """Restore a recoverable cover without destroying the only existing image. Civitai's picture
    kept aside becomes the cover again and is then noted as Civitai's instead of kept twice."""
    backup_path, backup_suffix = next(iter(existing(base_path, CIVITAI_BACKUP_SUFFIXES)), (None, None))
    original_path, _ = _first_existing_sidecar(base_path, MEDIA_EXTENSIONS)
    preview_paths = [
        f"{base_path}{suffix}"
        for suffix in PREVIEW_SUFFIXES
        if os.path.isfile(f"{base_path}{suffix}")
    ]

    if backup_path:
        media_ext = backup_suffix[len('.civitai_bak'):]
        restored_path = f"{base_path}.preview{media_ext}"
        temp_path = f"{restored_path}.anomalous_tmp"
        try:
            # Copy first. If the backup cannot be read, the active custom cover
            # remains untouched. os.replace then makes the actual restore atomic.
            shutil.copy2(backup_path, temp_path)
            os.replace(temp_path, restored_path)
            move_to_trash(*[path for path in preview_paths if path != restored_path])
            if note_cover_hash(base_path, restored_path):
                move_to_trash(backup_path)  # the cover is Civitai's picture now: no second copy
        except Exception as exc:
            try:
                if os.path.isfile(temp_path):
                    os.remove(temp_path)
            except OSError:
                pass
            return False, 'restore_failed', str(exc)
        return True, 'civitai_backup', None

    if any(is_civitai_cover(path, base_path, []) for path in preview_paths):
        return True, 'civitai_backup', None  # Civitai's picture is the cover already

    if original_path:
        try:
            move_to_trash(*preview_paths)
        except Exception as exc:
            return False, 'restore_failed', trash_failure(exc)
        return True, 'original_cover', None

    if preview_paths:
        # There is no recoverable source. Keep the current cover instead of
        # turning a harmless Reset click into irreversible image loss.
        return False, 'preserved_current', 'No Civitai backup or original cover exists.'

    return True, 'no_cover', None


async def api_delete_model(request):
    try:
        data = await request.json()
    except ValueError:
        data = None
    if not isinstance(data, dict):
        return web.json_response({"status": "error", "message": "Invalid request body"}, status=400)
    try:
        folder_type = data.get('type', 'checkpoints')
        subfolder = data.get('subfolder', '/')
        filename = data.get('filename', '')
        try:
            path_idx = int(data.get('path_idx', 0))
            filename = require_filename(filename)
            _, target_dir = await asyncio.to_thread(resolve_folder_subdir, folder_type, path_idx, subfolder)
            model_path = model_file_within(target_dir, filename)
        except (ValueError, KeyError, TypeError):
            return web.json_response({"status": "error", "message": "Invalid request parameters"}, status=400)
        if not os.path.isfile(model_path):
            return web.json_response({"status": "error", "message": "Model file not found"})
            
        base_name = os.path.splitext(filename)[0]
        # Sidecars are keyed by stem, not by the main model extension. If a
        # second real model shares this stem, preserve the shared sidecars for
        # the survivor instead of treating that model as cleanup debris.
        shared_stem_in_use = bool(sharing(model_path))
        sidecars = [] if shared_stem_in_use else [
            path for path, _ in existing(os.path.join(target_dir, base_name), SIDECAR_SUFFIXES)
        ]
        # The model and its covers and info go to the Recycle Bin together, or nothing moves.
        try:
            moved = move_to_trash(model_path, *sidecars)
        except Exception as e:
            return web.json_response({"status": "error", "message": trash_failure(e)})
        drop_empty_hidden_dir(target_dir)
        deleted_files = [os.path.basename(path) for path in moved]
        request[ACTIVITY_DETAIL] = {"files": deleted_files}

        # 前端期待的成功状态是 "success" 而不是 "ok"
        return web.json_response({
            "status": "success",
            "deleted": deleted_files,
            "sidecars_preserved": shared_stem_in_use,
        })
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        return web.json_response({"status": "error", "message": str(e)}, status=500)


def _is_web_link(text):
    return not text or (len(text) <= 2048 and re.fullmatch(r"https?://[^\s/]+\.\S+", text, re.IGNORECASE) is not None)


async def api_update_metadata(request):
    try:
        data = await request.json()
        return await asyncio.to_thread(_update_metadata, request, data)
    except Exception as e:
        return web.json_response({"status": "error", "message": str(e)})


def _update_metadata(request, data):
    with model_edit_lock:
        folder_type = data.get('type', 'checkpoints')
        subfolder = data.get('subfolder', '/')
        raw_filename = data.get('filename', '')
        custom_name = data.get('custom_name', '')
        custom_notes = data.get('custom_notes', '')
        custom_source_url = data.get('custom_source_url', None)
        physical_rename_requested = data.get('physical_rename', False)
        try:
            path_idx = int(data.get('path_idx', 0))
            # Older clients send a relative widget value in the filename field.
            relative = raw_filename.replace("\\", "/")
            if "/" in relative:
                if subfolder not in (None, "", "/") or relative.startswith("/"):
                    raise ValueError("Ambiguous model location")
                subfolder, relative = relative.rsplit("/", 1)
            filename = require_filename(relative)
            _, target_dir = resolve_folder_subdir(folder_type, path_idx, subfolder)
            file_path = model_file_within(target_dir, filename)
        except (ValueError, KeyError, TypeError, AttributeError):
            return web.json_response({"status": "error", "message": "Invalid model location"}, status=400)
        if not os.path.isfile(file_path):
            return web.json_response({"status": "error", "message": "Model not found"}, status=404)
        # A source link is opened from the page: a web address or nothing.
        if custom_source_url is not None and not _is_web_link(str(custom_source_url).strip()):
            return web.json_response({"status": "error", "message": "The source link must be an http(s) address."}, status=400)
        try:
            weight = prompt_weight(data.get('prompt_weight'))
            packs = clean_packs(data['prompt_packs']) if 'prompt_packs' in data else None
        except ValueError:
            return web.json_response({"status": "error", "message": "The recommended weight must be a number from -10 to 10."}, status=400)

        physical_rename_skipped = physical_rename_requested and is_physical_rename_protected(
            folder_type=folder_type,
            folder_path=target_dir,
        )
        physical_rename = physical_rename_requested and not physical_rename_skipped
            
        base_name = os.path.splitext(file_path)[0]
        model_ext = os.path.splitext(file_path)[1]
        # The user's edits have a file of their own (<model>.anomalous.json): a scan never
        # writes it, and other tools that rewrite .civitai.info cannot lose them.
        user_file = target(base_name, USER_INFO_SUFFIX)
        if os.path.exists(user_file) and read_json(user_file) is None:
            return web.json_response({"status": "error", "message": f"{os.path.basename(user_file)} is unreadable; nothing was changed."})
        user_data = read_json(user_file) or {"format": 1}
        before = get_metadata(file_path)  # what was shown, for the activity log
        packs_before = packs_of(user_data)
        if 'custom_name' in data:
            user_data["custom_name"] = str(custom_name)
        if 'custom_notes' in data:
            user_data["custom_notes"] = str(custom_notes)
        if "source_urls" in data or custom_source_url is not None:
            try:
                if "source_urls" in data:
                    if not isinstance(data["source_urls"], list) or len(data["source_urls"]) > 64:
                        raise ValueError("Too many source links")
                    links = source_links(data["source_urls"])
                else:
                    previous = saved_links(before)
                    links = source_links([str(custom_source_url)] + (previous if custom_source_url else previous[1:]))
                set_links(user_data, links)
            except ValueError:
                return web.json_response({"status": "error", "message": "Invalid source links"}, status=400)
        if 'ai_note' in data:
            user_data["ai_note"] = str(data['ai_note']).strip()[:300]
        if 'prompt_words' in data:
            user_data["prompt_words"] = prompt_words(data['prompt_words'])
        if 'prompt_weight' in data:
            if weight is None:
                user_data.pop("prompt_weight", None)
            else:
                user_data["prompt_weight"] = weight
        if packs is not None:  # the word packs, managed in Current node: the list wins over the single fields
            store_packs(user_data, packs)
        elif 'prompt_words' in data or 'prompt_weight' in data:
            follow_single_fields(user_data)
        
        # The file first, with its side files: a name in use, or a file ComfyUI holds, changes nothing at all.
        new_filename = filename
        undo_rename = None
        if physical_rename and custom_name:
            safe_name = re.sub(r'[<>:"/\\|?*]', '_', custom_name).strip(' .')
            if not safe_name:
                return web.json_response({"status": "error", "message": "The physical filename cannot be empty."}, status=400)
            new_filename = f"{safe_name}{model_ext}"
        if new_filename != filename:
            base_name = os.path.join(target_dir, safe_name)
            try:
                undo_rename = rename_model(file_path, base_name + model_ext)
            except FileExistsError as error:
                taken = os.path.basename(error.filename or new_filename)
                return web.json_response({"status": "error", "code": "name_taken", "file": taken,
                                          "message": f"{taken} is there already; the file was not renamed and nothing was saved."})
            user_file = target(base_name, USER_INFO_SUFFIX)

        reset_cover = data.get('reset_cover', False)
        cover_reset = None
        cover_reset_source = None
        cover_reset_warning = None
        try:
            if reset_cover:
                cover_reset, cover_reset_source, cover_reset_warning = _reset_model_cover(base_name)
            atomic_write_json(user_file, user_data)
        except Exception:
            if undo_rename:
                undo_rename()
            raise

        sent = [key for key in ("custom_name", "custom_notes", "ai_note", "prompt_words") if key in data]
        sent += ["source_url"] if custom_source_url is not None else []
        fields = [{"field": key, "before": before.get(key) or "", "after": user_data[key]}
                  for key in sent if user_data[key] != (before.get(key) or "")]
        if 'prompt_weight' in data and user_data.get("prompt_weight") != before.get("prompt_weight"):
            fields.append({"field": "prompt_weight", "before": before.get("prompt_weight"), "after": user_data.get("prompt_weight")})
        if packs is not None and packs_of(user_data) != packs_before:
            fields.append({"field": "prompt_packs", "before": packs_text(packs_before), "after": packs_text(packs_of(user_data))})
        if new_filename != filename:
            fields.append({"field": "filename", "before": filename, "after": new_filename})
        request[ACTIVITY_DETAIL] = {"fields": fields}
        response_data = {
            "status": "success",
            "new_filename": new_filename,
            "physical_rename_skipped": physical_rename_skipped,
        }
        if packs is not None:
            response_data["prompt_packs"] = packs_of(user_data)
        if reset_cover:
            response_data.update({
                "cover_reset": cover_reset,
                "cover_reset_source": cover_reset_source,
                "cover_reset_warning": cover_reset_warning,
            })
        return web.json_response(response_data)
