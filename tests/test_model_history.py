"""Exercise the history route, including ComfyUI's filesystem boundary and its legacy URL shape."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from aiohttp.test_utils import make_mocked_request
from PIL import Image, PngImagePlugin

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import model_history


async def request(query):
    return await model_history.api_get_model_images(make_mocked_request("GET", "/anomalous/model_images?" + query))


class ModelHistoryTests(unittest.IsolatedAsyncioTestCase):
    async def test_invalid_request_and_missing_release(self):
        for query in ("limit=201", "model_name=x&offset=-1", "model_name=%00", "refresh=please", "filter=%00", "filter=" + "x" * 513):
            self.assertEqual((await request(query)).status, 400)
        with tempfile.TemporaryDirectory() as scratch, patch.object(model_history, "ENGINE", Path(scratch) / "missing"):
            response = await request("model_name=sample.gguf")
            self.assertEqual(response.status, 503)
            self.assertEqual(json.loads(response.body)["code"], "engine_missing")

    @unittest.skipUnless(model_history.ENGINE.is_file(), "build the release engine for native integration")
    async def test_release_reads_output_only_and_preserves_nested_original_url(self):
        with tempfile.TemporaryDirectory() as scratch:
            output, user = Path(scratch) / "outputs", Path(scratch) / "user"
            folder = output / "nested" / "第二层"
            folder.mkdir(parents=True)
            info = PngImagePlugin.PngInfo()
            info.add_text("prompt", json.dumps({"4": {"class_type": "CheckpointLoaderSimple",
                                                       "inputs": {"ckpt_name": "folder/MODEL.gguf"}}}), zip=True)
            pic = folder / "红 & #1.png"
            Image.new("RGB", (4, 4)).save(pic, pnginfo=info)
            before = pic.read_bytes()
            with patch.object(model_history.folder_paths, "get_output_directory", return_value=str(output)), \
                    patch.object(model_history.folder_paths, "get_user_directory", return_value=str(user)):
                response = await request("model_name=folder%5Cmodel.gguf")
                self.assertEqual(response.status, 200)
                row = json.loads(response.body)["images"][0]
                uri = urlsplit(row["url"])
                self.assertEqual(uri.path, "/view")
                self.assertEqual(parse_qs(uri.query), {"type": ["output"], "filename": [pic.name],
                                                       "subfolder": ["nested/第二层"]})
                filtered = await request("model_name=model.gguf&filter=nESTed%2F%E7%AC%AC%E4%BA%8C%E5%B1%82")
                self.assertEqual(json.loads(filtered.body)["total"], 1)
                wildcard = await request("model_name=model.gguf&filter=%25")
                self.assertEqual(json.loads(wildcard.body)["total"], 0)
                warm = await request("model_name=model.gguf&limit=1&offset=1")
                self.assertEqual(json.loads(warm.body)["images"], [])
                self.assertEqual(json.loads(warm.body)["parsed"], 0)
            self.assertEqual(pic.read_bytes(), before)
            self.assertEqual(list(output.rglob("*.sqlite")), [])
            self.assertEqual(len(list((user / "amb-next" / "model-history-v1").glob("*.sqlite"))), 1)
