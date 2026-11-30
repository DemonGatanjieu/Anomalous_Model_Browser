import base64
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

from PIL import Image, PngImagePlugin

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import image_search, model_resolution


def _png(path, **texts):
    info = PngImagePlugin.PngInfo()
    for key, value in texts.items():
        info.add_text(key, value)
    Image.new('RGB', (4, 4)).save(path, pnginfo=info)


PROMPT = json.dumps({
    '3': {'class_type': 'KSampler', 'inputs': {'seed': 123456789, 'steps': 25, 'model': ['4', 0]}},
    '4': {'class_type': 'CheckpointLoaderSimple', 'inputs': {'ckpt_name': '2D_Anime\\MiaoMiao RealSkin.safetensors'}},
    '6': {'class_type': 'CLIPTextEncode', 'inputs': {'text': '1girl, 赛博朋克 city, neon'}},
})
WORKFLOW = json.dumps({'extra': {'anomalous_hashes': {
    '4_2D_Anime\\MiaoMiao RealSkin.safetensors': {'hash': '667B5E3BEDE5A2FD53BB6F0EA5B93A89453D6855FA2E5D95ACDE93CF543C4F7C', 'size': 1},
}}})


class ImageSearchTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / 'sub').mkdir()
        _png(self.root / 'a.png', prompt=PROMPT, workflow=WORKFLOW)
        _png(self.root / 'sub' / 'b.png', prompt=json.dumps({'1': {'class_type': 'CheckpointLoaderSimple', 'inputs': {'ckpt_name': 'renamed_copy.safetensors'}}}))
        _png(self.root / 'c.png', parameters='a cat in rain\nSteps: 20, Seed: 42, Model hash: abcdef1234, Model: dreamshaper')
        Image.new('RGB', (4, 4)).save(self.root / 'plain.jpg')
        self.images = [
            {'filename': 'a.png', 'subfolder': ''},
            {'filename': 'b.png', 'subfolder': 'sub'},
            {'filename': 'c.png', 'subfolder': ''},
            {'filename': 'plain.jpg', 'subfolder': ''},
        ]
        image_search._record_cache.clear()
        image_search._model_index.update(expires=0, entries={})
        patcher = mock.patch.object(model_resolution, 'collect_model_hash_index', return_value={
            'renamed_copy.safetensors': {'hash': '667b5e3bede5a2fd53bb6f0ea5b93a89453d6855fa2e5d95acde93cf543c4f7c'},
        })
        patcher.start()
        self.addCleanup(patcher.stop)

    def tearDown(self):
        self._tmp.cleanup()

    def names(self, query):
        return [image['filename'] for image in image_search.filter_images(str(self.root), self.images, query)]

    def test_power_lora_loader_rows_name_their_loras(self):
        prompt = json.dumps({'9': {'class_type': 'Power Lora Loader (rgthree)', 'inputs': {
            'PowerLoraLoaderHeaderWidget': {'type': 'PowerLoraLoaderHeaderWidget'},
            'lora_1': {'on': True, 'lora': 'Style\\ink wash.safetensors', 'strength': 0.8},
            'model': ['4', 0]}}})
        _png(self.root / 'd.png', prompt=prompt)
        record = image_search.build_record(str(self.root / 'd.png'))
        self.assertIn('style/ink wash.safetensors', record['models'])
        self.assertIn('ink wash.safetensors', record['models'])

    def test_prompt_text_models_and_seed(self):
        self.assertEqual(self.names('赛博朋克'), ['a.png'])
        self.assertEqual(self.names('miaomiao realskin'), ['a.png'], 'all terms must match')
        self.assertEqual(self.names('123456789'), ['a.png'])
        self.assertEqual(self.names('seed:123456789'), ['a.png'])
        self.assertEqual(self.names('neon cat'), [])

    def test_search_blocks_keep_phrases_whole(self):
        # A list is one phrase per block; a plain string still splits on spaces.
        self.assertEqual(self.names(['city, neon']), ['a.png'])
        self.assertEqual(self.names(['neon city']), [])
        self.assertEqual(self.names('neon city'), ['a.png'])
        self.assertEqual(self.names(['cat in  rain', 'Seed: 42']), ['c.png'])
        self.assertEqual(image_search.parse_query(['  A  b ', 'a b', '']), ['a b'])

    def test_a1111_parameters_and_file_names(self):
        self.assertEqual(self.names('cat'), ['c.png'])
        self.assertEqual(self.names('abcdef1234'), ['c.png'], 'A1111 model hash text')
        self.assertEqual(self.names('plain'), ['plain.jpg'])

    def test_batch_filename_hits_skip_metadata_and_mixed_terms_still_match(self):
        with mock.patch.object(image_search, "read_png_text", wraps=image_search.read_png_text) as read:
            self.assertEqual(self.names(".png"), ["a.png", "b.png", "c.png"])
            read.assert_not_called()
            self.assertEqual(self.names(["a.png", "city, neon"]), ["a.png"])
            self.assertEqual(read.call_count, 3)
            self.assertNotIn(str(self.root / "plain.jpg"), image_search._record_cache)

    def test_hash_matches_recorded_hashes_and_local_renamed_files(self):
        # a.png recorded the hash; b.png only names a local file whose scanned hash matches.
        self.assertEqual(self.names('667B5E3B'), ['a.png', 'b.png'])
        self.assertEqual(self.names('667b5e3bede5a2fd'), ['a.png', 'b.png'])
        self.assertEqual(self.names('deadbeef'), [])

    def test_foreign_metadata_preserves_readable_neighbors_in_search_and_detail(self):
        from api import mcp_tools
        prompt = json.loads(PROMPT)
        prompt["7"] = {"class_type": "Legacy", "inputs": ["unknown"]}
        prompt["8"] = {"class_type": {}, "inputs": {}}
        _png(self.root / "partial.png", prompt=json.dumps(prompt), workflow=json.dumps({"extra": [1]}))
        rows = self.images + [{"filename": "partial.png", "subfolder": ""}]
        found = image_search.filter_images(str(self.root), rows, "steps:25")
        self.assertEqual([i["filename"] for i in found], ["a.png", "partial.png"])
        with mock.patch.object(mcp_tools.folder_paths, "get_output_directory", return_value=str(self.root)), mock.patch.object(
                mcp_tools, "_kept_images", return_value=[]):
            info, _ = mcp_tools.get_image_info("partial.png")
        self.assertEqual(info["unreadable_nodes"], 2)
        self.assertEqual([n["id"] for n in info["nodes"]], ["3", "4", "6"])
        self.assertEqual(info["nodes"][0]["inputs"]["steps"], 25)

    def test_foreign_generation_text_round_trips_and_marks_incomplete_previews(self):
        from api import mcp_tools
        base = "two  spaces <lora:Ink:0.65>\nNegative prompt: fog\nSteps: 24"
        with mock.patch.object(mcp_tools.folder_paths, "get_output_directory", return_value=str(self.root)), mock.patch.object(
                mcp_tools, "_kept_images", return_value=[]):
            for size in (len(base), 4000, 4001):
                text = base.ljust(size, "x")
                _png(self.root / "forge.png", parameters=text)
                info, _ = mcp_tools.get_image_info("forge.png")
                self.assertEqual(info["parameters"], text[:4000])
                self.assertEqual(info.get("parameters_truncated", False), size > 4000)

    def test_mixed_gallery_attaches_only_pixels_and_keeps_missing_rows(self):
        from api import gallery_routes, mcp_tools
        with tempfile.TemporaryDirectory() as media:
            path = Path(media, "batch.png")
            meta = PngImagePlugin.PngInfo()
            meta.add_text("workflow", "attachment-only-canary")
            original = Image.new("RGBA", (20, 14), (10, 20, 30, 101))
            original.save(path, pnginfo=meta)
            source = path.read_bytes()
            original.save(Path(media, "batch.gif"))
            stale = Path(media, "batch-gone.png")
            stale.touch()
            gallery_routes._gallery_images(media, refresh=True)
            stale.unlink()
            with mock.patch.object(mcp_tools.folder_paths, "get_output_directory", return_value=media), mock.patch.object(
                    mcp_tools, "_kept_images", return_value=[]):
                page, pictures = mcp_tools.search_images("batch", with_pictures=True)
                info, detail = mcp_tools.get_image_info("batch.png", include_image=True)
                self.assertTrue(info["image_attached"])
                self.assertTrue(mcp_tools.get_image_info("batch.gif", include_image=True)[0]["image_attached"])
            self.assertEqual({row["image"]: row["attached"] for row in page["images"]},
                             {"batch.png": True, "batch.gif": True, stale.name: False})
            self.assertEqual(len(pictures), 2)
            for item in pictures + detail:
                data = base64.b64decode(item["data"])
                self.assertNotIn(b"attachment-only-canary", data)
                with Image.open(io.BytesIO(data)) as shown:
                    self.assertEqual((item["mimeType"], shown.format, shown.size), ("image/webp", "WEBP", (20, 14)))
                    self.assertNotIn("workflow", shown.info)
            with Image.open(io.BytesIO(base64.b64decode(detail[0]["data"]))) as shown:
                self.assertEqual(shown.convert("RGBA").tobytes(), original.tobytes())
            self.assertEqual(path.read_bytes(), source)

    def test_keeps_are_scoped_to_the_page_and_recover_from_an_index_error(self):
        from api import mcp_tools
        source = {"subfolder": "a", "filename": "same.png"}
        row = {**source, "combo": {"name": "right"}}
        other = {**row, "subfolder": "b", "combo": {"name": "wrong"}}
        with mock.patch.object(mcp_tools, "_kept_images", side_effect=[RuntimeError("unavailable"), [row, other]]) as read:
            self.assertEqual(mcp_tools._kept_lookup([]), {})
            read.assert_not_called()
            with self.assertLogs(mcp_tools.__name__, level="WARNING"):
                self.assertEqual(mcp_tools._kept_lookup([source]), {("a", "same.png"): {"combo": "right"}})
            self.assertEqual(read.call_args_list, [mock.call(source, warnings={}), mock.call()])

    def test_records_are_cached_by_mtime(self):
        self.names('cat')
        with mock.patch.object(image_search, 'build_record', side_effect=AssertionError('re-read')):
            images = [dict(image, mtime=(self.root / image['subfolder'] / image['filename']).stat().st_mtime)
                      for image in self.images]
            self.assertEqual([i['filename'] for i in image_search.filter_images(str(self.root), images, 'cat')], ['c.png'])

    def test_only_text_chunks_before_pixels_are_read(self):
        chunks = image_search.read_png_text(self.root / 'a.png')
        self.assertEqual(set(chunks), {'prompt', 'workflow'})
        self.assertIn('赛博朋克', json.loads(chunks['prompt'])['6']['inputs']['text'])


class ModelResolutionImportTests(unittest.TestCase):
    def test_model_scan_uses_model_extensions(self):
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, 'model.safetensors').write_bytes(b'x')
            Path(directory, 'notes.txt').write_text('x')
            with mock.patch.object(model_resolution.folder_paths, 'get_folder_paths', return_value=[directory]):
                candidates = model_resolution._collect_resolution_candidates(['checkpoints'])
        self.assertEqual([c['filename'] for c in candidates], ['model.safetensors'])


if __name__ == '__main__':
    unittest.main()
