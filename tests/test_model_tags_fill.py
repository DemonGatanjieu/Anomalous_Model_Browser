"""Fetching the Civitai tags of models scanned before AMB kept them: one request per model page, written
into the scan record, never for unmatched or already-asked models. Stand-in folders; no network."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from api import metadata, model_tags_fill as fill
from model_identity import civitai_tags_unasked


class FillTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        records = {
            "a": {"id": 1, "modelId": 7, "model": {"name": "Ink"}},   # never asked
            "b": {"id": 2, "modelId": 7, "model": {"name": "Ink"}},   # another version, same page
            "c": {"id": 3, "modelId": 8, "model": {"tags": ["kept"]}},  # asked already
            "d": {"id": -1, "modelId": 9},                            # Civitai did not know it
            "e": {"id": 5, "modelId": 10},                            # its page will not answer
        }
        self.models = []
        for name, record in records.items():
            (self.root / f"{name}.safetensors").write_bytes(b"x")
            (self.root / f"{name}.info").write_text(json.dumps(record), encoding="utf-8")
            self.models.append(("loras", 0, str(self.root), str(self.root / f"{name}.safetensors")))
        context = patch.object(fill, "_iter_search_models", return_value=self.models)
        context.start()
        self.addCleanup(context.stop)
        context = patch.object(fill, "_allowed_folder_types", side_effect=lambda types: ["loras"] if types == ["loras"] else [])
        context.start()
        self.addCleanup(context.stop)

    def record(self, name):
        return json.loads((self.root / f"{name}.info").read_text(encoding="utf-8"))

    def test_unasked(self):
        self.assertTrue(civitai_tags_unasked({"id": 1, "modelId": 7, "model": {}}))
        self.assertFalse(civitai_tags_unasked({"id": 1, "modelId": 7, "model": {"tags": []}}))  # asked, none
        self.assertFalse(civitai_tags_unasked({"id": -1, "modelId": 7}))
        self.assertFalse(civitai_tags_unasked({"id": 1, "modelId": 7, "anomalous_link": {"site": "modelscope"}}))
        self.assertEqual(sorted(fill.waiting("loras")), ["10", "7"])

    def test_fill_asks_each_page_once_and_keeps_the_record(self):
        pages = {"7": {"tags": ["Style", "anime", "Style"]}, "10": {}}
        with patch.object(fill, "fetch_model_page", side_effect=lambda page: pages[page]) as fetch:
            result = fill.fill("loras")
        self.assertEqual(sorted(call.args[0] for call in fetch.call_args_list), ["10", "7"])
        self.assertEqual(result, {"filled": 2, "failed": ["10"], "left": 0})
        for name in "ab":
            self.assertEqual(self.record(name)["model"], {"name": "Ink", "tags": ["Style", "anime"]})
        self.assertEqual(self.record("c")["model"]["tags"], ["kept"])
        self.assertNotIn("model", self.record("d"))
        self.assertFalse(civitai_tags_unasked(self.record("a")))
        # The page that failed is asked again later, unless this round skips it.
        self.assertEqual(list(fill.waiting("loras")), ["10"])
        with patch.object(fill, "fetch_model_page", side_effect=AssertionError("asked")):
            self.assertEqual(fill.fill("loras", skip={"10"}), {"filled": 0, "failed": [], "left": 0})
        # A page with no tags is noted as asked.
        with patch.object(fill, "fetch_model_page", return_value={"tags": []}):
            fill.fill("loras")
        self.assertEqual(self.record("e")["model"], {"tags": []})
        self.assertEqual(fill.waiting("loras"), {})

    def test_metadata_says_what_the_tag_row_needs(self):
        found = metadata.get_metadata(str(self.root / "a.safetensors"))
        self.assertTrue(found.get("civitai_tags_unasked"))
        self.assertNotIn("civitai_tags_unasked", metadata.get_metadata(str(self.root / "c.safetensors")))
        self.assertNotIn("civitai_tags_unasked", metadata.get_metadata(str(self.root / "d.safetensors")))


if __name__ == "__main__":
    unittest.main()
