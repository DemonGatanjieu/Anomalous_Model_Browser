"""Tags to offer on the 「隐藏和模糊」 page: first those of what you already hid or blurred one by one (a
model's Civitai tags, your tags on a picture), then the most common across the model library and your
pictures. Tags already hidden or blurred are left out. Read when the page asks; nothing is kept."""
import asyncio
from collections import Counter
import os

from aiohttp import web
import folder_paths

from . import media_ratings, media_veils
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


def suggestions():
    current = media_veils.state()
    marks = media_ratings.marks()
    near, common = _Tally(), _Tally()
    for item_id in current["items"]:
        try:
            near.add(_picture_tags(item_id, marks) if item_id.startswith("output:") else _model_tags(item_id))
        except (OSError, ValueError, KeyError, TypeError):
            continue  # moved or gone: nothing to offer from it
    seen = set()
    for _type, _idx, _base, file_path in _iter_search_models():
        real = os.path.realpath(file_path)  # folders registered twice count once
        if real not in seen:
            seen.add(real)
            common.add(get_metadata(file_path).get("civitai_tags"))
    for _stamp, _rating, tags in marks.values():
        common.add(tags)
    veiled = set(current["tags"])
    first = near.ranked(veiled)
    return {"near": first, "common": common.ranked(veiled | {media_veils.tag_key(tag) for tag, _n in first})}


async def api_veil_tags(request):
    return web.json_response(await asyncio.to_thread(suggestions), headers={"Cache-Control": "no-store"})
