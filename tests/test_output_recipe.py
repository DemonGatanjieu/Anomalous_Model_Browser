"""Keeping verified model paths uses the image record and the same physical library file."""
import copy
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

from PIL import Image, PngImagePlugin

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import output_models, recipe_output, recipe_store


class OutputRecipeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.path = root / "models" / "A" / "new.safetensors"
        self.path.parent.mkdir(parents=True)
        self.path.write_bytes(b"original model")
        self.digest = hashlib.sha256(self.path.read_bytes()).hexdigest()
        for name, value in [("get_folder_paths", [str(root / "models")]), ("get_output_directory", str(root)),
                            ("get_full_path", str(self.path))]:
            patcher = mock.patch.object(output_models.folder_paths, name, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)
        original = {"nodes": [{"id": 7, "type": "LoraLoader", "widgets_values": ["old.safetensors", 0.0, -0.5]}],
                    "extra": {"anomalous_hashes": {"7_old.safetensors": {"hash": self.digest}}}}
        png = PngImagePlugin.PngInfo()
        png.add_text("workflow", json.dumps(original))
        Image.new("RGB", (8, 8)).save(root / "a.png", pnginfo=png)
        self.pick = {"type": "loras", "path_idx": 0, "rel": "A/new.safetensors", "sha256": self.digest,
                     "node_id": 7, "widget_index": 0, "original": "old.safetensors"}
        result = output_models._inspect(self.pick, True)
        self.pick["receipt"] = result["receipt"]
        workflow = copy.deepcopy(original)
        node = workflow["nodes"][0]
        node["widgets_values"][0] = result["widget_value"]
        workflow["extra"]["anomalous_hashes"]["7_" + result["widget_value"]] = {"hash": self.digest}
        self.recipe = {"source_image": {"filename": "a.png", "subfolder": "", "type": "output"}, "workflow": workflow}

    def test_combo_keeps_only_the_selected_rgthree_row(self):
        rows = [{"on": True, "lora": "old.safetensors", "strength": 0, "strengthTwo": -0.5},
                {"on": False, "lora": "old.safetensors", "strength": 0.8}]
        node = {"id": 7, "type": "Power Lora Loader (rgthree)", "widgets_values": rows}
        source = {"nodes": [node], "extra": {"anomalous_hashes": {"7_old.safetensors": {"hash": self.digest}}}}
        combo = {"structure": {"nodes": [{"key": "n1", "type": node["type"], "rows": copy.deepcopy(rows)}],
                 "slots": [{"kind": "model", "node": "n1", "id": "s1", "widget": "lora_1", "field": "lora"}]},
                 "values": {"s1": "old.safetensors"}}
        pick = {**self.pick, "slot": "s1", "widget": "lora_1"}
        with mock.patch("api.material_assets._image_payload", return_value=(None, None, {"workflow": source})):
            with self.assertRaises(recipe_output.OutputSelectionChanged):
                recipe_output.apply_combo_selections(combo, {}, [{**pick, "widget_index": 1}])
            self.path.write_bytes(b"changed")
            with self.assertRaises(recipe_output.OutputSelectionChanged):
                recipe_output.apply_combo_selections(combo, {}, [pick])
            self.path.write_bytes(b"original model")
            pick["receipt"] = output_models._inspect(pick, True)["receipt"]
            recipe_output.apply_combo_selections(combo, {}, [pick])
        self.assertEqual(combo["values"]["s1"], "A/new.safetensors")
        self.assertEqual(combo["structure"]["nodes"][0]["rows"], [{**rows[0], "lora": "A/new.safetensors"}, rows[1]])

    def test_create_only_preserves_existing_recipe(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "recipe.json")
            path.write_bytes(b"original recipe")
            with self.assertRaises(FileExistsError):
                recipe_store._write_recipe(directory, path.name, {}, create_only=True)
            self.assertEqual(path.read_bytes(), b"original recipe")
            self.assertEqual(list(path.parent.iterdir()), [path])

    def test_reuses_verification_and_respects_original_slot(self):
        with mock.patch.object(hashlib, "file_digest", side_effect=AssertionError("hash repeated")):
            recipe_output.validate_output_selections(self.recipe, [self.pick])
        for change in [{"widget_index": 1}, {"receipt": "0" * 64}, {"original": "other"}, {"type": "vae"}]:
            with self.subTest(change=change), self.assertRaises(recipe_output.OutputSelectionChanged):
                recipe_output.validate_output_selections(self.recipe, [{**self.pick, **change}])
        self.assertEqual(self.recipe["workflow"]["nodes"][0]["widgets_values"][1:], [0.0, -0.5])

    def test_changed_or_shadowed_file_rejects_selection(self):
        shadow = self.path.with_name("shadow.safetensors")
        shadow.write_bytes(b"different model")
        with mock.patch.object(output_models.folder_paths, "get_full_path", return_value=str(shadow)):
            with self.assertRaises(recipe_output.OutputSelectionChanged):
                recipe_output.validate_output_selections(self.recipe, [self.pick])
        self.path.write_bytes(b"changed model bytes")
        with self.assertRaises(recipe_output.OutputSelectionChanged):
            recipe_output.validate_output_selections(self.recipe, [self.pick])
        os.remove(self.path)
        with self.assertRaises(recipe_output.OutputSelectionChanged):
            recipe_output.validate_output_selections(self.recipe, [self.pick])
