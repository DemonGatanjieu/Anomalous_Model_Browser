"""A value inside a subgraph counts like any other: a preset that changes only that is another one and has pictures of
its own; a subgraph in a subgraph too. A seed in there is none, nor is a subgraph the workflow does not use, and a
workflow without subgraphs keeps the signature it had."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image, PngImagePlugin

PLUGIN_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN_DIR.parents[1]))
sys.path.insert(0, str(PLUGIN_DIR))

from api import mcp_tools, parameters, preset_values, recipe_images, recipe_store  # noqa: E402
from api.workflow_schema import _parameter_signature  # noqa: E402


def node(kind, values=(), at=1, **more):
    return {"id": at, "type": kind, "widgets_values": list(values), **more}


def subgraph(name, *nodes):
    return {"id": name, "name": name, "nodes": list(nodes), "links": []}


def packed(steps=20, seed=1, size=512, unused=0, shown=5.0):
    """A sampler in a subgraph ("sampling"), its picture's size in one inside that; `shown`: a value its box holds."""
    return {"nodes": [node("sampling", [shown], inputs=[{"name": "cfg", "widget": {"name": "cfg"}}]), node("SaveImage", ["picture"], 2)], "links": [],
            "definitions": {"subgraphs": [
                subgraph("sampling", node("KSampler", [seed, "randomize", steps, 7, "euler", "normal", 1]), node("sizes", at=2)),
                subgraph("sizes", node("EmptyLatentImage", [size, 512, 1])),
                subgraph("left over", node("KSampler", [1, "fixed", unused, 7, "euler", "normal", 1]))]}}


def value(graph):
    return _parameter_signature(graph)["value"]


class Values(unittest.TestCase):
    def test_what_is_inside_counts(self):
        for change in ({"steps": 30}, {"size": 1024}, {"shown": 6.0}):
            with self.subTest(change=change):
                self.assertNotEqual(value(packed()), value(packed(**change)))
        for change in ({"seed": 99}, {"unused": 30}):
            with self.subTest(change=change):
                self.assertEqual(value(packed()), value(packed(**change)))

    def test_a_seed_on_its_box_is_none_in_a_picture_either(self):
        def shown(seed, **more):
            return {"nodes": [node("sampling", [seed, 20], widgets_values_named={"seed": seed, "steps": 20}, **more)], "definitions": packed()["definitions"]}
        wired = [{"name": name, "widget": {"name": name}, "link": None} for name in ("seed", "steps")]
        self.assertEqual(value(shown(1, inputs=wired)), value(shown(2, inputs=[])), "ComfyUI leaves inputs without a wire out of a picture's workflow")

    def test_a_workflow_without_any_is_told_as_before(self):
        plain = {"nodes": [node("KSampler", [1, "fixed", 20, 7, "euler", "normal", 1])], "links": []}
        self.assertEqual(value({**plain, "definitions": {"subgraphs": packed()["definitions"]["subgraphs"]}}), value(plain), "none of them is used")

    def test_one_that_holds_itself_or_is_broken_is_read_as_far_as_it_goes(self):
        around = {"nodes": [node("round")], "definitions": {"subgraphs": [subgraph("round", node("round"), node("KSampler", [1, "fixed", 20]))]}}
        self.assertTrue(value(around))
        for definitions in (5, [], {"subgraphs": 5}, {"subgraphs": [None, 5, {}, {"id": "sampling"}, {"id": "sampling", "nodes": 5}, {"id": ["sampling"], "nodes": []}]}):
            with self.subTest(definitions=definitions):
                self.assertTrue(value({"nodes": [node("sampling"), {"type": ["odd"]}], "definitions": definitions}))


class Presets(unittest.TestCase):
    """A card whose preset changes only the steps inside its subgraph."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.cards, self.presets, self.output = (Path(folder.name, name) for name in ("cards", "presets", "output"))
        for path in (self.cards, self.presets, self.output):
            path.mkdir()
        self._put(self.cards / "night.json", {"name": "Night", "workflow": packed(), "params": {}, "timestamp": 1})
        self._put(self.presets / "own.json", {"name": "Night", "recipe_filename": "night.json", "workflow": packed(seed=5)})
        self._put(self.presets / "more.json", {"name": "Night 2", "recipe_filename": "night.json", "workflow": packed(steps=30)})
        for patch in (mock.patch.object(recipe_images.folder_paths, "get_output_directory", return_value=str(self.output), create=True),
                      mock.patch.object(parameters, "get_parameters_dir", return_value=str(self.presets)),
                      mock.patch("api.preset_model_sync.get_parameters_dir", return_value=str(self.presets)),
                      mock.patch.object(mcp_tools, "get_parameters_dir", return_value=str(self.presets))):
            patch.start()
            self.addCleanup(patch.stop)

    @staticmethod
    def _put(path, data):
        path.write_text(json.dumps(data), encoding="utf-8")

    def test_it_is_one_more_preset_with_pictures_of_its_own(self):
        for name, graph in (("one.png", packed(seed=7)), ("two.png", packed(seed=8, steps=30)), ("three.png", packed(seed=9, steps=30))):
            info = PngImagePlugin.PngInfo()
            info.add_text("workflow", json.dumps(graph))
            Image.new("RGB", (8, 8)).save(self.output / name, pnginfo=info)
        own, more = value(packed()), value(packed(steps=30))
        self.assertEqual(sorted(parameters._parameter_set_signatures(str(self.presets))["night.json"]), sorted([own, more]))
        self.assertEqual(mcp_tools.plans(recipe_store._list_recipes(str(self.cards))), {"night.json": [("more.json", "Night 2")]})
        found, _ = recipe_images._pictures_by_signature({own, more})
        self.assertEqual({key: item["count"] for key, item in found.items()}, {own: 1, more: 2})

    def test_the_set_of_the_cards_own_values_follows_it(self):
        before = {"name": "Night", "workflow": packed()}
        preset_values.follow_card("night.json", before, {**before, "workflow": packed(steps=12)})
        kept = json.loads((self.presets / "own.json").read_text(encoding="utf-8"))
        self.assertEqual(value(kept["workflow"]), value(packed(steps=12)))
        self.assertEqual(json.loads((self.presets / "more.json").read_text(encoding="utf-8"))["workflow"], packed(steps=30))


if __name__ == "__main__":
    unittest.main()
