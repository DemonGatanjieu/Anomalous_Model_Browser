"""Exercise the history route, including ComfyUI's filesystem boundary and its legacy URL shape."""
from contextlib import ExitStack
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlencode, urlsplit

from aiohttp.test_utils import make_mocked_request
from PIL import Image, PngImagePlugin

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import evolution_engine, model_history

# The native tests need a release build the host would use: an old build is skipped (Python answers then), not failed.
NATIVE = evolution_engine.probe(evolution_engine.ENGINE)[0] == "ready"


async def request(query):
    return await model_history.api_get_model_images(make_mocked_request("GET", "/anomalous/model_images?" + query))


class ModelHistoryTests(unittest.IsolatedAsyncioTestCase):
    def test_saved_paths_accept_only_output_pngs_and_bound_large_receipts(self):
        def receipt(*images):
            return {"job-1": {"node": {"images": list(images)}, "text": {"images": 7}}}
        image = {"type": "output", "filename": "one.png", "subfolder": "nested\\inside"}
        mixed = receipt(image, image, dict(image, type="temp"), dict(image, filename="no.jpg"),
                        dict(image, subfolder="../outside"), dict(image, filename="/outside.png"))
        self.assertEqual(model_history.saved_jobs(mixed), [{"id": "job-1", "paths": ["nested/inside/one.png"]}])
        many = receipt(*(dict(image, filename=f"{i}.png") for i in range(129)))
        self.assertEqual(model_history.saved_jobs(many), [{"id": "job-1", "paths": None}])

    async def test_invalid_request_and_missing_release(self):
        for query in ("limit=201", "model_name=x&offset=-1", "model_name=%00", "refresh=please", "filter=%00", "filter=" + "x" * 513,
                      "after=abc", "before=1:", "after=9223372036854775808:x", "after=1:a&before=1:b",
                      "before=1:a&before=1:b", "after=1:a&offset=1", "after=1:%00"):
            self.assertEqual((await request(query)).status, 400)
        with tempfile.TemporaryDirectory() as scratch, patch.object(evolution_engine, "ENGINE", Path(scratch) / "missing"), \
                patch.object(model_history.folder_paths, "get_output_directory", return_value=scratch):
            response = await request("model_name=sample.gguf")
            self.assertEqual(response.status, 200)
            self.assertEqual(json.loads(response.body)["images"], [])

    @unittest.skipUnless(NATIVE, "build a compatible release engine for native integration")
    async def test_release_reads_output_only_and_preserves_nested_original_url(self):
        with tempfile.TemporaryDirectory() as scratch, ExitStack() as host:
            host.callback(evolution_engine.engine_worker.close)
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

    @unittest.skipUnless(NATIVE, "build a compatible release engine for native integration")
    async def test_neighbors_survive_inserts_tied_timestamps_and_a_removed_boundary(self):
        with tempfile.TemporaryDirectory() as scratch, ExitStack() as host:
            host.callback(evolution_engine.engine_worker.close)
            output = Path(scratch) / "output"
            group = output / "组 & %"
            group.mkdir(parents=True)
            meta = PngImagePlugin.PngInfo()
            meta.add_text("prompt", json.dumps({"1": {"class_type": "Loader", "inputs": {"ckpt_name": "a.gguf"}}}))
            stamp = 1_700_000_000_000_000_100

            def save(path, ns=stamp):
                Image.new("RGB", (2, 2)).save(path, pnginfo=meta)
                os.utime(path, ns=(ns, ns))

            async def page(**query):
                response = await request(urlencode(dict(model_name="a.gguf", filter=group.name, limit=2, **query)))
                self.assertEqual(response.status, 200, response.body)
                return json.loads(response.body)

            for name in ["a", "b", "c", "d"]:
                save(group / (name + ".png"))
            save(output / "unrelated.png")
            with patch.object(model_history.folder_paths, "get_output_directory", return_value=str(output)), \
                    patch.object(model_history.folder_paths, "get_user_directory", return_value=scratch):
                initial = await page()
                edge = initial["bounds"][1]
                self.assertEqual(edge, f"{(group / 'c.png').stat().st_mtime_ns}:{group.name}/c.png")
                save(group / "new.png", stamp + 10_000)
                (group / "c.png").unlink()
                # Insert another tied filename above the removed boundary.
                save(group / "cc.png")
                older = await page(after=edge, refresh=1)
                self.assertEqual((older["start"], older["total"]), (3, 5))
                self.assertEqual([i["filename"] for i in older["images"]], ["b.png", "a.png"])
                newer = await page(before=older["bounds"][0])
                self.assertEqual((newer["start"], newer["total"]), (1, 5))
                self.assertEqual([i["filename"] for i in newer["images"]], ["d.png", "cc.png"])
                first = await page(before=newer["bounds"][0])
                self.assertEqual((first["start"], len(first["images"])), (0, 1))
                self.assertFalse((await page(before=first["bounds"][0]))["images"])
                self.assertFalse((await page(after=older["bounds"][1]))["images"])
