"""The quick search's model list in a few words (api/quick_index.py)."""

import asyncio
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import quick_index


def model(**fields):
    base = {"type": "loras", "path_idx": 0, "subfolder": "chars", "filename": "a.safetensors",
            "size_bytes": 10, "preview_url": "/anomalous/image?x", "metadata": {}}
    base.update(fields)
    return base


class CompactModelsTest(unittest.TestCase):
    def setUp(self):
        # Never the real veils file: what is hidden by hand is given per test.
        veils = patch.object(quick_index.media_veils, "state", return_value=quick_index.media_veils.EMPTY)
        self.veils = veils.start()
        self.addCleanup(veils.stop)

    def test_veil_marks_what_you_hid(self):
        self.veils.return_value = {"items": {"loras:0:chars/a.safetensors": "hide"}, "modelTags": {"style": "cover"}, "galleryTags": {"other": "hide"}}
        found = quick_index.compact_models([model(), model(filename="b.safetensors", metadata={"civitai_tags": ["Style"]}),
                                            model(filename="c.safetensors", metadata={"civitai_tags": ["Other"]})])
        self.assertEqual([entry["veil"] for entry in found], ["hide", "cover", ""])

    def test_names_base_and_words(self):
        found = quick_index.compact_models([model(metadata={
            "custom_name": " Ahri ", "name": "Ahri LoRA", "baseModel": "Illustrious",
            "trainedWords": ["ahri", "fox ears", "", "a", "b", "c", "d", "e"], "description": "long",
        })])
        self.assertEqual(found, [{
            "type": "loras", "path_idx": 0, "subfolder": "chars", "filename": "a.safetensors",
            "name": "Ahri", "civitai_name": "Ahri LoRA", "base": "Illustrious", "base_guess": "", "page": 0, "version": 0, "version_name": "",
            "words": ["ahri", "fox ears", "a", "b", "c", "d"], "preview_url": "/anomalous/image?x", "ai_name": "", "veil": "",
        }])

    def test_what_tells_one_file_under_two_names(self):
        kept = model(metadata={"hash": "AB" * 32, "site_file": "animaTile_v20.safetensors"})
        entry = quick_index.compact_models([kept], scan_state=True)[0]
        self.assertEqual((entry["sha256"], entry["size"], entry["site_file"]), ("ab" * 32, 10, "animaTile_v20.safetensors"))
        self.assertNotIn("sha256", quick_index.compact_models([kept])[0])

    def test_one_line_per_file_and_no_node_pack_files(self):
        found = quick_index.compact_models([
            model(type="unet", subfolder="", filename="flux.safetensors"),
            model(type="diffusion_models", subfolder="", filename="flux.safetensors"),
            model(type="custom_nodes", filename="pack.pt"),
            model(metadata={"trigger_words": "one word"}),
        ])
        self.assertEqual([item["type"] for item in found], ["unet", "loras"])
        self.assertEqual(found[1]["words"], ["one word"])

    def test_same_relative_path_in_different_model_folders(self):
        found = quick_index.compact_models([model(type="loras"), model(type="checkpoints")])
        self.assertEqual([item["type"] for item in found], ["loras", "checkpoints"])

    def test_scan_state_only_when_asked(self):
        scanned = model(metadata={"info_source": "civitai", "unmatched_reason": "", "scan_choice": "", "not_drawing": False})
        self.assertNotIn("scan", quick_index.compact_models([scanned])[0])
        self.assertEqual(quick_index.compact_models([scanned], scan_state=True)[0]["scan"],
                         {"info_source": "civitai", "unmatched_reason": "", "scan_choice": "", "not_drawing": False})

    def test_route_includes_scan_state_only_with_scan_query(self):
        scanned = model(metadata={"info_source": "civitai", "unmatched_reason": "", "scan_choice": "", "not_drawing": False})
        with patch.object(quick_index, "_collect_all_scan_models", return_value={"models": [scanned]}):
            plain = json.loads(asyncio.run(quick_index.api_quick_index(SimpleNamespace(query={}))).text)["models"][0]
            with_scan = json.loads(asyncio.run(quick_index.api_quick_index(SimpleNamespace(query={"scan": "1"}))).text)["models"][0]
        self.assertNotIn("scan", plain)
        self.assertEqual(with_scan["scan"]["info_source"], "civitai")


if __name__ == "__main__":
    unittest.main()
