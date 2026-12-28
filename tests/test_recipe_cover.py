"""A workflow's cover (api/recipes.py api_set_recipe_gallery_cover): a picture of output or one of the user's own, kept small with
the card, its values and versions as they were; what is no picture is refused and the cover stays."""
import asyncio
import base64
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import recipe_images, recipes  # noqa: E402


class Request:
    def __init__(self, body):
        self.body = body

    async def json(self):
        return self.body


def picture(color, size=(900, 300)):
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, "PNG")
    return out.getvalue()


def as_url(data):
    return "data:image/png;base64," + base64.b64encode(data).decode()


class Cover(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.cards, self.output = Path(temp.name, "cards"), Path(temp.name, "output")
        self.cards.mkdir()
        self.output.mkdir()
        for patch in (mock.patch.object(recipes, "get_recipes_dir", return_value=str(self.cards)),
                      mock.patch.object(recipe_images.folder_paths, "get_output_directory", return_value=str(self.output))):
            patch.start()
            self.addCleanup(patch.stop)
        self.workflow = {"nodes": [{"id": 1, "type": "KSampler", "widgets_values": [1]}], "links": []}
        (self.cards / "one.json").write_text(json.dumps({"name": "one", "workflow": self.workflow, "thumbnail": "data:image/png;base64,AA==", "timestamp": 1}), encoding="utf-8")

    def put(self, **body):
        answer = asyncio.run(recipes.api_set_recipe_gallery_cover(Request({"filename": "one.json", **body})))
        return answer.status, json.loads(answer.text)

    def card(self):
        return json.loads((self.cards / "one.json").read_text(encoding="utf-8"))

    def shown(self):
        with Image.open(self.cards / ".assets" / "one" / self.card()["presentation"]["cover_asset_id"]) as cover:
            return cover.format, cover.size, cover.convert("RGB").getpixel((5, 5))

    def test_from_the_gallery_then_from_the_computer(self):
        (self.output / "a.png").write_bytes(picture((200, 0, 0)))
        status, body = self.put(source_image={"type": "output", "filename": "a.png", "subfolder": ""})
        self.assertEqual((status, body["source_image"]["filename"], self.card()["source_image"]["filename"], self.card()["thumbnail"]), (200, "a.png", "a.png", None))
        kind, size, color = self.shown()
        self.assertEqual((kind, size, color[0] > 180), ("WEBP", (640, 213), True))
        status, body = self.put(image=as_url(picture((0, 0, 200), (300, 300))))
        self.assertEqual((status, body["source_image"], self.card()["source_image"]), (200, None, None), "no longer the picture of output")
        kind, size, color = self.shown()
        self.assertEqual((kind, size, color[2] > 180), ("WEBP", (300, 300), True))
        self.assertEqual(self.card()["workflow"], self.workflow)
        self.assertFalse((self.cards / ".history").exists(), "no new version")

    def test_what_is_no_picture_leaves_it(self):
        self.put(image=as_url(picture((0, 200, 0))))
        before = self.card()
        for body in ({}, {"image": "x"}, {"image": "data:image/png;base64,%%%"}, {"image": as_url(b"no picture")}, {"image": 5}, {"image": "data:text/html;base64,AA=="}):
            with self.subTest(body):
                self.assertEqual(self.put(**body)[0], 400)
        with mock.patch.object(recipe_images, "MAX_RECIPE_COVER_SOURCE_BYTES", 10):
            self.assertEqual(self.put(image=as_url(picture((0, 0, 0))))[0], 400, "too large")
        self.assertEqual(self.put(source_image={"type": "output", "filename": "gone.png", "subfolder": ""})[0], 404)
        self.assertEqual(self.card(), before)


if __name__ == "__main__":
    unittest.main()
