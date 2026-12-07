"""A workflow's reading view (api/reading_view.py): the five fixed blocks taken, anything else refused whole
(an unknown block or key, a value too long or of the wrong kind, markup, a control character, a picture
outside the output folder); kept by a recipe save and update, written alone by its own route, and carried
through a workflow package from one computer to another."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN_DIR.parents[1]))
sys.path.insert(0, str(PLUGIN_DIR))

from api import reading_view, recipe_packages, recipe_schema, recipes  # noqa: E402


def workflow():
    return {
        "nodes": [
            {"id": 1, "type": "CheckpointLoaderSimple", "widgets_values": ["sdxl/base.safetensors"]},
            {"id": 2, "type": "CLIPTextEncode", "widgets_values": ["a fox"]},
            {"id": 3, "type": "KSampler", "widgets_values": [1, "fixed", 28, 6, "euler", "normal", 1]},
        ],
        "links": [[1, 2, 0, 3, 1, "CONDITIONING"]],
        "groups": [],
    }


def view():
    return {"version": 1, "blocks": [
        {"type": "idea", "title": "Soft portrait", "text": "Base first,\nthen a light redraw. steps < 30 is fine."},
        {"type": "flow", "title": "", "steps": [{"title": "Base", "text": "28 steps", "stage": "3"}, {"title": "Finish", "text": "", "stage": ""}]},
        {"type": "models", "title": "", "items": [{"node": "1", "value": "sdxl/base.safetensors", "why": "Clean skin."}]},
        {"type": "params", "title": "", "items": [{"node": "3", "widget": "steps", "note": "More is slower."}]},
        {"type": "pictures", "title": "Results", "items": [{"filename": "fox.png", "subfolder": "renders", "caption": "Night"}]},
    ]}


def payload(**extra):
    return {"name": "Fox", "tags": [], "notes": "", "params": {}, "workflow": workflow(), "workflow_scope": "complete",
            "thumbnail": None, "source_image": None, "presentation": {"save_model_preview_snapshots": False}, **extra}


class ReadingViewSchemaTests(unittest.TestCase):
    def setUp(self):
        self.output = tempfile.TemporaryDirectory()
        patcher = mock.patch.object(reading_view.folder_paths, "get_output_directory", return_value=self.output.name)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.output.cleanup)

    def refused(self, change):
        value = view()
        change(value)
        with self.assertRaises(ValueError, msg=json.dumps(value, ensure_ascii=False)[:200]):
            reading_view.normalise_reading_view(value)

    def test_the_five_blocks_are_taken_and_tidied(self):
        value = view()
        value["blocks"][2]["items"].append({"node": "1", "value": "sdxl/base.safetensors", "why": "again"})
        value["blocks"][0]["title"] = "  Soft portrait  "
        kept = reading_view.normalise_reading_view(value)
        self.assertEqual([block["type"] for block in kept["blocks"]], ["idea", "flow", "models", "params", "pictures"])
        self.assertEqual(kept["blocks"][0]["title"], "Soft portrait")
        self.assertIn("\n", kept["blocks"][0]["text"], "the idea keeps its line breaks")
        self.assertEqual(len(kept["blocks"][2]["items"]), 1, "the same model twice is kept once")
        self.assertIsNone(reading_view.normalise_reading_view(None))
        self.assertIsNone(reading_view.normalise_reading_view({"version": 1, "blocks": []}), "no blocks: no reading view")

    def test_wrong_shapes_are_refused(self):
        self.refused(lambda v: v["blocks"].append({"type": "html", "html": "<b>x</b>"}))
        self.refused(lambda v: v["blocks"][0].update(x=1, y=2))
        self.refused(lambda v: v.update(version=2))
        self.refused(lambda v: v.update(extra=True))
        self.refused(lambda v: v["blocks"][1]["steps"][0].update(stage=3))
        self.refused(lambda v: v["blocks"][1]["steps"][0].update(stage="3; drop"))
        self.refused(lambda v: v["blocks"][1].update(steps=[]))
        self.refused(lambda v: v["blocks"][3]["items"][0].update(node=""))
        self.refused(lambda v: v["blocks"][3]["items"][0].update(widget=None))
        self.refused(lambda v: v["blocks"][0].update(title="", text=""))
        self.refused(lambda v: v.update(blocks=[{"type": "idea", "title": "x", "text": ""}] * 13))

    def test_too_long_and_too_many_are_refused(self):
        self.refused(lambda v: v["blocks"][0].update(title="x" * 81))
        self.refused(lambda v: v["blocks"][0].update(text="x" * 1201))
        self.refused(lambda v: v["blocks"][1]["steps"][0].update(title="x" * 41))
        self.refused(lambda v: v["blocks"][2]["items"][0].update(why="x" * 301))
        self.refused(lambda v: v["blocks"][3].update(items=[{"node": str(n), "widget": "steps", "note": ""} for n in range(7)]))
        self.refused(lambda v: v["blocks"][4]["items"].extend([{"filename": "a.png"}, {"filename": "b.png"}]))

    def test_markup_scripts_and_control_characters_are_refused(self):
        self.refused(lambda v: v["blocks"][0].update(text="<script>alert(1)</script>"))
        self.refused(lambda v: v["blocks"][0].update(title="<img src=x onerror=alert(1)>"))
        self.refused(lambda v: v["blocks"][2]["items"][0].update(why="see javascript:alert(1)"))
        self.refused(lambda v: v["blocks"][3]["items"][0].update(note="&lt;b&gt;"))
        self.refused(lambda v: v["blocks"][3]["items"][0].update(note="x onclick = y"))
        self.refused(lambda v: v["blocks"][1]["steps"][0].update(title="a\u202eb"))
        self.refused(lambda v: v["blocks"][1]["steps"][0].update(title="two\nlines"))
        self.refused(lambda v: v["blocks"][0].update(text="bell\x07"))
        # plain text with angle brackets and "only" words stays
        value = view()
        value["blocks"][3]["items"][0]["note"] = "only = when steps < 30 and cfg > 5"
        self.assertEqual(reading_view.normalise_reading_view(value)["blocks"][3]["items"][0]["note"], "only = when steps < 30 and cfg > 5")

    def test_the_editors_composed_view_comes_back_the_same(self):
        # tests/reading_compose.mjs builds this file with the editor's own changes: blocks of one kind twice
        composed = json.loads((PLUGIN_DIR / "tests" / "fixtures" / "reading_view_composed.json").read_text(encoding="utf-8"))
        self.assertEqual(reading_view.normalise_reading_view(composed), composed)
        kinds = [block["type"] for block in composed["blocks"]]
        self.assertEqual((kinds.count("idea"), kinds.count("models")), (2, 2))
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, "r.json").write_text(json.dumps(recipe_schema._normalise_recipe(payload())), encoding="utf-8")
            reading_view.set_reading_view(directory, "r.json", composed)
            stored = json.loads(Path(directory, "r.json").read_text(encoding="utf-8"))
            self.assertEqual(stored["reading_view"], composed, "saved and read back in the order it was put together")

    def test_pictures_stay_in_the_output_folder(self):
        self.refused(lambda v: v["blocks"][4]["items"][0].update(subfolder="../../secrets"))
        self.refused(lambda v: v["blocks"][4]["items"][0].update(filename="../x.png"))
        self.refused(lambda v: v["blocks"][4]["items"][0].update(filename="C:\\x.png"))
        self.refused(lambda v: v["blocks"][4]["items"][0].update(url="https://example.com/x.png"))


class ReadingViewStorageTests(unittest.TestCase):
    def setUp(self):
        self.output = tempfile.TemporaryDirectory()
        patcher = mock.patch.object(reading_view.folder_paths, "get_output_directory", return_value=self.output.name)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.output.cleanup)

    def test_a_save_takes_it_and_an_update_without_it_keeps_it(self):
        saved = recipe_schema._normalise_recipe(payload(reading_view=view()))
        self.assertEqual(saved["reading_view"]["blocks"][0]["title"], "Soft portrait")
        self.assertNotIn("reading_view", recipe_schema._normalise_recipe(payload()), "an old file has none and needs none")
        kept = recipe_schema._updated_recipe(payload(name="Fox 2"), saved)
        self.assertEqual(kept["reading_view"], saved["reading_view"], "an update that does not say it keeps it")
        cleared = recipe_schema._updated_recipe(payload(reading_view=None), saved)
        self.assertNotIn("reading_view", cleared, "one that sends none takes it away")
        with self.assertRaises(ValueError):
            recipe_schema._normalise_recipe(payload(reading_view={"blocks": [{"type": "script"}]}))

    def test_its_route_writes_it_alone(self):
        with tempfile.TemporaryDirectory() as directory:
            record = recipe_schema._normalise_recipe(payload())
            record["params"] = {"focusParams": [{"node": "3", "type": "KSampler", "widget": "steps", "note": ""}]}
            Path(directory, "r.json").write_text(json.dumps(record), encoding="utf-8")
            self.assertEqual(reading_view.set_reading_view(directory, "r.json", view())["blocks"][0]["type"], "idea")
            stored = json.loads(Path(directory, "r.json").read_text(encoding="utf-8"))
            self.assertEqual(stored["params"], record["params"], "nothing else changed")
            self.assertEqual(stored["workflow"], record["workflow"])
            with self.assertRaises(ValueError):
                reading_view.set_reading_view(directory, "r.json", {"blocks": [{"type": "idea", "title": "<b>"}]})
            self.assertIn("reading_view", json.loads(Path(directory, "r.json").read_text(encoding="utf-8")), "a refused write leaves the saved one")
            self.assertIsNone(reading_view.set_reading_view(directory, "r.json", None))
            self.assertNotIn("reading_view", json.loads(Path(directory, "r.json").read_text(encoding="utf-8")))
            with self.assertRaises(FileNotFoundError):
                reading_view.set_reading_view(directory, "missing.json", view())
            with self.assertRaises(ValueError):
                reading_view.set_reading_view(directory, "../r.json", view())

    def test_a_package_carries_it_to_another_computer(self):
        with tempfile.TemporaryDirectory() as source, tempfile.TemporaryDirectory() as target:
            recipe = recipes._enrich_recipe(recipe_schema._normalise_recipe(payload(reading_view=view())))
            package = recipe_packages._build_export(recipe, source, "recipe_fox.json", {})
            record = recipe_packages._inspect_package(package)
            record["raw"] = package
            with mock.patch.object(recipe_packages, "get_recipes_dir", return_value=target):
                filename, _ = recipe_packages._commit_import(record, {})
            imported = json.loads(Path(target, filename).read_text(encoding="utf-8"))
            self.assertEqual(imported["reading_view"], recipe["reading_view"])
            self.assertTrue(os.path.isfile(Path(target, filename)))


if __name__ == "__main__":
    unittest.main()
