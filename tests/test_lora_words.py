"""A LoRA's word pack and recommended weight: kept in the user's layer by the model editor, read back
with the metadata (models saved before have neither), refused when not a number, and what the AI's
add_lora and get_model are told first."""
import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

import isolated_layout  # noqa: F401 - side files beside the model, whatever this computer chose

from api import metadata as metadata_module, model_guide, model_metadata
from api.metadata import get_metadata


class Request(dict):
    def __init__(self, body):
        super().__init__()
        self.body = body

    async def json(self):
        return self.body


class LoraWordsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.dir = Path(self.temp.name)
        self.model = self.dir / "m.safetensors"
        self.model.write_bytes(b"model")
        self.user = self.dir / "m.anomalous.json"
        metadata_module.clear_metadata_cache()

    def tearDown(self):
        self.temp.cleanup()

    def edit(self, **fields):
        with mock.patch.object(model_metadata, "resolve_folder_subdir", return_value=(str(self.dir), str(self.dir))):
            response = asyncio.run(model_metadata.api_update_metadata(Request({"type": "loras", "filename": "m.safetensors", **fields})))
        metadata_module.clear_metadata_cache()
        return response

    def meta(self):
        return get_metadata(str(self.model))

    def test_old_data_has_no_words_and_no_weight(self):
        (self.dir / "m.info").write_text(json.dumps({"id": 7, "modelId": 3, "trainedWords": ["lab3d"]}), encoding="utf-8")
        self.user.write_text(json.dumps({"format": 1, "custom_name": "Mine"}), encoding="utf-8")
        meta = self.meta()
        self.assertEqual((meta["prompt_words"], meta["prompt_weight"], meta["trainedWords"]), ("", None, ["lab3d"]))
        self.assertNotIn("prompt_words", meta["user_fields"])

    def test_words_and_weight_are_kept_tidy_in_the_user_layer(self):
        self.user.write_text(json.dumps({"format": 1, "custom_notes": "keep me"}), encoding="utf-8")
        self.assertEqual(self.edit(prompt_words=" lab3d，soft light;\nlab3d , ", prompt_weight="0.756").status, 200)
        user = json.loads(self.user.read_text(encoding="utf-8"))
        self.assertEqual((user["prompt_words"], user["prompt_weight"], user["custom_notes"]), ("lab3d, soft light", 0.76, "keep me"))
        meta = self.meta()
        self.assertEqual((meta["prompt_words"], meta["prompt_weight"]), ("lab3d, soft light", 0.76))
        self.assertTrue({"prompt_words", "prompt_weight"} <= set(meta["user_fields"]))
        # Other fields sent alone leave them as they were.
        self.edit(custom_name="Mine")
        self.assertEqual(self.meta()["prompt_weight"], 0.76)

    def test_a_weight_that_is_no_number_changes_nothing(self):
        self.edit(prompt_weight=0.8)
        before = self.user.read_text(encoding="utf-8")
        for bad in ("strong", 11, -10.5, True, [1], float("nan")):
            self.assertEqual(self.edit(prompt_weight=bad, prompt_words="x").status, 400, bad)
        self.assertEqual(self.user.read_text(encoding="utf-8"), before)

    def test_clearing_the_weight_and_the_words(self):
        self.edit(prompt_words="a, b", prompt_weight=0.8)
        self.edit(prompt_words="", prompt_weight=None)
        user = json.loads(self.user.read_text(encoding="utf-8"))
        self.assertNotIn("prompt_weight", user)
        meta = self.meta()
        self.assertEqual((meta["prompt_words"], meta["prompt_weight"]), ("", None))

    def test_the_change_is_in_the_activity_log(self):
        request = Request({"type": "loras", "filename": "m.safetensors", "prompt_words": "a", "prompt_weight": 0.5})
        with mock.patch.object(model_metadata, "resolve_folder_subdir", return_value=(str(self.dir), str(self.dir))):
            asyncio.run(model_metadata.api_update_metadata(request))
        fields = {item["field"]: item["after"] for item in request[model_metadata.ACTIVITY_DETAIL]["fields"]}
        self.assertEqual(fields, {"prompt_words": "a", "prompt_weight": 0.5})

    def test_the_ai_is_told_the_users_words_first(self):
        meta = {"trainedWords": ["civitai word"], "ai_note": "触发词：note word", "prompt_words": "mine, more"}
        self.assertEqual(model_guide.trigger_guide("x", meta)[:2], ("user_words", ["mine", "more"]))
        self.assertEqual(model_guide.trigger_guide("x", {**meta, "prompt_words": ""})[:2], ("ai_note", ["note word"]))
        self.assertEqual(model_guide.trigger_guide("x", {"trainedWords": ["civitai word"]})[:2], ("civitai", ["civitai word"]))


if __name__ == "__main__":
    unittest.main()
