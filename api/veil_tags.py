"""Model rules get only normalized Civitai tags. The 「隐藏和模糊」 page first offers those of what you already hid or blurred one by one (a
model's Civitai tags, your tags on a picture), then the most common across the model library and your
pictures. Tags already hidden or blurred are left out. Read when the page asks; nothing is kept."""
import asyncio
from collections import Counter
import os

from aiohttp import web
import folder_paths

from . import local_guard, media_ratings, media_veils, rating_rules
from .metadata import get_metadata
from .model_catalog import _iter_search_models
from .path_utils import model_file_within, resolve_folder_subdir, resolve_within

LIMIT = 60  # each list; the page shows the first few and grows in place


class _Tally:
    """Counts tags case-folded, showing each as first written."""

    def __init__(self):
        self.counts, self.names = Counter(), {}

    def add(self, tags):
        for tag in tags or ():
            if isinstance(tag, str) and (key := media_veils.tag_key(tag)):
                self.counts[key] += 1
                self.names.setdefault(key, tag.strip())

    def ranked(self, skip):
        return [[self.names[key], n] for key, n in self.counts.most_common() if key not in skip][:LIMIT]


def _model_tags(model_id):
    folder_type, path_idx, rel = model_id.split(":", 2)
    subfolder, filename = os.path.split(rel)
    _base, folder = resolve_folder_subdir(folder_type, int(path_idx), "/" + subfolder)
    return get_metadata(model_file_within(folder, filename)).get("civitai_tags")


def _picture_tags(item_id, marks):
    path = resolve_within(folder_paths.get_output_directory(), item_id.partition(":")[2])
    mark = marks.get(media_ratings.key(path))
    return mark[2] if mark and mark[0] == media_ratings.stamp(os.stat(path)) else ()


def _common_models(*, rules=False):
    common = _Tally()
    seen = set()
    for _type, _idx, _base, file_path in _iter_search_models():
        real = os.path.realpath(file_path)  # folders registered twice count once
        if real in seen:
            continue
        seen.add(real)
        tags = get_metadata(file_path).get("civitai_tags") or ()
        if rules:
            tags = {rating_rules.normalize(t) for t in tags if isinstance(t, str)}
            tags = sorted(t for t in tags if t and len(t) <= 96 and "," not in t)
        common.add(tags)
    return common


def suggestions(models_only=False):
    if models_only:
        return {"common": _common_models(rules=True).ranked(set())}
    current = media_veils.state()
    marks = media_ratings.marks()
    near, common = _Tally(), _common_models()
    for item_id in current["items"]:
        try:
            near.add(_picture_tags(item_id, marks) if item_id.startswith("output:") else _model_tags(item_id))
        except (OSError, ValueError, KeyError, TypeError):
            continue  # moved or gone: nothing to offer from it
    for _stamp, _rating, tags in marks.values():
        common.add(tags)
    veiled = set(current["tags"])
    first = near.ranked(veiled)
    return {"near": first, "common": common.ranked(veiled | {media_veils.tag_key(tag) for tag, _n in first})}


async def api_veil_tags(request):
    models_only = request.query.get("scope") == "models"
    if models_only and not local_guard.is_local(request):
        return local_guard.refusal()
    return web.json_response(await asyncio.to_thread(suggestions, models_only), headers={"Cache-Control": "no-store"})
